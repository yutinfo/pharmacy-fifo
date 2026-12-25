import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FAIL, LABEL, SEARCH, request } from './app.mjs';

const FIELD = `(o,i)=>[...[...document.querySelectorAll("input[type=submit]")].find(b=>b.value.startsWith(o))?.form.querySelectorAll("input[name='.']:not([type=submit])")??[]][i]`;

const HELPERS = `window.__text=(r)=>{let s='';const w=document.createTreeWalker(r,5);for(let n=w.currentNode;n;n=w.nextNode()){if(n.nodeType==3)s+=n.data;else if(n.tagName=='P')s+=' ';else if(n.tagName=='INPUT'&&(n.type=='number'||n.type=='submit'))s+=' '+n.value+' '}return s.replace(/${LABEL.place}=/g,'${LABEL.place} =').replace(/\\s+/g,' ').trim()}`;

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
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: HELPERS });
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
    Object.assign(this, { chrome, sessionId, contextId, alerts: [], errors: [], docs: [], sent: [] });
  }

  send(m, p) { return this.chrome.send(m, p, this.sessionId); }

  event(m, p) {
    if (m === 'Page.javascriptDialogOpening') {
      this.alerts.push(p.type + ': ' + p.message);
      this.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    } else if (m === 'Runtime.exceptionThrown') this.errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    else if (m === 'Network.requestWillBeSent' && p.type === 'Document') {
      if (p.redirectResponse && this.docs.length) this.docs.at(-1).status = p.redirectResponse.status;
      this.docs.push({ id: p.requestId, method: p.request.method, url: p.request.url });
    } else if (m === 'Network.requestWillBeSentExtraInfo') {
      const h = Object.fromEntries(Object.entries(p.headers).map(([k, v]) => [k.toLowerCase(), v]));
      this.sent.push({ origin: h.origin, cookie: !!h.cookie });
    } else if (m === 'Network.responseReceived' && p.type === 'Document') { const d = this.docs.findLast((x) => x.id === p.requestId); if (d) d.status = p.response.status; }
    else if (m === 'Page.loadEventFired') this.loaded?.();
  }

  async load(act) {
    let timer;
    const done = new Promise((ok, no) => { this.loaded = ok; timer = setTimeout(() => no(new Error('หน้าไม่โหลดใน 15 วินาที')), 15000); });
    done.catch(() => {});
    await act();
    await done;
    clearTimeout(timer);
    this.loaded = null;
  }

  async size(width, height) {
    const mobile = width < 768;
    this.width = width;
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await this.eval((w) => new Promise((ok) => { const end = Date.now() + 1000, t = () => (document.documentElement.clientWidth === w || Date.now() > end ? ok() : setTimeout(t, 20)); t(); }), width);
  }

  goto(url) { return this.load(() => this.send('Page.navigate', { url })); }

  reload() { return this.load(() => this.send('Page.reload')); }

  async eval(fn, ...args) {
    const r = await this.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('page: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }

  rows(...words) {
    return this.eval((w) => [...document.querySelectorAll('p')].filter((r) => r.offsetParent).map(window.__text).filter((t) => w.every((x) => ` ${t.replace(/[,;]/g, ' ')} `.replace(/ +/g, ' ').includes(` ${x} `))), words);
  }

  text() { return this.eval(() => window.__text(document.body)); }

  failed() { return this.eval((f) => [...document.querySelectorAll('form')].flatMap((x) => [...x.childNodes]).filter((n) => n.nodeType === 3 && n.data.trim().startsWith(f)).map((n) => n.data.trim())[0] ?? null, FAIL); }

  labels() { return this.eval(() => [...document.querySelectorAll('input[type=submit]')].filter((b) => b.offsetParent).map((b) => b.value)); }

  buttons(label) { return this.eval((t) => [...document.querySelectorAll('input[type=submit]')].filter((b) => b.offsetParent && !b.disabled && b.value === t).length, label); }

  async click(label, times = 1) {
    const at = await this.eval((t) => {
      const b = [...document.querySelectorAll('input[type=submit]')].find((b) => b.offsetParent && b.value === t);
      if (!b) return null;
      b.scrollIntoView({ block: 'center', inline: 'center' });
      const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return { x, y, covered: document.elementFromPoint(x, y) !== b, disabled: b.disabled };
    }, label);
    if (!at) throw new Error(`ไม่พบปุ่ม "${label}"`);
    if (at.covered) throw new Error(`ปุ่ม "${label}" ถูกบัง`);
    if (at.disabled) throw new Error(`ปุ่ม "${label}" กดไม่ได้`);
    const m = (type, clickCount) => this.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount });
    await this.load(() => Promise.all(Array.from({ length: times }, (_, i) => [m('mousePressed', i + 1), m('mouseReleased', i + 1)]).flat()));
    if (times > 1) await this.settle();
  }

  async settle() {
    for (let n = -1; n !== this.docs.length; await sleep(300)) n = this.docs.length;
    await this.eval(() => new Promise((ok) => (document.readyState === 'complete' ? ok() : addEventListener('load', ok))));
  }

  async key(key, code) {
    for (const type of ['keyDown', 'keyUp']) await this.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  }

  async type(find, value, ...args) {
    const kind = await this.eval(`(...a)=>{const e=(${find})(...a);if(!e||!e.offsetParent)return null;e.scrollIntoView({block:'center'});e.focus();if(e.type=='date')return 'set';e.select?.();return 'text'}`, ...args);
    if (!kind) throw new Error('ไม่พบช่องกรอก ' + args.join(' '));
    if (kind === 'text') {
      if (value === '') await this.key('Backspace', 8);
      else await this.send('Input.insertText', { text: String(value) });
    } else await this.eval(`(v,...a)=>{const e=(${find})(...a);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}`, value, ...args);
  }

  async search(value) {
    if ((await this.eval(`(...a)=>(${FIELD})(...a)?.placeholder`, LABEL.look, 0)) !== SEARCH) throw new Error('ไม่พบช่องค้นหา');
    if (value) await this.type(FIELD, value, LABEL.look, 0);
    await this.click(LABEL.look);
  }

  cart() { return this.eval(() => [...document.querySelectorAll('input[type=number]')].sort((a, b) => (a.name < b.name ? -1 : 1)).map((i) => +i.value).filter(Boolean)); }

  quantity(sku) { return this.eval((s) => [...document.querySelectorAll('input[type=number]')].filter((i) => i.name === s).map((i) => +i.value)[0] ?? null, sku); }

  async setQuantity(sku, n) {
    if ((await this.quantity(sku)) === null) throw new Error('ไม่มีช่องจำนวนของ ' + sku);
    await this.type('(s)=>[...document.querySelectorAll("input[type=number]")].find(i=>i.name==s)', n, sku);
    await this.load(() => this.key('Enter', 13));
  }

  total() { return this.eval((l) => [...document.querySelectorAll('input[type=submit]')].map((b) => b.value).find((v) => v.startsWith(l))?.slice(l.length) ?? null, LABEL.place + '='); }

  async arrow(sku, times, key = 'ArrowUp') {
    await this.eval((s) => [...document.querySelectorAll('input[type=number]')].find((i) => i.name === s).focus(), sku);
    for (let i = 0; i < times; i++) await this.key(key, key === 'ArrowUp' ? 38 : 40);
    await this.load(() => this.key('Enter', 13));
  }

  async form(op, args, times) {
    const { a, ...r } = request(op, args);
    const o = op === 'place' ? await this.eval((l) => [...document.querySelectorAll('input[type=submit]')].map((b) => b.value).find((v) => v.startsWith(l)), LABEL.place + '=') : r.o;
    for (const [i, v] of a.entries()) if (v !== '') await this.type(FIELD, v, o, i);
    await this.click(o, times);
  }

  has(op) { return this.buttons(LABEL[op]); }

  login(user, password) { return this.form('login', [user, password]); }

  logout() { return this.form('logout', []); }

  overflow() { return this.eval((w) => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - w, this.width); }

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
