import fs from 'node:fs';
import path from 'node:path';
import { FIRST, hold, line, product, receipt, satang } from './app.mjs';
import { ROOT, Stack, prepare } from './stack.mjs';

const at = process.argv.indexOf('--port'), port = at < 0 ? 0 : +process.argv[at + 1];
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'sample/data.json')));
const env = await prepare(false), s = new Stack(env, 'demo');
if (port) Object.defineProperty(s, 'port', { get: () => port, set() {} });
await s.start();
const admin = await s.setup([['sales1', 'S'], ['sales2', 'S'], ['stock1', 'K']]), users = await s.db.events();
const D = (await s.state(admin)).t.slice(0, 10), day = (n) => new Date(Date.parse(D) + n * 864e5).toISOString().slice(0, 10);
const rows = [
  ...data.products.map((p) => [p.day, (i, t) => product(i, t, p.sku, p.name, satang(p.price), p.alert, true, p.unit)]),
  ...data.receipts.map((r) => [r.day, (i, t) => receipt(i, t, r.lot, day(r.expires), r.qty, satang(r.cost))]),
  ...data.holds.map((h) => [h.day, (i, t) => hold(i, t, h.lot, true, h.reason)]),
].sort((a, b) => a[0] - b[0]);
await s.db.replace([...users, ...rows.map(([n, make], i) => make(FIRST + i, day(n) + 'T09:00:00'))]);
const price = Object.fromEntries(data.products.map((p) => [p.sku, satang(p.price)])), sales = await s.login('sales1');
const must = async (r) => { const x = await r; if (!x.ok) throw new Error(`${x.status} ${x.text}`); return x.text; };
for (const o of data.orders) {
  const id = await must(s.api(s.jar(), 'place', [o.name, o.phone, ...Object.entries(o.items).map(([sku, q]) => line(sku, q, price[sku]))]));
  if (o.then) await must(s.api(sales, o.then, o.then === 'cancel' ? [id, o.reason] : [id]));
}
const file = path.join(ROOT, 'e2e/.run/demo-accounts.txt');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, `เว็บตัวอย่าง ${s.url}\nใช้ได้เฉพาะเครื่องนี้ ข้อมูลสมมติทั้งหมด ไฟล์นี้ไม่ถูกเก็บใน git\n` + [['admin', 'Admin'], ['sales1', 'Sales'], ['stock1', 'Stock']].map(([n, r]) => `\n${r}\n  ชื่อ ${n}\n  รหัส ${s.passwords[n]}\n`).join(''), { mode: 0o600 });
console.log(`${s.url}\nบัญชีทดลองอยู่ใน ${path.relative(process.cwd(), file)}\nปิดด้วย: docker compose -p ${s.project} down -v`);
s.db.close();
process.exit(0);
