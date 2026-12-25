import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cases } from './cases.mjs';
import { Chrome } from './chrome.mjs';
import { ROOT, Stack, cleanup, prepare } from './stack.mjs';

const arg = (n) => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1] || true; };
const final = process.argv.includes('--final'), only = arg('only')?.split(','), started = new Date();
const label = arg('label') || started.toISOString().slice(0, 19).replace(/[:T]/g, '-');
const out = path.join(ROOT, 'e2e/evidence', label);
const clean = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
const T0 = Date.now(), secs = () => ((Date.now() - T0) / 1000).toFixed(1) + 's';

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const env = await prepare(final);
console.log(`${label}: ${env.bytes} bytes, source ${env.hash}, ${final ? 'jbang A.java จากไฟล์ที่ส่ง' : 'ชุดรันเร็ว'} เตรียมเสร็จ ${secs()}`);
const chrome = await Chrome.launch(), results = [];
const todo = Object.entries(cases).filter(([id]) => !only || only.includes(id));

const SLOW = ['T18', 'X02', 'T15', 'T16', 'T07', 'X01', 'T06', 'T12', 'T02', 'T01', 'T17', 'T13', 'T09', 'S00'];
const rank = ([id]) => (SLOW.indexOf(id) + 1 || 99);
const list = todo.sort((a, b) => rank(a) - rank(b));

async function shard(name) {
  const s = new Stack(env, name);
  try {
    await s.start();
    console.log(`  [${name}] พร้อม ${secs()}`);
    const admin = await s.setup([['sales1', 'S'], ['sales2', 'S'], ['stock1', 'K']]);
    const users = await s.db.events();
    const D = (await s.state(admin)).t.slice(0, 10), seen = new Set();
    const WHO = { admin: ['admin', 'A'], sales: ['sales1', 'S'], sales2: ['sales2', 'S'], stock: ['stock1', 'K'] }, jars = { admin, sales: {}, sales2: {}, stock: {} };
    const alive = async () => clean(await Promise.all(Object.keys(WHO).map(async (k) => (await s.state(jars[k])).r))) === clean(Object.values(WHO).map((x) => x[1]));
    for (let next; (next = list.shift()); ) {
      const [id, k] = next, checks = [];
      if (!(await alive())) for (const [k, [name]] of Object.entries(WHO)) jars[k] = await s.login(name);
      const t = Date.now(), at = new Date().toISOString();
      const ok = (label, pass, note = '') => checks.push({ label, pass: !!pass, note });
      const c = {
        s, D, seen, ...jars, ok,
        eq: (label, got, want) => ok(label, clean(got) === clean(want), clean(got) === clean(want) ? clean(got).slice(0, 700) : `ได้ ${clean(got)?.slice(0, 1500)} ต้องได้ ${clean(want)?.slice(0, 1500)}`),
        file: (f) => path.join(out, `${id}-${f}`),
        reset: (events) => s.db.replace([...users, ...events]),
        page: async (width, height, who) => { const p = await chrome.page(s.url, { width, height }); if (who) await p.login(who, s.passwords[who]); return p; },
      };
      try {
        await k.run(c);
        if (!k.restarts) ok('session ของผู้ทดสอบทุกบทบาทยังใช้ได้จนจบเคส (การถูกปฏิเสธจึงไม่ได้มาจาก session หมด)', await alive());
      } catch (e) { ok('ทำงานจนจบ', false, String(e.stack || e).slice(0, 700)); }
      const pass = checks.length > 0 && checks.every((x) => x.pass);
      results.push({ id, title: k.title, status: pass ? 'PASS' : 'FAIL', at, ms: Date.now() - t, checks });
      console.log(`  ${pass ? 'PASS' : 'FAIL'} ${id} ${k.title} (${checks.filter((x) => x.pass).length}/${checks.length}, ${((Date.now() - t) / 1000).toFixed(1)}s)`);
      for (const x of checks.filter((x) => !x.pass)) console.log(`       ✗ ${x.label}: ${x.note}`);
    }
  } catch (e) {
    console.log(`  [${name}] หยุด: ${e.message}`);
    for (const [id, k] of list.splice(0)) results.push({ id, title: k.title, status: 'BLOCKED', at: new Date().toISOString(), ms: 0, checks: [{ label: 'เริ่มระบบ', pass: false, note: e.message.slice(0, 1500) }] });
  } finally {
    fs.writeFileSync(path.join(out, `${name}-mongo.log`), (await s.logs('d').catch(() => '')).split('\n').filter((l) => /20289|"Set failpoint"/.test(l)).join('\n'));
    if (results.some((r) => r.status !== 'PASS')) fs.writeFileSync(path.join(out, `${name}-app.log`), (await s.logs('a').catch(() => '')).slice(-20000));
    await s.stop().catch((e) => console.log('stop: ' + e.message));
  }
}

await Promise.all([...Array(Math.min(list.length, 4)).keys()].map((i) => shard('s' + i)));
await chrome.close();
await cleanup(env);
results.sort((a, b) => (a.id < b.id ? -1 : 1));
let commit = '';
try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim(); } catch {}
const count = (s) => results.filter((r) => r.status === s).length;
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ label, started, seconds: (Date.now() - T0) / 1000, mode: final ? 'jbang A.java' : 'fast', bytes: env.bytes, files: env.files, source: env.hash, commit, pass: count('PASS'), fail: count('FAIL'), blocked: count('BLOCKED'), results }, null, 1));
console.log(`${label}: PASS ${count('PASS')} FAIL ${count('FAIL')} BLOCKED ${count('BLOCKED')} จาก ${results.length} เคส ${results.reduce((a, r) => a + r.checks.length, 0)} จุดตรวจ ใน ${secs()}`);
process.exit(count('PASS') === results.length ? 0 : 1);
