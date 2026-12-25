import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Chrome {
  static async launch() {
    const c = new Chrome();
    c.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pharmacy-chrome-'));
    c.proc = spawn('google-chrome', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${c.profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--lang=th', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    const url = await new Promise((ok, no) => {
      let s = '';
      c.proc.stderr.on('data', (d) => { s += d; const m = s.match(/DevTools listening on (ws:\S+)/); if (m) ok(m[1]); });
      c.proc.on('exit', () => no(new Error('chrome exited: ' + s.slice(-300))));
      setTimeout(() => no(new Error('chrome start timeout')), 15000);
    });
    c.ws = new WebSocket(url);
    await new Promise((ok, no) => { c.ws.onopen = ok; c.ws.onerror = no; });
    c.id = 0;
    c.pending = new Map();
    c.pages = new Map();
    c.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) {
        const p = c.pending.get(m.id);
        c.pending.delete(m.id);
        m.error ? p?.no(new Error(m.error.message)) : p?.ok(m.result);
      } else c.pages.get(m.sessionId)?.event(m.method, m.params);
    };
    return c;
  }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((ok, no) => {
      this.pending.set(id, { ok, no });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  async page(url, { width = 1440, height = 900 } = {}) {
    const { browserContextId } = await this.send('Target.createBrowserContext');
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    const p = new Page(this, sessionId, browserContextId);
    this.pages.set(sessionId, p);
    await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable'].map((m) => p.send(m)));
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `{let n=0,f=fetch;window.fetch=async(...a)=>{n++;try{const r=await f(...a);await r.clone().text();return r}finally{setTimeout(()=>n--,30)}};window.__busy=()=>n}` });
    await p.size(width, height);
    await p.goto(url);
    return p;
  }

  async close() {
    try { await Promise.race([this.send('Browser.close'), sleep(2000)]); } catch {}
    this.proc.kill();
    await sleep(200);
    fs.rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

class Page {
  constructor(chrome, sessionId, contextId) {
    Object.assign(this, { chrome, sessionId, contextId, alerts: [], answers: [], errors: [], });
  }

  send(m, p) { return this.chrome.send(m, p, this.sessionId); }

  event(m, p) {
    if (m === 'Page.javascriptDialogOpening') {
      if (p.type === 'alert') this.alerts.push(p.message);
      const text = p.type === 'prompt' ? this.answers.shift() : undefined;
      this.send('Page.handleJavaScriptDialog', { accept: p.type !== 'prompt' || text !== undefined, promptText: text === undefined ? '' : String(text) }).catch(() => {});
    } else if (m === 'Runtime.exceptionThrown') this.errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    else if (m === 'Page.loadEventFired') this.loaded?.();
  }

  async size(width, height) {
    const mobile = width < 768;
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
  }

  async goto(url) {
    const l = new Promise((r) => (this.loaded = r));
    await this.send('Page.navigate', { url });
    await l;
    await this.idle();
  }

  async reload() {
    const l = new Promise((r) => (this.loaded = r));
    await this.send('Page.reload');
    await l;
    await this.idle();
  }

  async idle() {
    const end = Date.now() + 15000;
    do await sleep(15); while (Date.now() < end && (await this.eval(() => document.readyState !== 'complete' || window.__busy?.() > 0)));
    await this.eval(() => new Promise((r) => setTimeout(r)));
  }

  async eval(fn, ...args) {
    const r = await this.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('page: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }

  rows(...words) {
    return this.eval((w) => [...document.querySelectorAll('tr')].filter((r) => r.offsetParent && w.every((x) => (' ' + r.innerText.replace(/\s+/g, ' ') + ' ').includes(' ' + x + ' '))).map((r) => r.innerText.replace(/\s+/g, ' ').trim()), words);
  }

  text() { return this.eval(() => document.body.innerText.replace(/\s+/g, ' ')); }

  buttons(text, words = []) {
    return this.eval((t, w) => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled && b.innerText.trim() === t && w.every((x) => (' ' + (b.closest('tr')?.innerText || '').replace(/\s+/g, ' ') + ' ').includes(' ' + x + ' '))).length, text, words);
  }

  async click(text, words = [], nth = 0) {
    const at = await this.eval((t, w, n) => {
      const b = [...document.querySelectorAll('button')].filter((b) => b.offsetParent && b.innerText.trim() === t && w.every((x) => (' ' + (b.closest('tr')?.innerText || '').replace(/\s+/g, ' ') + ' ').includes(' ' + x + ' ')))[n];
      if (!b) return null;
      b.scrollIntoView({ block: 'center', inline: 'center' });
      const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y);
      return { x, y, covered: !(top === b || b.contains(top)), disabled: b.disabled };
    }, text, words, nth);
    if (!at) throw new Error(`ไม่พบปุ่ม "${text}" ${words.join(' ')}`);
    if (at.covered) throw new Error(`ปุ่ม "${text}" ถูกบัง`);
    if (at.disabled) throw new Error(`ปุ่ม "${text}" กดไม่ได้`);
    const m = (type) => this.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await m('mousePressed');
    await m('mouseReleased');
    await this.idle();
  }

  async type(find, value, ...args) {
    const kind = await this.eval(`(...a)=>{const e=(${find})(...a);if(!e)return null;e.scrollIntoView({block:'center'});e.focus();if(e.type=='checkbox'||e.type=='date'||e.tagName=='SELECT')return e.type=='checkbox'?'checkbox':'set';e.select?.();return 'text'}`, ...args);
    if (!kind) throw new Error('ไม่พบช่องกรอก ' + args.join(' '));
    if (kind === 'text') {
      if (value === '') await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
      else await this.send('Input.insertText', { text: String(value) });
    } else await this.eval(`(v,...a)=>{const e=(${find})(...a);if(e.type=='checkbox'){if(e.checked!=v)e.click()}else{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}}`, value, ...args);
    await this.eval(() => document.activeElement?.blur());
    await this.idle();
  }

  fill(placeholder, value) {
    return this.type(`(p)=>[...document.querySelectorAll('input')].find(e=>e.offsetParent&&(e.placeholder==p||p.length>3&&e.placeholder.startsWith(p)))`, value, placeholder);
  }

  qty(value, word) {
    return this.type(`(w)=>[...document.querySelectorAll('tr input[type=number]')].find(e=>e.offsetParent&&(!w||e.closest('tr').innerText.includes(w)))`, value, word || '');
  }

  async form(button, values) {
    for (const [i, v] of values.entries())
      if (v !== null)
        await this.type(`(t,i)=>[...[...document.querySelectorAll('button')].find(b=>b.offsetParent&&b.innerText.trim()==t).closest('form').querySelectorAll('input,select')].filter(e=>e.type!='hidden')[i]`, v, button, i);
    await this.click(button);
  }

  async login(user, password) {
    await this.fill('ผู้ใช้', user);
    await this.fill('รหัสผ่าน', password);
    await this.click('เข้าสู่ระบบ');
  }

  overflow() { return this.eval(() => document.documentElement.scrollWidth - innerWidth); }

  async shot(file) {
    const { cssContentSize: s } = await this.send('Page.getLayoutMetrics');
    const { data } = await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 60, captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.ceil(s.width), height: Math.min(Math.ceil(s.height), 6000), scale: 1 } });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  }

  async close() {
    this.chrome.pages.delete(this.sessionId);
    await this.chrome.send('Target.disposeBrowserContext', { browserContextId: this.contextId });
  }
}
