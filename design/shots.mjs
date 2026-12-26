import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const [target, out, routes, sizes = '1440x900,1024x768,390x844'] = process.argv.slice(2);
if (!routes) { console.error('usage: node shots.mjs <file.html|url> <outdir> <route,route,...> [1440x900,390x844]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(fs.existsSync('/tmp') ? os.tmpdir() : out, 'shots-')), base = /^https?:/.test(target) ? target : 'file://' + path.resolve(target);
const chrome = spawn('google-chrome', ['--headless=new', '--remote-debugging-pipe', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--disable-crash-reporter', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--lang=th', ...(/^https?:/.test(target) ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND']), `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { ...process.env, HOME: profile } });
let id = 0, buf = ''; const wait = new Map(), on = new Map();
chrome.stdio[4].on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\0')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } else on.get(m.sessionId)?.(m); } });
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { wait.set(++id, { ok, no }); chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0'); });
chrome.on('exit', (c) => { if (wait.size) { console.error('chrome exited', c); process.exit(1); } });
const PROBE = `(()=>{const W=innerWidth,bad=[],cut=[];for(const e of document.querySelectorAll('body *')){const r=e.getBoundingClientRect(),s=getComputedStyle(e);if(!r.width||s.visibility=='hidden')continue;let p=e.parentElement,scroll=0;for(;p;p=p.parentElement)if(/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)){scroll=1;break}if(r.right>W+1&&!scroll)bad.push(e.tagName.toLowerCase()+'.'+e.className+' '+Math.round(r.right-W)+'px');if(/hidden|clip/.test(s.overflowX)&&e.scrollWidth>e.clientWidth+1&&e.innerText)cut.push(e.tagName.toLowerCase()+' "'+e.innerText.slice(0,24).replace(/\\n/g,' ')+'"');}return{h:Math.max(document.documentElement.scrollHeight,innerHeight),over:document.documentElement.scrollWidth-W,bad:bad.slice(0,4),cut:cut.slice(0,4),text:document.body.innerText.trim().length}})()`;
const jobs = []; for (const z of sizes.split(',')) for (const r of routes.split(',')) jobs.push([r, ...z.split('x').map(Number)]);
let problems = 0;
const work = async () => { for (let j; (j = jobs.shift());) {
  const [route, w, h] = j, { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  const errors = []; let loaded; const load = new Promise((ok) => { loaded = ok; });
  on.set(s, (m) => { if (m.method == 'Page.loadEventFired') loaded(); if (m.method == 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails.text); if (m.method == 'Runtime.consoleAPICalled' && m.params.type == 'error') errors.push(m.params.args.map((a) => a.value).join(' ')); });
  await Promise.all(['Page.enable', 'Runtime.enable'].map((m) => send(m, {}, s)));
  const mobile = w < 768; await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile }, s); if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true }, s);
  if (process.env.COOKIE) { const [name, value] = process.env.COOKIE.split('='); await send('Network.setCookie', { url: base, name, value }, s); }
  if (process.env.STORE) await send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.assign(sessionStorage,${process.env.STORE})` }, s);
  await send('Page.navigate', { url: base + (route == '-' ? '' : '#' + route) }, s); await Promise.race([load, new Promise((r) => setTimeout(r, 8000))]); await new Promise((r) => setTimeout(r, 250));
  const { result: { value: v } } = await send('Runtime.evaluate', { expression: PROBE, returnByValue: true }, s), H = Math.min(v.h, 4000);
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: H, scale: 1 } }, s);
  fs.writeFileSync(path.join(out, `${route == '-' ? 'page' : route}-${w}.png`), Buffer.from(data, 'base64'));
  const p = [v.over > 0 && `ล้นแนวนอน ${v.over}px: ${v.bad.join(', ')}`, v.cut.length && `ข้อความถูกตัด: ${v.cut.join(', ')}`, errors.length && `error: ${errors.join(' | ')}`, v.text < 20 && 'หน้าว่าง'].filter(Boolean); problems += p.length;
  console.log(`${route}-${w}`.padEnd(20), `สูง ${v.h}`, p.length ? '!! ' + p.join(' · ') : 'ok');
  await send('Target.disposeBrowserContext', { browserContextId }); on.delete(s);
} };
await Promise.all([1, 2, 3, 4].map(work)); console.log(problems ? `พบ ${problems} จุด` : 'ไม่พบหน้าล้น ข้อความถูกตัด หรือ error');
send('Browser.close').catch(() => {}); await new Promise((r) => setTimeout(r, 200)); chrome.kill('SIGKILL'); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); process.exit(0);
