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
    Object.assign(this, { chrome, sessionId, contextId, alerts: [], errors: [], docs: [], sent: [], posts: [], open: new Set() });
  }

  send(m, p) { return this.chrome.send(m, p, this.sessionId); }

  event(m, p) {
    if (m === 'Page.javascriptDialogOpening') {
      this.alerts.push(p.type + ': ' + p.message);
      this.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    } else if (m === 'Network.loadingFinished' || m === 'Network.loadingFailed') this.open.delete(p.requestId);
    else if (m === 'Runtime.exceptionThrown') this.errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
    else if (m === 'Network.requestWillBeSent' && p.type !== 'Document') {
      this.open.add(p.requestId);
      if (p.request.method === 'POST') this.posts.push({ id: p.requestId, url: p.request.url });
    } else if (m === 'Network.responseReceived' && p.type !== 'Document') {
      const x = this.posts.findLast((y) => y.id === p.requestId);
      if (x) x.status = p.response.status;
    } else if (m === 'Network.requestWillBeSent') {
      this.open.clear();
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
    for (let i = 0; i < 500 && this.open.size; i++) await sleep(20);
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

  async settle() {
    for (let n = -1; n !== this.docs.length + this.posts.length || this.posts.some((x) => !x.status); await sleep(300)) n = this.docs.length + this.posts.length;
  }

  async key(key, code) {
    for (const type of ['keyDown', 'keyUp']) await this.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  }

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
