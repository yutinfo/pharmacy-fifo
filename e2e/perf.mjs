import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CODE, FIRST, baht, encode, itemsField, line, product, receipt } from './app.mjs';
import { Chrome } from './chrome.mjs';
import { ROOT, Stack, cleanup, prepare } from './stack.mjs';
import { signIn } from './ui.mjs';

const PRODUCTS = 300, RECEIPTS = 1000, BILLS = 10000, CANCELLED = 700, PENDING = 300, RUNS = 7;
const at = process.argv.indexOf('--label'), label = at < 0 ? 'qa-perf' : process.argv[at + 1];
const began = Date.now();
let seed = 7;
const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;

function history(D) {
  const docs = [], queues = [...Array(PRODUCTS)].map(() => []), sku = (k) => 'P' + String(k).padStart(3, '0'), lots = [];
  const events = PRODUCTS + RECEIPTS + BILLS * 2 - PENDING, start = Date.parse(D + 'T00:00:00Z') - 90 * 864e5, step = Math.floor((89 * 864e5) / events);
  const time = () => new Date(start + docs.length * step).toISOString().slice(0, 19);
  const push = (e) => docs.push(encode({ ...e, _id: next() }));
  const next = () => FIRST + docs.length;
  const expiry = new Date(Date.parse(D) + 365 * 864e5).toISOString().slice(0, 10);
  let received = 0;
  const receive = (k) => {
    const id = next(), lot = `${sku(k)}/L${received}`, cost = 100 + rand(900);
    queues[k].push({ id, lot, left: 400, cost });
    lots.push(lot);
    push(receipt(id, time(), lot, expiry, 400, cost));
    received++;
  };
  for (let k = 0; k < PRODUCTS; k++) push(product(next(), time(), sku(k), 'ยาทดสอบ ' + k, 1000 + k, 5));
  for (let k = 0; k < PRODUCTS; k++) receive(k);
  const bills = [], cancelled = new Set();
  while (cancelled.size < CANCELLED) cancelled.add(rand(BILLS - PENDING));
  for (let i = 0; i < BILLS; i++) {
    while (received < RECEIPTS && received < PRODUCTS + Math.ceil(((RECEIPTS - PRODUCTS) * (i + 1)) / BILLS)) receive(received % PRODUCTS);
    const picks = new Set(), want = 1 + rand(3);
    while (picks.size < want) picks.add(rand(PRODUCTS));
    const rows = [], cuts = [];
    let total = 0, cost = 0;
    for (const k of [...picks].sort((a, b) => a - b)) {
      let need = 1 + rand(3);
      const qty = need, price = 1000 + k;
      for (const q of queues[k]) {
        const take = Math.min(need, q.left);
        if (!take) continue;
        q.left -= take;
        need -= take;
        cost += take * q.cost;
        cuts.push({ q, take });
        if (!need) break;
      }
      if (need) throw new Error('ข้อมูลจำลองมีของไม่พอ');
      total += qty * price;
      rows.push({ sku: sku(k), name: 'ยาทดสอบ ' + k, price, qty });
    }
    const id = next(), t = time().replace('T', ' '), m = cuts.map((c) => ` ${c.q.id} -${c.take} ${c.q.lot} 0`).join('');
    push({ id: ` <${t}.${i}/${id}`, t, w: `<${t}.${i}`, m, costs: [cost, ...cuts.map((c) => c.q.cost)].map(baht).join(' '), label: CODE.place, a: ['ลูกค้า ' + i, '08' + String(i).padStart(8, '0'), baht(total), itemsField(rows), ...rows.flatMap((r) => [r.sku, r.name, 'กล่อง', baht(r.price), String(r.qty)])] });
    bills.push(id);
    if (i >= BILLS - PENDING) continue;
    if (cancelled.has(i)) {
      for (const c of cuts) c.q.left += c.take;
      push({ id: ' ' + id, t: time().replace('T', ' '), w: 'sales1', m: cuts.map((c) => ` ${c.q.id} ${c.take} ${c.q.lot} 0`).join(''), costs: '0.00', label: CODE.cancel, a: [String(id), 'ไม่มารับ'] });
    } else push({ id: ' ' + id, t: time().replace('T', ' '), w: 'sales1', m: '', costs: '0.00', label: CODE.deliver, a: [String(id)] });
  }
  return { docs, bills, lots, sku };
}

