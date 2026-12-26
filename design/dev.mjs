import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), port = +process.env.PORT || 33611, U = `http://127.0.0.1:${port}`, D = 'pfifo-dev-d', A = 'pfifo-dev-a', keep = root + '/e2e/.run/dev.json', IMG = 'gradle:9.9.4-jdk27';
const sh = (c, a, o) => execFileSync(c, a, { maxBuffer: 1e9, stdio: ['pipe', 'pipe', 'inherit'], ...o }).toString(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cache = fs.readdirSync(os.homedir() + '/.cache/pharmacy-e2e').map((d) => `${os.homedir()}/.cache/pharmacy-e2e/${d}`).filter((d) => fs.existsSync(d + '/ready') && fs.existsSync(d + '/jbang'))[0], cls = path.join(os.homedir(), '.cache/pharmacy-e2e/dev-classes');
const names = () => sh('docker', ['ps', '-a', '--format', '{{.Names}}']).split('\n');
const ready = async () => { for (let i = 0; i < 400; i++) { try { if ((await fetch(U + '/?q=', { signal: AbortSignal.timeout(4000) })).ok) return; } catch {} await sleep(50); } throw new Error('แอปไม่พร้อม: ' + sh('docker', ['logs', '--tail', '30', A])); };
const post = async (jar, n, body) => { const r = await fetch(`${U}/${n}`, { method: 'POST', headers: { origin: U, ...(jar.c ? { cookie: jar.c } : {}) }, body: body.join('\n') }); for (const c of r.headers.getSetCookie()) jar.c = c.split(';')[0]; return r.ok; };
const build = () => { fs.rmSync(cls, { recursive: true, force: true }); fs.mkdirSync(cls); sh('docker', ['run', '--rm', '-u', `${process.getuid()}:${process.getgid()}`, '-v', `${root}/A.java:/w/A.java:ro`, '-v', `${cls}:/out`, '-v', `${cache}/jars:/jars:ro`, IMG, 'javac', '-nowarn', '-d', '/out', '-cp', '/jars/*', '/w/A.java'], { stdio: ['ignore', 'pipe', 'pipe'] }); };
const app = async () => { if (names().includes(A)) sh('docker', ['rm', '-f', A]); sh('docker', ['run', '-d', '--name', A, '--network', `container:${D}`, '-v', `${cls}:/classes:ro`, '-v', `${cache}/jars:/jars:ro`, '-v', `${root}:/app:ro`, '-w', '/app', IMG, 'java', '-cp', '/classes:/jars/*', 'A']); await ready(); };
const mongo = (js) => sh('docker', ['exec', D, 'mongosh', '--quiet', 'a', '--eval', js]).trim();

function events(users) {
  const d = new Function(fs.readFileSync(root + '/design/data.js', 'utf8') + ';return DATA')(), day = (n) => new Date(Date.parse('2026-12-26') + n * 864e5).toISOString().slice(0, 10), out = [], push = (t, w, key, x) => out.push({ t: t.length < 17 ? t + ':00' : t, w, key, ...x });
  users.forEach((u, i) => push(`${day(-60)} 08:0${i}`, i ? 'admin' : 'setup', null, { raw: u }));
  const off = users[3], cut = off.o.split('\n'); cut[0] = ' admin/s-off'; cut[5] = 'n0'; push(`${day(0)} 08:50`, 'admin', null, { raw: { _id: cut[0], o: cut.join('\n') } });
  for (const [i, p] of d.products.entries()) push(`${day(-59)} 08:${10 + i}`, 'stock1', null, { b: ['t1', p.sku, p.name, p.unit, p.sku === 'MED-08' ? '95.00' : p.price, p.min] });
  const m8 = d.products.find((p) => p.sku === 'MED-08'), m15 = d.products.find((p) => !p.on); push(`${day(-4)} 11:00`, 'stock1', null, { b: ['t1', m8.sku, m8.name, m8.unit, m8.price, m8.min] }); push(`${day(-5)} 15:20`, 'stock1', null, { b: ['t0', m15.sku, m15.name, m15.unit, m15.price, m15.min] });
  for (const r of d.receipts) push(r.at, r.by, 'r' + r.id, { b: ['c', `${r.sku}/${r.lot}`, r.exp, r.cost, r.got], m: [[r.id, r.got]] });
  for (const h of d.moves.filter((m) => m.type === 'กัก')) push(h.at, h.who, null, { b: ['o1', h.lot, h.reason] });
  for (const k of d.moves.filter((m) => m.type === 'ปรับยอด')) push(k.at, k.who, null, { k: [k.r, k.q, k.reason], m: [[k.r, k.q]] });
  for (const o of d.orders) {
    push(o.at, '<g' + o.no, 'o' + o.no, { b: ['R', o.name, o.phone, o.total, o.lines.map((l) => `${l.sku} ${l.qty}`).join(' ')], c: [o.cost, ...o.cuts.map((c) => c.cost)].join(' '), m: o.cuts.map((c) => [c.r, -c.qty]), items: o.lines.map((l) => [l.sku, l.name, l.unit, l.price, l.qty].join('\n') + '\n').join('') });
    if (o.end) push(o.end.at, o.end.by, null, { end: o.no, code: o.state === 'COMPLETED' ? 'l' : 'e', why: o.end.reason, m: o.state === 'COMPLETED' ? [] : o.cuts.map((c) => [c.r, c.qty]) });
  }
  out.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0)); const at = Object.fromEntries(out.map((e, i) => [e.key, i]).filter((x) => x[0])), lot = Object.fromEntries(d.receipts.map((r) => [r.id, `${r.sku}/${r.lot}`]));
  return out.map((e, i) => {
    const id = e.end ? ` ${at['o' + e.end]}` : ` ${e.w}/s${i}`; if (e.raw) { const l = e.raw.o.split('\n'); l[1] = e.t; return { _id: e.raw._id, o: l.join('\n') }; }
    const body = e.end ? (e.code === 'l' ? ['l', at['o' + e.end]] : ['e', at['o' + e.end], e.why]) : e.k ? ['k', at['r' + e.k[0]], e.k[1], e.k[2]] : e.b;
    return { _id: id, o: [id, e.t, e.w, (e.m || []).map(([r, q]) => ` ${at['r' + r]} ${q} ${lot[r]} 0`).join(''), e.c || '', body.join('\n'), e.items || ''].join('\n') };
  });
}