const summary = (list) => { const s = [...list].sort((a, b) => a - b); return { median: s[s.length >> 1], max: s.at(-1) }; };
async function measure(name, call) {
  const times = [];
  let size = 0;
  for (let i = 0; i < RUNS; i++) {
    const t = performance.now(), r = await call(i);
    times.push(Math.round((performance.now() - t) * 10) / 10);
    if (r.status !== 200) throw new Error(`${name}: HTTP ${r.status}`);
    size = Math.max(size, Buffer.byteLength(r.text));
  }
  return { name, ...summary(times), bytes: size };
}

const middle = (list) => { const x = summary(list); return { median: Math.round(x.median), max: Math.round(x.max) }; };
async function screens(s) {
  const chrome = await Chrome.launch(), out = [];
  const paint = () => new Promise((ok) => { const t = () => { const e = performance.getEntriesByName('first-contentful-paint')[0]; e ? ok(e.startTime) : setTimeout(t, 5); }; t(); });
  const click = (name) => new Promise((ok, no) => { setTimeout(() => no(new Error('หน้าไม่เปลี่ยนใน 10 วินาที: ' + name)), 10000); const a = [...document.querySelectorAll('nav a')].find((x) => x.innerText.trim().startsWith(name)), t = performance.now(); new MutationObserver((m, o) => { o.disconnect(); requestAnimationFrame(() => setTimeout(() => ok(performance.now() - t))); }).observe(document.body, { childList: true }); a.click(); });
  const type = () => new Promise((ok) => { const q = document.querySelector('[type=search]'), t = performance.now(); q.value = q.value ? '' : 'P01'; q.dispatchEvent(new Event('input', { bubbles: true })); requestAnimationFrame(() => setTimeout(() => ok(performance.now() - t))); });
  try {
    for (const [who, list] of [['', ['หน้าร้าน']], ['sales1', ['บิลสั่งซื้อ']], ['stock1', ['สินค้า', 'ล็อต FIFO', 'ประวัติ']], ['admin', ['บิลสั่งซื้อ', 'สินค้า', 'ล็อต FIFO', 'ประวัติ', 'ยอดขายรายวัน', 'พนักงาน', 'บันทึกตรวจสอบ']]]) {
      const p = await chrome.page(s.url), got = new Map(list.map((n) => [n, { open: [], click: [], type: [] }]));
      if (who) await signIn(p, who, s.passwords[who]);
      if (list.length > 1) await p.eval(click, list.at(-1));
      for (let i = 0; i < RUNS; i++) for (const n of list) {
        const x = got.get(n);
        if (list.length > 1) x.click.push(await p.eval(click, n));
        if (await p.eval(() => !!document.querySelector('[type=search]'))) x.type.push(await p.eval(type), await p.eval(type));
        await p.reload();
        x.open.push(await p.eval(paint));
      }
      if (who === 'admin') {
        await p.eval(click, 'ประวัติ');
        const cap = await p.eval(() => { const all = [...document.querySelectorAll('section tbody tr')], shown = () => all.filter((x) => !x.hidden), q = document.querySelector('[type=search]'), before = shown().length, last = all.at(-1), word = last.textContent.match(/P\d+\/L\d+/)[0]; q.value = word; q.dispatchEvent(new Event('input', { bubbles: true })); return { rows: all.length, before, word, found: shown().length > 0 && shown().every((x) => x.textContent.includes(word)), last: !last.hidden }; });
        out.cap = { ...cap, pass: cap.rows > 500 && cap.before === 500 && cap.found && cap.last };
      }
      for (const [n, x] of got) out.push({ who: who || 'guest', page: n, open: middle(x.open), ...(x.click.length ? { click: middle(x.click) } : {}), ...(x.type.length ? { type: middle(x.type) } : {}), rows: await p.eval(() => document.querySelectorAll('tr,article').length) });
      await p.close();
    }
  } finally { await chrome.close(); }
  return out;
}

const env = await prepare(false), s = new Stack(env, 'perf');
try {
  await s.start();
  await s.setup([['sales1', 'S'], ['sales2', 'S'], ['stock1', 'K']]);
  const D = (await s.state(s.jar())).t.slice(0, 10), { docs, bills, lots, sku } = history(D);
  for (let i = 0; i < docs.length; i += 5000) await s.db.cmd({ insert: 'a', documents: docs.slice(i, i + 5000) });
  let t = performance.now();
  await s.reload();
  const ready = Math.round(performance.now() - t);
  const first = await s.state(s.jar()), loaded = Math.round(performance.now() - t);
  if (+first.n !== FIRST + docs.length) throw new Error(`แอปเห็น ${first.n} เหตุการณ์ ต้องได้ ${FIRST + docs.length}`);
  const guest = s.jar(), sales = s.jar('sales1'), stock = s.jar('stock1'), admin = s.jar('admin');
  for (const jar of [sales, stock, admin]) await s.use(jar);
  await s.state(guest);
  const counts = {};
  for (const e of (await s.state(admin)).rows.filter((x) => x.o === 'R')) { const k = e.x[0] === 'l' ? 'delivered' : e.x[0] === 'e' ? 'cancelled' : 'pending'; counts[k] = (counts[k] ?? 0) + 1; }
  const results = [];
  for (const [who, jar] of [['guest', guest], ['sales', sales], ['stock', stock], ['admin', admin]]) results.push(await measure(`GET /?q= ${who}`, () => s.look(jar, '')));
  const day = new Date(Date.parse(D) - 30 * 864e5).toISOString().slice(0, 10);
  results.push(await measure('ค้นเลขบิล (admin)', (i) => s.look(admin, String(bills[i * 1000]))));
  results.push(await measure('ค้นล็อต (admin)', (i) => s.look(admin, lots[i * 100])));
  results.push(await measure('ค้นวัน (admin)', () => s.look(admin, day)));
  results.push(await measure('สั่งซื้อหนึ่งบิล (guest)', (i) => s.api(guest, 'place', ['ลูกค้าวัดเวลา', '0812345678', line(sku(i), 1, 1000 + i)], { key: 'perf-' + i })));
  const waits = [], logins = { done: false };
  const six = Promise.all(['admin', 'sales1', 'stock1', 'admin', 'sales1', 'stock1'].map((n) => s.login(n))).finally(() => (logins.done = true));
  const busy = performance.now();
  while (!logins.done) {
    const t0 = performance.now(), r = await s.look(guest, '');
    if (r.status !== 200) throw new Error('หน้าลูกค้าระหว่างเข้าระบบ: HTTP ' + r.status);
    waits.push(Math.round((performance.now() - t0) * 10) / 10);
  }
  await six;
  const duringLogin = { logins: 6, loginsMs: Math.round(performance.now() - busy), requests: waits.length, ...summary(waits), limitMs: 200 };
  duringLogin.pass = duringLogin.max <= duringLogin.limitMs;
  const views = await screens(s);
  if (!duringLogin.pass || !views.cap.pass) process.exitCode = 1;
  const report = { label, duringLogin, screens: views, longTable: views.cap, products: PRODUCTS, receipts: RECEIPTS, bills: BILLS, events: +first.n, seen: counts, firstRestartMs: ready, firstDataMs: loaded, runs: RUNS, cpus: os.cpus().length, load: os.loadavg().map((x) => Math.round(x * 100) / 100), results, seconds: (Date.now() - began) / 1000 };
  const out = path.join(ROOT, 'e2e/evidence', label);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'perf.json'), JSON.stringify(report, null, 1));
  console.log(`${label}: เหตุการณ์ ${report.events} รายการ restart ครั้งแรก ${ready} ms อ่านข้อมูลครั้งแรกเสร็จ ${loaded} ms (load ${report.load[0]} บน ${report.cpus} CPU)`);
  console.log(`บิลที่ Admin ได้จาก q ว่าง: ${JSON.stringify(counts)}`);
  for (const r of results) console.log(`  ${r.name}: ค่ากลาง ${r.median} ms สูงสุด ${r.max} ms ขนาด ${r.bytes} bytes`);
  console.log(`  ${duringLogin.pass ? 'PASS' : 'FAIL'} หน้าลูกค้าระหว่างเข้าระบบพร้อมกัน 6 คน: ${duringLogin.requests} คำขอ ค่ากลาง ${duringLogin.median} ms สูงสุด ${duringLogin.max} ms (เกณฑ์ 200 ms) เข้าระบบครบใน ${duringLogin.loginsMs} ms`);
  for (const v of views) console.log(`  หน้า ${v.page} (${v.who}): เปิดใหม่ ${v.open.median}/${v.open.max} ms${v.click ? ` กดเปลี่ยนหน้า ${v.click.median}/${v.click.max}` : ''}${v.type ? ` พิมพ์กรอง ${v.type.median}/${v.type.max}` : ''}`);
  console.log(`  ${views.cap.pass ? 'PASS' : 'FAIL'} ตารางยาว ${views.cap.rows} แถว แสดงก่อน ${views.cap.before} แถว ค้น ${views.cap.word} แล้วเห็นแถวสุดท้ายที่ซ่อนอยู่: ${views.cap.last ? 'ใช่' : 'ไม่'}`);
  console.log(`ใช้เวลา ${report.seconds}s`);
} finally {
  await s.stop();
  await cleanup(env);
}