const cmd = process.argv[2];
if (cmd === 'up' || cmd === 'reset') {
  build(); if (!names().includes(D)) { sh('docker', ['run', '-d', '--name', D, '-p', `127.0.0.1:${port}:8080`, 'mongo:9.0.9']); for (let i = 0; i < 60; i++) { try { sh('docker', ['exec', D, 'mongosh', '--quiet', '--eval', '1'], { stdio: 'pipe' }); break; } catch { await sleep(200); } } }
  if (cmd === 'reset' || mongo('print(db.a.countDocuments())') === '0') {
    mongo('db.a.deleteMany({})'); await app(); const jar = {}, pw = {}, list = [['admin', 'StockleAdmin'], ['sales1', 'Sale'], ['sales2', 'Sale'], ['sales3', 'Sale'], ['stock1', 'Stock'], ['stock2', 'Stock']];
    for (const [i, [u, r]] of list.entries()) { pw[u] = crypto.randomUUID(); if (!(await post(jar, i, ['n1', u, pw[u], r]))) throw new Error('สร้างบัญชีไม่ได้ ' + u); if (!i) await post(jar, 1, ['F', u, pw[u]]); }
    const users = JSON.parse(mongo('print(EJSON.stringify(db.a.find().toArray()))')).map((x) => { const l = x.o.split('\n'); return { _id: x._id, o: x.o, salt: l[1] }; }); mongo('db.a.deleteMany({})');
    sh('docker', ['exec', '-i', D, 'mongoimport', '--quiet', '-d', 'a', '-c', 'a', '--maintainInsertionOrder'], { input: events(users).map((x) => JSON.stringify(x)).join('\n') }); fs.mkdirSync(path.dirname(keep), { recursive: true }); fs.writeFileSync(keep, JSON.stringify({ url: U, passwords: pw }), { mode: 0o600 });
  }
  await app();
  console.log(`${U} พร้อม รหัสผ่านอยู่ใน e2e/.run/dev.json แก้ i.html แล้วรีเฟรชได้เลย แก้ A.java ให้สั่ง up อีกครั้ง`);
} else if (cmd === 'shots') {
  const [who, routes, sizes = '1440x900,1024x768,390x844', store = '{}'] = process.argv.slice(3), jar = {}, { passwords } = JSON.parse(fs.readFileSync(keep));
  if (who !== '-') { if (!(await post(jar, 1, ['F', who, passwords[who]]))) throw new Error('เข้าระบบไม่ได้'); }
  process.stdout.write(sh('node', [root + '/design/shots.mjs', U + '/', root + '/design/live', routes, sizes], { env: { ...process.env, COOKIE: jar.c || '', STORE: store } }));
} else if (cmd === 'data') {
  const jar = {}, { passwords } = JSON.parse(fs.readFileSync(keep)), who = process.argv[3]; if (who !== '-') await post(jar, 1, ['F', who, passwords[who]]);
  console.log((await (await fetch(U + '/?q=' + encodeURIComponent(process.argv[4] || ''), { headers: { cookie: jar.c || '' } })).text()).split('\r').map((r) => r.split('\n').join(' | ')).join('\n'));
} else if (cmd === 'down') { for (const n of [A, D]) if (names().includes(n)) sh('docker', ['rm', '-f', '-v', n]); console.log('ปิดแล้ว'); } else console.log('node design/dev.mjs up | reset | shots <ผู้ใช้ หรือ -> <หน้า,หน้า> [ขนาด] [sessionStorage เป็น JSON] | data <ผู้ใช้ หรือ -> [คำค้น] | down');
