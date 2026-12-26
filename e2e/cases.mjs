import http from 'node:http';
import { args, available, balances, body, claim, CODE, customer, FIRST, heldReason, HOLD, hold, itemsField, line, lines, moves, OP, OPEN, opOf, product, real, receipt, request, ROLES, sales, satang, secret, statedCost, statedTotal, status } from './app.mjs';
import { sleep } from './stack.mjs';

const SKU = 'MED-01', P = FIRST, R = (n) => FIRST + n, NAME = 'พาราเซตามอล 500 มก.';
export const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const range = (n) => [...Array(n).keys()];
const uniq = (a) => [...new Set(a)];
const cuts = (e) => moves(e).map((m) => [m.r - FIRST, m.l, -m.q, m.c]);
const cost = (e) => moves(e).reduce((a, m) => a - m.q * m.c, 0);
const total = (e) => lines(e).reduce((a, l) => a + l.price * l.qty, 0);
const orders = (ev) => ev.filter((e) => e.o === OP.place);
const bills = (st) => st.e.filter((e) => e.o === OP.place);
const row = (st, id) => st.e.find((e) => e._id === +id);

export const standard = (D) => [
  product(P, plus(D, -60) + 'T08:00:00', SKU, NAME),
  receipt(R(1), plus(D, -50) + 'T09:00:00', 'MED-01/X', D, 8, 500),
  receipt(R(2), plus(D, -40) + 'T09:00:00', 'MED-01/Q', plus(D, 90), 6, 550),
  receipt(R(3), plus(D, -30) + 'T09:00:00', 'MED-01/A', plus(D, 180), 5, 600),
  receipt(R(4), plus(D, -20) + 'T09:00:00', 'MED-01/B', plus(D, 10), 4, 700),
  receipt(R(5), plus(D, -10) + 'T09:00:00', 'MED-01/A', plus(D, 180), 3, 800),
  hold(R(6), plus(D, -9) + 'T09:00:00', 'MED-01/Q', true, 'รอผลตรวจคุณภาพ'),
];
const second = (D, { sku = 'MED-02', name = 'วิตามินซี', price = 2000, min = 1, open = true, qty = 1 } = {}) => [product(R(7), plus(D, -8) + 'T08:00:00', sku, name, price, min, open), receipt(R(8), plus(D, -7) + 'T09:00:00', sku + '/Z', plus(D, 200), qty, 900)];

const packed = (D, k, sku, times) => standard(D).map((e, i) => {
  const id = FIRST + 7 * k + i, t = times[i] ?? e.t, own = (s) => s.replace(SKU, sku);
  if (i === 0) return product(id, t, sku, NAME);
  if (i === 6) return hold(id, t, own(e.a[0]), true, e.a[1]);
  return receipt(id, t, own(e.a[0]), e.a[1], +e.a[3], satang(e.a[2]));
});

export const ledger = (events) => {
  const r = {};
  for (const e of events) for (const m of moves(e)) r[m.r - FIRST] = (r[m.r - FIRST] || 0) + m.q;
  return r;
};
const tally = (st, ev) => { const l = ledger(ev), b = Object.entries(balances(st)); return b.length === Object.keys(l).length && b.every(([k, q]) => l[k - FIRST] === q && q >= 0); };
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const buy = (c, jar, ls, key, opt = {}) => c.s.api(jar, 'place', ['ลูกค้าทดสอบ', '0812345678', ...ls], { ...(key ? { key } : {}), ...opt });
const one = (q, price) => [line(SKU, q, price)];

const valid = (c, i, pass) => ({ product: [SKU, 'ก', 'ข', '1.00', '5', OPEN.yes], receive: ['MED-01/A', plus(c.D, 180), '1', '1.00'], adjust: [String(R(3)), '1', 'ก'], hold: ['MED-01/A', HOLD.on, 'ก'], staff: ['stock1', pass, ROLES.A], deliver: [i], cancel: [i, 'ก'] });

async function refused(c, label, call, { any = false } = {}) {
  const before = JSON.stringify(await c.s.db.events()), r = await call(), after = JSON.stringify(await c.s.db.events());
  const good = after === before && (any ? r.status >= 400 && r.status < 500 : r.status === 404);
  if (!any) c.refusal(label, r);
  c.ok(label, good, `HTTP ${r.status} "${r.text.slice(0, 90)}" ข้อมูลใน DB ${after === before ? 'เหมือนเดิม' : 'เปลี่ยน'}`);
  return r;
}

async function harmless(c, label, call) {
  const before = JSON.stringify(await c.s.db.events()), r = await call(), after = JSON.stringify(await c.s.db.events());
  c.ok(label, r.status < 500 && after === before, `HTTP ${r.status} "${r.text.slice(0, 90)}" ข้อมูลใน DB ${after === before ? 'เหมือนเดิมทุกตัวอักษร' : 'เปลี่ยน'}`);
  return r;
}

async function balanced(c, label = 'ยอดทุกครั้งรับ = ผลรวมความเคลื่อนไหวใน DB และไม่ติดลบ') {
  const st = await c.s.state(c.admin), ev = await c.s.db.events(), l = ledger(ev);
  c.eq(label, Object.fromEntries(Object.entries(balances(st)).map(([k, q]) => [k - FIRST, q])), l);
  c.ok('ไม่มีครั้งรับใดติดลบ', Object.values(l).every((q) => q >= 0), JSON.stringify(l));
}

const checkout = (c, p, name = 'สมหญิง ใจดี', phone = '0898765432') => c.ui.placeOrder(p, name, phone);
const shop = async (c, p, sku = SKU) => (await c.ui.products(p)).filter((x) => x.sku === sku);
const item = (qty, free, price, sum, sku = SKU, name = NAME) => ({ sku, name, unit: 'กล่อง', price, qty, free, sum });
const shopItems = async (c, p, sku) => (await shop(c, p, sku)).map((x) => item(x.qty, x.free, x.price, x.sum, x.sku, x.name));
const qtys = async (c, p) => (await c.ui.cart(p)).map((x) => x.qty);
const failedSkus = async (c, p) => (await c.ui.failure(p))?.items.map((x) => x.sku) ?? null;
const need = (free, price = '12.50', sku = SKU, name = NAME) => ({ sku, name, unit: 'กล่อง', price, free });
const needs = async (c, p) => (await c.ui.failure(p))?.items.map((x) => need(x.free, x.price, x.sku, x.name)) ?? null;
const ids = (list) => list.map((x) => +x.id);
const last = (p) => { const { method, status } = p.docs.at(-1); return [method, status]; };
const browserLogin = async (c, p, who) => p.eval(async (u, pw) => (await fetch('/1', { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: ['F', u, pw].join('\n') })).status, who, c.s.passwords[who]);
const browserRole = (p) => p.eval(async () => (await (await fetch('/?q=')).text()).split('\r')[0].split('\n')[2]);

export const cases = {
  S00: {
    title: 'ข้อมูลตั้งต้นที่ใส่ตรงลง DB ตรงกับที่แอปเขียนเองผ่าน API เมื่อย้อนเวลา',
    async run(c) {
      await c.reset([]);
      const want = standard(c.D), k = c.stock;
      for (const e of want) {
        await c.s.clock(e.t);
        const r = await c.s.api(k, opOf(e), args(e));
        if (!r.ok) c.ok(`${opOf(e)} ผ่าน API`, false, `HTTP ${r.status}`);
      }
      await c.s.clock();
      const got = (await c.s.db.events()).slice(FIRST);
      const shape = ({ id, t, ...e }) => ({ ...e, day: t.slice(0, 10) });
      c.eq('เหตุการณ์ที่แอปเขียน = ชุดข้อมูลตั้งต้นทุกช่อง', got.map(shape), want.map(shape));
      c.eq('พร้อมขายจากข้อมูลที่แอปเขียนเอง', available(await c.s.state(k)), 12);
    },
  },

  T01: {
    title: 'ตะกร้า',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D, { qty: 3 })]);
      const n = (await c.s.db.events()).length;
      const data = await c.s.state(c.s.jar());
      c.eq('ข้อมูลหน้าร้านของลูกค้า: SKU ชื่อ หน่วย ราคา ยอดพร้อมขาย', data.goods.map((g) => [g.sku, g.name, g.unit, g.price, g.free, g.real]).sort(), [[SKU, NAME, 'กล่อง', '12.50', 12, undefined], ['MED-02', 'วิตามินซี', 'กล่อง', '20.00', 3, undefined]]);
      for (const [label, w, h] of [['เดสก์ท็อป', 1440, 900], ['มือถือ', 390, 844]]) {
        let p;
        await c.see(`${label}: ค้นด้วย SKU`, async () => { p = await c.page(w, h); await c.ui.searchProducts(p, 'MED-01'); return [[(await shop(c, p)).length, (await shop(c, p, 'MED-02')).length], [1, 0]]; });
        await c.see(`${label}: ค้นด้วยบางส่วนของชื่อ`, async () => { await c.ui.searchProducts(p, 'ตามิน'); return [[(await shop(c, p)).length, (await shop(c, p, 'MED-02')).length], [0, 1]]; });
        await c.see(`${label}: แสดงจำนวนที่เลือก สถานะ SKU ชื่อ หน่วย ราคา และยอดต่อรายการ`, async () => { await c.ui.searchProducts(p, ''); return [await shopItems(c, p, SKU), [item(0, 12, '12.50', '0.00')]]; });
        await c.see(`${label}: เพิ่ม 3`, async () => { await c.ui.setQuantity(p, SKU, 3); return [await qtys(c, p), [3]]; });
        await c.see(`${label}: เพิ่มอีก 4 ด้วยปุ่มเพิ่มของช่องจำนวน รวมเป็นบรรทัดเดียว`, async () => { await c.ui.stepQuantity(p, SKU, 4); return [[await qtys(c, p), (await shop(c, p)).length], [[7], 1]]; });
        await c.see(`${label}: ยอดต่อรายการและยอดรวม 87.50 + 40.00 = 127.50`, async () => { await c.ui.setQuantity(p, 'MED-02', 2); return [[await shopItems(c, p, SKU), await shopItems(c, p, 'MED-02'), await c.ui.total(p)], [[item(7, 12, '12.50', '87.50')], [item(2, 3, '20.00', '40.00', 'MED-02', 'วิตามินซี')], '127.50']]; });
        await c.see(`${label}: รีเฟรชแล้วยังอยู่`, async () => { await p.shot(c.file(`cart-${w}.jpg`)); await p.reload(); return [[await qtys(c, p), last(p)[1]], [[7, 2], 200]]; });
        await c.see(`${label}: เปิดหน้าร้านใหม่ใน session เดิม ตะกร้ายังอยู่`, async () => { await p.goto(c.s.url); return [[await qtys(c, p), last(p)], [[7, 2], ['GET', 200]]]; });
        await c.see(`${label}: ลดเหลือ 6 ยอด 75.00`, async () => { await c.ui.stepQuantity(p, SKU, -1); return [[(await qtys(c, p))[0], await shopItems(c, p, SKU)], [6, [item(6, 12, '12.50', '75.00')]]]; });
        await c.see(`${label}: พิมพ์จำนวนแล้วกด Enter ได้ 5 ตามที่พิมพ์`, async () => { await c.ui.setQuantity(p, SKU, 5); return [await qtys(c, p), [5, 2]]; });
        await c.see(`${label}: ลบแล้วว่าง (ใส่ 0 หรือลบตัวเลขทิ้ง)`, async () => { await c.ui.setQuantity(p, SKU, 0); await c.ui.setQuantity(p, 'MED-02', ''); return [[await qtys(c, p), await c.ui.total(p)], [[], '0.00']]; });
        await c.see(`${label}: หน้าไม่ล้นแนวนอน`, async () => [(await p.overflow()) <= 0, true]);
        await c.see(`${label}: ไม่มี error ใน console`, async () => { const errors = p.errors; await p.close(); return [errors, []]; });
      }
      c.eq('สต็อกและเหตุการณ์ใน DB ไม่เปลี่ยน', (await c.s.db.events()).length, n);
    },
  },

  T02: {
    title: 'รายงานก่อนขายและขาย 7',
    async run(c) {
      await c.reset(standard(c.D));
      const before = await c.s.state(c.stock);
      const rec = (st, n) => { const e = row(st, R(n)); return [e.a[0], e.a[1], e.x.split(' ')[0], heldReason(e)]; };
      c.eq('ข้อมูลครั้งรับ: ล็อต วันหมดอายุ คงเหลือ และเหตุผลที่กัก', range(5).map((i) => rec(before, i + 1)), [['MED-01/X', c.D, '8', ''], ['MED-01/Q', plus(c.D, 90), '6', 'รอผลตรวจคุณภาพ'], ['MED-01/A', plus(c.D, 180), '5', ''], ['MED-01/B', plus(c.D, 10), '4', ''], ['MED-01/A', plus(c.D, 180), '3', '']]);
      c.eq('ยอดจริง 26 พร้อมขาย 12 ในข้อมูล', [available(before), real(before), before.goods[0].min], [12, 26, '5']);
      for (const [word, n] of [['รอผลตรวจคุณภาพ', [R(6), R(2)]], ['MED-01/Q', [R(6), R(2)]]]) c.eq(`ค้น ${word} จากข้อมูล`, (await c.s.search(c.stock, word)).rows.map((e) => e._id), n);
      let k, g, a;
      const flags = async () => Object.fromEntries((await c.ui.receipts(k)).map((x) => [x.id - FIRST, [x.lot, x.received, x.left, x.expired, x.held, x.soon]]));
      await c.see('หน้าคลัง: X หมดอายุ Q ถูกกัก B ใกล้หมดอายุ A ไม่มีป้ายเตือน', async () => {
        k = await c.page(1440, 900, 'stock1');
        await c.ui.openPage(k, 'stock');
        return [await flags(), { 1: ['MED-01/X', 8, 8, true, false, false], 2: ['MED-01/Q', 6, 6, false, true, false], 3: ['MED-01/A', 5, 5, false, false, false], 4: ['MED-01/B', 4, 4, false, false, true], 5: ['MED-01/A', 3, 3, false, false, false] }];
      });
      await c.see('หน้าคลัง: ยอดจริง 26 พร้อมขาย 12 ยังไม่เตือนใกล้หมด', async () => [await c.ui.stockOf(k, SKU), { free: 12, real: 26, low: false }]);
      for (const [word, n] of [['MED-01/X', [R(1)]], ['MED-01/B', [R(4)]], ['MED-01/Q', [R(2)]]]) await c.see(`หน้าคลัง: ค้น ${word} เพื่อดูรายงาน`, async () => { await c.ui.searchRecords(k, word); return [ids(await c.ui.receipts(k)), n]; });
      await c.see('หน้าคลัง: ครั้งรับที่ถูกกักแสดงเหตุผลที่กัก', async () => { await c.ui.searchRecords(k, 'MED-01/Q'); return [(await c.ui.text(k)).includes('รอผลตรวจคุณภาพ'), true]; });
      await c.see('ภาพหน้าคลังก่อนขาย', async () => { await c.ui.searchRecords(k, ''); await k.shot(c.file('stock-before.jpg')); return [true, true]; });
      await c.via(async () => { g = await c.page(390, 844); await c.ui.setQuantity(g, SKU, 7); await checkout(c, g); }, async () => { g = c.s.jar(); await c.s.api(g, 'place', ['สมหญิง ใจดี', '0898765432', ...one(7)]); });
      const ev = await c.s.db.events(), o = orders(ev)[0];
      await c.see('ไม่มีข้อความผิดพลาด', async () => [[await c.ui.failure(g), g.alerts], [null, []]]);
      c.eq('มี order เดียว', orders(ev).length, 1);
      c.eq('ตัด R03×5 และ R04×2', cuts(o), [[3, 'MED-01/A', 5, 600], [4, 'MED-01/B', 2, 700]]);
      c.eq('ต้นทุน 44.00 ทั้งที่คำนวณจากการตัดและที่แอปบันทึก', [cost(o), statedCost(o)], [4400, 4400]);
      c.eq('ยอดบิล 87.50 ทั้งที่คำนวณจากรายการและที่แอปบันทึก', [total(o), statedTotal(o)], [8750, 8750]);
      c.eq('เก็บชื่อและเบอร์ของลูกค้า', customer(o), { name: 'สมหญิง ใจดี', phone: '0898765432' });
      c.eq('เก็บชื่อสินค้า หน่วย ราคา จำนวน', lines(o), [{ sku: SKU, name: NAME, unit: 'กล่อง', price: 1250, qty: 7 }]);
      await c.see('ใบยืนยันมีเลข รายการ ยอด และสถานะ', async () => { const r = await c.ui.receiptShown(g); return [[r.id, r.status, r.total, r.items], [o._id, 'PLACED', '87.50', [{ sku: SKU, name: NAME, qty: 7 }]]]; });
      await c.see('หน้าจอเลื่อนไปที่ใบยืนยันใหม่และเน้นแถวนั้น', async () => { const r = await c.ui.receiptShown(g); await g.shot(c.file('receipt-mobile.jpg')); return [[r.highlighted, r.inView], [true, true]]; });
      await c.see('ตะกร้าถูกล้าง', async () => [await c.ui.cart(g), []]);
      await c.see('รีเฟรชแล้วยังดูใบยืนยันได้ และไม่ส่งคำสั่งซื้อซ้ำ', async () => { await g.reload(); return [[ids(await c.ui.bills(g)), last(g), orders(await c.s.db.events()).length], [[o._id], ['GET', 200], 1]]; });
      const after = await c.s.state(c.stock);
      c.eq('ยอดจริง 19 พร้อมขาย 5 ในข้อมูล', [available(after), real(after)], [5, 19]);
      await c.see('หน้าคลัง: ยอดจริง 19 พร้อมขาย 5 เตือนใกล้หมด', async () => { await k.reload(); await c.ui.openPage(k, 'stock'); const s = await c.ui.stockOf(k, SKU); await k.shot(c.file('stock-after.jpg')); return [s, { free: 5, real: 19, low: true }]; });
      const own = (await c.s.state(c.admin));
      c.eq('Admin ได้ยอดบิลและต้นทุนรวม 44.00 ในข้อมูล', [row(own, o._id).a[2], row(own, o._id).costs], ['87.50', '44.00 6.00 7.00']);
      await c.see('Admin เห็นยอดบิลและต้นทุนรวม 44.00', async () => { a = await c.page(1440, 900, 'admin'); await c.ui.openPage(a, 'bills'); const b = (await c.ui.bills(a)).find((x) => x.id === o._id); await a.shot(c.file('admin.jpg')); return [[b?.total, b?.cost, b?.unitCosts], ['87.50', '44.00', ['6.00', '7.00']]]; });
      await c.see('ไม่มี error ใน console', async () => { const errors = [...k.errors, ...g.errors, ...a.errors]; await Promise.all([k.close(), g.close(), a.close()]); return [errors, []]; });
      await balanced(c);
    },
  },

  T03: {
    title: 'ขาย 10 และค้นย้อนล็อต A',
    async run(c) {
      await c.reset(standard(c.D));
      const g = c.s.jar();
      await buy(c, g, one(10));
      const o = orders(await c.s.db.events())[0];
      c.eq('ตัด R03×5 R04×4 R05×1', cuts(o), [[3, 'MED-01/A', 5, 600], [4, 'MED-01/B', 4, 700], [5, 'MED-01/A', 1, 800]]);
      c.eq('ต้นทุน 66.00 ทั้งที่คำนวณจากการตัดและที่แอปบันทึก', [cost(o), statedCost(o)], [6600, 6600]);
      const found = async () => bills(await c.s.search(c.stock, 'MED-01/A'));
      const hit = await found();
      c.eq('ค้น MED-01/A พบ order เดียว', hit.map((e) => e._id), [o._id]);
      c.eq('แยกการตัด A สองครั้ง', moves(hit[0]).map((m) => [m.r, m.q, m.l]), [[R(3), -5, 'MED-01/A'], [R(4), -4, 'MED-01/B'], [R(5), -1, 'MED-01/A']]);
      c.eq('แสดงต้นทุนรวม 66.00 และต้นทุนต่อหน่วยของการตัดแต่ละครั้ง', hit[0].costs, '66.00 6.00 7.00 8.00');
      let k;
      await c.see('หน้าจอค้น MED-01/A พบ order เดียว แยกการตัดและต้นทุน', async () => {
        k = await c.page(1440, 900, 'stock1');
        await c.ui.openPage(k, 'bills');
        await c.ui.searchRecords(k, 'MED-01/A');
        const b = await c.ui.bills(k);
        await k.shot(c.file('trace.jpg'));
        return [b.map((x) => [x.id, x.cuts]), [[o._id, [{ receipt: R(3), lot: 'MED-01/A', qty: 5 }, { receipt: R(4), lot: 'MED-01/B', qty: 4 }, { receipt: R(5), lot: 'MED-01/A', qty: 1 }]]]];
      });
      await c.see('หน้าจอ Admin เห็นต้นทุนรวม 66.00 และต้นทุนต่อหน่วยของการตัดแต่ละครั้ง', async () => {
        const a = await c.page(1440, 900, 'admin');
        await c.ui.openPage(a, 'bills');
        const b = (await c.ui.bills(a)).find((x) => x.id === o._id);
        await a.close();
        return [[b?.cost, b?.unitCosts], ['66.00', ['6.00', '7.00', '8.00']]];
      });
      await c.s.api(c.stock, 'receive', ['MED-01/AB', plus(c.D, 100), '9', '1.00']);
      await buy(c, g, one(3));
      const o2 = orders(await c.s.db.events())[1];
      await buy(c, g, one(2));
      const o3 = orders(await c.s.db.events())[2];
      const all = (await found()).map((e) => e._id);
      c.ok('order ที่ตัด A บางส่วนก็พบ', cuts(o2).some((x) => x[1] === 'MED-01/A') && all.includes(o2._id), JSON.stringify([cuts(o2), all]));
      c.ok('order ที่ใช้ล็อต AB เท่านั้นไม่ปน', cuts(o3).every((x) => x[1] === 'MED-01/AB') && !all.includes(o3._id), JSON.stringify([cuts(o3), all]));
      const t = (await c.s.state(c.stock)).raw;
      c.ok('Stock ไม่ได้รับข้อมูลลูกค้า', !t.includes('ลูกค้าทดสอบ') && !t.includes('0812345678'));
      await c.see('หน้าจอค้น A: พบ o2 ไม่พบ o3 และ Stock ไม่เห็นข้อมูลลูกค้า', async () => { await k.reload(); await c.ui.openPage(k, 'bills'); await c.ui.searchRecords(k, 'MED-01/A'); const v = ids(await c.ui.bills(k)), s = await c.ui.text(k); return [[v.includes(o2._id), v.includes(o3._id), s.includes('ลูกค้าทดสอบ') || s.includes('0812345678')], [true, false, false]]; });
      await c.s.api(c.sales, 'cancel', [String(o._id), 'ทดสอบ']);
      const x = (await found()).find((e) => e._id === o._id);
      c.eq('order ยกเลิกยังค้นพบพร้อมสถานะ', [x?.x[0], status(await c.s.search(c.stock, 'MED-01/A'), o._id)], ['e', 'CANCELLED']);
      await c.see('หน้าจอ order ยกเลิกยังค้นพบพร้อมสถานะ', async () => { await k.reload(); await c.ui.openPage(k, 'bills'); await c.ui.searchRecords(k, 'MED-01/A'); const b = (await c.ui.bills(k)).find((y) => y.id === o._id); await k.close(); return [b?.status, 'CANCELLED']; });
      await balanced(c);
    },
  },

  T04: {
    title: 'เวลารับเท่ากัน ใช้รหัสตัดสิน',
    async run(c) {
      const same = plus(c.D, -25) + ' 09:00:00', early = plus(c.D, -45) + ' 09:00:00';
      const sets = [...range(10).map((k) => packed(c.D, k, 'T4-' + k, { 3: same, 4: same })), packed(c.D, 10, 'T4-E', { 5: early })];
      await c.reset(sets.flat());
      const runs = [];
      for (const k of range(10)) {
        await buy(c, c.s.jar(), [line('T4-' + k, 1)]);
        const o = orders(await c.s.db.events()).at(-1);
        runs.push(moves(o).map((m) => m.r - FIRST - 7 * k).join());
      }
      c.eq('10 รอบ ตัด R03 ก่อนทุกครั้ง', runs, range(10).map(() => '3'));
      await buy(c, c.s.jar(), [line('T4-E', 4)]);
      c.eq('เวลารับมาก่อนรหัส: R05 ที่รับก่อนถูกตัดก่อน', moves(orders(await c.s.db.events()).at(-1)).map((m) => [m.r - FIRST - 70, -m.q]), [[5, 3], [3, 1]]);
      await balanced(c);
    },
  },

  T05: {
    title: 'ของไม่พอ',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D)]);
      const before = ledger(await c.s.db.events());
      await refused(c, 'สั่ง 13 จากพร้อมขาย 12', () => buy(c, c.s.jar(), one(13)));
      await refused(c, 'สั่ง 2 ร่วมกับ MED-02 ที่มีไม่พอ', () => buy(c, c.s.jar(), [line(SKU, 2), line('MED-02', 2, 2000)]));
      await refused(c, 'ของไม่พอพร้อมกันสองรายการ', () => buy(c, c.s.jar(), [line(SKU, 13), line('MED-02', 2, 2000)]));
      await refused(c, 'SKU ซ้ำสองช่องรวมเกินของ', () => buy(c, c.s.jar(), [line(SKU, 7), line(SKU, 6)]));
      c.eq('ยอดทุก SKU คงเดิม', ledger(await c.s.db.events()), before);
      const fresh = () => c.reset([...standard(c.D), ...second(c.D)]);
      const inCart = async (p) => (await c.ui.cart(p)).map((x) => [x.sku, x.qty]);
      const limited = async (p) => (await c.ui.failure(p))?.atLimit.map((x) => x.sku) ?? [];
      for (const [label, typed, held, warned, taken, blame] of [
        ['สั่ง 13 จากพร้อมขาย 12', { [SKU]: 13 }, [[SKU, 12]], [SKU], [line(SKU, 1)], [SKU]],
        ['สั่ง 2 ร่วมกับ MED-02 ที่มีไม่พอ (ไม่โทษ MED-01 ที่มีพอ)', { [SKU]: 2, 'MED-02': 2 }, [[SKU, 2], ['MED-02', 1]], ['MED-02'], [line('MED-02', 1, 2000)], ['MED-02']],
        ['ของไม่พอพร้อมกันสองรายการ', { [SKU]: 13, 'MED-02': 2 }, [[SKU, 12], ['MED-02', 1]], [SKU, 'MED-02'], [line(SKU, 1), line('MED-02', 1, 2000)], [SKU, 'MED-02']],
      ]) await c.see(`หน้าจอกันตอนใส่และบอกเฉพาะรายการที่ต้องแก้ตอนยืนยัน: ${label}`, async () => {
        await fresh();
        const q = await c.page(390, 844);
        for (const [sku, n] of Object.entries(typed)) await c.ui.setQuantity(q, sku, n);
        const first = [await inCart(q), (await limited(q)).sort()];
        await buy(c, c.s.jar(), taken);
        const before = (await c.s.db.events()).length;
        await checkout(c, q);
        const got = [...first, (await failedSkus(c, q))?.sort() ?? null, await inCart(q), (await c.s.db.events()).length - before];
        await q.close();
        return [got, [held, warned, blame, held, 0]];
      });
      await fresh();
      let p;
      await c.see('ใส่ตะกร้าเกินของที่มี: เตือนพร้อมชื่อสินค้าทันที จำนวนถูกจำกัดที่ของที่มี', async () => { p = await c.page(390, 844); await c.ui.setQuantity(p, SKU, 13); return [[(await c.ui.failure(p))?.atLimit.map((x) => x.name), await qtys(c, p)], [[NAME], [12]]]; });
      await c.see('หน้าจอแจ้งรายการที่ต้องแก้เป็นชื่อสินค้า ไม่ใช่รหัสภายใน', async () => { await buy(c, c.s.jar(), one(1)); await checkout(c, p); return [await needs(c, p), [need(11)]]; });
      await c.see('ตะกร้ายังอยู่ และมีเพียงบิลของผู้ซื้อคนอื่น', async () => [[await qtys(c, p), orders(await c.s.db.events()).map((o) => lines(o)[0].qty)], [[12], [1]]]);
      await fresh();
      c.eq('ยังไม่มี order', orders(await c.s.db.events()).length, 0);
      await c.via(async () => { await p.reload(); await c.ui.setQuantity(p, SKU, 12); await checkout(c, p); }, () => buy(c, c.s.jar(), one(12)));
      c.eq('แก้เป็น 12 แล้วสั่งได้', orders(await c.s.db.events()).map((o) => lines(o)[0].qty), [12]);
      c.eq('ข้อมูลหน้าร้านบอกของหมด', available(await c.s.state(c.s.jar())), 0);
      await c.see('ของหมดขึ้นป้ายหมดในรายการสินค้า', async () => { const x = await shop(c, p); await p.shot(c.file('sold-out.jpg')); return [x.map((y) => [y.free, y.out, y.qty, y.sum]), [[0, true, 0, '0.00']]]; });
      const n = (await c.s.db.events()).length;
      await refused(c, 'สั่งของที่หมดแล้วไม่ได้', () => buy(c, c.s.jar(), one(1)));
      await c.see('หน้าจอใส่ของที่หมดแล้วลงตะกร้าไม่ได้', async () => { await c.ui.setQuantity(p, SKU, 1); return [[await qtys(c, p), (await c.s.db.events()).length], [[], n]]; });
      await c.see('หน้าจอสั่งของที่หมดระหว่างอยู่ในตะกร้าไม่ได้ และบอกชื่อสินค้า', async () => { await fresh(); await p.reload(); await c.ui.setQuantity(p, SKU, 1); await buy(c, c.s.jar(), one(12)); const before = (await c.s.db.events()).length; await checkout(c, p); const got = [(await c.ui.failure(p))?.items.map((x) => x.name), (await c.s.db.events()).length - before, await qtys(c, p)]; await p.close(); return [got, [[NAME], 0, [1]]]; });
      await balanced(c);
    },
  },

  T06: {
    title: 'ราคาเปลี่ยนระหว่างมีตะกร้า',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(1));
      const old = orders(await c.s.db.events())[0];
      let g, k, a;
      const guest = c.s.jar();
      const opened = await c.via(async () => { g = await c.page(1024, 768); await c.ui.setQuantity(g, SKU, 7); }, async () => (await c.s.state(guest)).n);
      const confirm = () => c.via(() => checkout(c, g), () => buy(c, guest, one(7), opened));
      await c.via(async () => { k = await c.page(1440, 900, 'stock1'); await c.ui.submit(k, 'product', { sku: SKU, name: NAME, unit: 'กล่อง', price: '13.00', min: '5', open: true }); }, () => c.s.api(c.stock, 'product', [SKU, NAME, 'กล่อง', '13.00', '5', OPEN.yes]));
      const pe = (await c.s.db.events()).filter((e) => e.o === OP.product);
      c.eq('ราคาใหม่ถูกบันทึก', args(pe.at(-1)), [SKU, NAME, 'กล่อง', '13.00', '5', OPEN.yes]);
      const n = (await c.s.db.events()).length;
      await c.see('ก่อนยืนยัน หน้าลูกค้ายังเป็นราคาเดิม', async () => [[(await shop(c, g))[0].price, await c.ui.total(g)], ['12.50', '87.50']]);
      await refused(c, 'ยืนยันด้วยหน้าและยอดเก่าไม่ผ่าน', () => buy(c, guest, one(7), typeof opened === 'string' ? opened : '1'));
      await confirm();
      await c.see('แจ้งว่ายืนยันไม่ผ่าน ระบุสินค้าที่ราคาเปลี่ยน และบรรทัดของสินค้านั้นแสดงราคาใหม่ 13.00', async () => [[await needs(c, g), (await shop(c, g))[0].price], [[need(11, '13.00')], '13.00']]);
      c.eq('ยังไม่ตัดของ', (await c.s.db.events()).length, n);
      const now = await c.s.state(guest);
      c.eq('ข้อมูลใหม่มีราคา 13.00 และยอดพร้อมขาย 11', [now.goods[0].price, now.goods[0].free], ['13.00', 11]);
      await c.see('แสดงราคาและยอดใหม่ 91.00 ตะกร้ายังอยู่', async () => { const got = [await c.ui.total(g), await qtys(c, g)]; await g.shot(c.file('price-changed.jpg')); return [got, ['91.00', [7]]]; });
      await c.via(() => checkout(c, g), () => buy(c, guest, one(7, 1300), now.n));
      const o = orders(await c.s.db.events());
      c.eq('ยืนยันใหม่ได้บิล 91.00', o.slice(1).map((x) => [total(x), statedTotal(x)]), [[9100, 9100]]);
      c.eq('บิลเก่ายังเป็น 12.50', [total(o[0]), statedTotal(o[0]), lines(o[0])[0].price], [1250, 1250, lines(old)[0].price]);
      await c.see('หน้าจอบิลเก่ายัง 12.50', async () => { a = await c.page(1440, 900, 'admin'); await c.ui.openPage(a, 'bills'); return [(await c.ui.bills(a)).find((b) => b.id === old._id)?.total, '12.50']; });
      const audit = row(await c.s.state(c.admin), pe.at(-1)._id);
      c.eq('audit มีผู้เปลี่ยนราคา', [pe.at(-1).w, audit?.w, audit?.a[3]], ['stock1', 'stock1', '13.00']);
      await c.see('หน้าจอ audit มีผู้เปลี่ยนราคา', async () => { await c.ui.openPage(a, 'history'); const h = (await c.ui.history(a)).find((x) => x.id === pe.at(-1)._id); await Promise.all([g.close(), k.close(), a.close()]); return [[h?.by, h?.text.includes('13.00')], ['stock1', true]]; });
      await c.reset([...standard(c.D), ...second(c.D)]);
      const j = c.s.jar(), other = c.s.jar(), both = [line(SKU, 1), line('MED-02', 1, 2000)], page = async (x) => (await c.s.state(x)).n, price = (sku, name, p) => c.s.api(c.stock, 'product', [sku, name, 'กล่อง', p, '5', OPEN.yes]);
      let w;
      await c.see('หน้าจอใส่สองรายการก่อนราคาเปลี่ยน', async () => { w = await c.page(390, 844); await c.ui.setQuantity(w, SKU, 1); await c.ui.setQuantity(w, 'MED-02', 1); return [await c.ui.total(w), '32.50']; });
      const kj = await page(j), ko = await page(other);
      c.ok('แก้สินค้าอื่นที่ไม่อยู่ในตะกร้า', (await price('MED-02', 'ชื่อใหม่', '12.50')).ok);
      c.ok('ลูกค้าที่ไม่ได้ซื้อสินค้านั้นยืนยันจากหน้าเดิมได้', (await buy(c, other, one(1), ko)).ok);
      c.ok('สลับราคาอีกตัว', (await price(SKU, NAME, '20.00')).ok);
      await refused(c, 'สลับราคาสองสินค้าจนยอดรวมยัง 32.50 เท่าเดิม: ต้องให้ยืนยันใหม่', () => buy(c, j, both, kj));
      c.eq('ข้อมูลใหม่มีราคาของทั้งสองรายการ', (await c.s.state(j)).goods.map((x) => [x.sku, x.name, x.price]).sort(), [[SKU, NAME, '20.00'], ['MED-02', 'ชื่อใหม่', '12.50']]);
      await c.see('หน้าจอบอกทั้งสองรายการพร้อมราคาใหม่ และตะกร้ายังอยู่ครบ', async () => { await checkout(c, w); const got = [(await c.ui.failure(w))?.items.map((x) => [x.sku, x.price]).sort(), (await c.ui.cart(w)).length]; await w.close(); return [got, [[[SKU, '20.00'], ['MED-02', '12.50']], 2]]; });
      const fresh = await buy(c, j, [line(SKU, 1, 2000), line('MED-02', 1, 1250)], await page(j));
      c.ok('ยืนยันจากหน้าใหม่สำเร็จ', fresh.ok, `HTTP ${fresh.status}`);
      const current = async () => (await c.s.state(c.stock)).goods.find((x) => x.sku === SKU), mine = { sku: SKU, name: NAME, unit: 'กล่อง', price: '19.00', min: '9', open: true };
      let t;
      await c.see('เปิดหน้าสินค้าของ Stock ค้างไว้', async () => { t = await c.page(1440, 900, 'stock1'); await c.ui.openPage(t, 'stock'); return [(await c.ui.stockOf(t, SKU)) !== null, true]; });
      const stale = await page(c.stock);
      c.ok('Admin เปลี่ยนราคาระหว่างที่ Stock เปิดหน้าค้าง', (await c.s.api(c.admin, 'product', [SKU, NAME, 'กล่อง', '21.00', '5', OPEN.yes])).ok);
      await refused(c, 'Stock แก้สินค้าจากหน้าเก่าถูกปฏิเสธ', () => c.s.api(c.stock, 'product', [SKU, NAME, 'กล่อง', '19.00', '9', OPEN.yes], { key: stale }));
      await c.see('หน้าจอ: บันทึกจากหน้าที่เปิดค้างถูกปฏิเสธพร้อมข้อความ ราคาใหม่ยังอยู่', async () => { await c.ui.submit(t, 'product', mine); return [[(await c.ui.failure(t)) !== null, (await current()).price], [true, '21.00']]; });
      await c.see('หน้าจอ: โหลดใหม่แล้วแก้ได้', async () => { await t.reload(); await c.ui.submit(t, 'product', mine); const x = await current(); await t.close(); return [[x.price, x.min], ['19.00', '9']]; });
    },
  },

  T07: {
    title: 'ข้อมูลผิดรูปแบบ',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D, { sku: 'MED-09', name: 'ปิดขาย', price: 1000, open: false, qty: 5 })]);
      const g = c.s.jar(), raw = (jar, form, opt) => c.s.api(jar, null, [], { form, ...opt }), place = ([name, phone, t, ...more], items = [[SKU, '1']], extra = []) => body([CODE.place, name, phone, t, items.map((x) => x.join(' ')).join(' '), ...more, ...extra]);
      for (const q of ['0', '-1', '1.5', '99999999999', '', 'null', '๗', '+7', ' 7', '7 ', '1e1', '0x7']) for (const t of uniq([claim(one(q)), '12.50', '25.00', '87.50'])) await refused(c, `จำนวน "${q}" พร้อมยอดรวมที่อ้าง ${t}`, () => raw(c.s.jar(), place(['ก', '08', t], [[SKU, q]])));
      if (orders(await c.s.db.events()).length) await c.reset([...standard(c.D), ...second(c.D, { sku: 'MED-09', name: 'ปิดขาย', price: 1000, open: false, qty: 5 })]);
      await refused(c, 'SKU ปิดขาย', () => buy(c, c.s.jar(), [line('MED-09', 1, 1000)]));
      const staff = await c.s.state(c.stock);
      c.eq('สินค้าปิดขาย: ยอดจริง 5 พร้อมขาย 0 และลูกค้าไม่ได้รับ', [real(staff, 'MED-09'), available(staff, 'MED-09'), (await c.s.state(g)).raw.includes('MED-09')], [5, 0, false]);
      await refused(c, 'SKU ไม่มีจริง', () => buy(c, c.s.jar(), [line('NOPE', 1, 1)]));
      await refused(c, 'ตะกร้าว่าง', () => buy(c, c.s.jar(), []));
      await refused(c, 'แก้ราคาเป็น 0.01', () => buy(c, c.s.jar(), one(1, 1)));
      for (const t of ['0.01', '0.00', '-12.50', '12.5', '=12.50', '12.51', '012.50', ' 12.50', '12.50 ', '']) await refused(c, `แก้ยอดรวมในคำขอเป็น "${t}"`, () => raw(c.s.jar(), place(['ก', '08', t])));
      await refused(c, 'ส่งช่องเกินมาหนึ่งช่อง', () => raw(c.s.jar(), place(['ก', '08', '12.50', '0.01'])));
      await refused(c, 'ไม่มีชื่อ', () => raw(c.s.jar(), place(['', '0812345678', '12.50'])));
      await refused(c, 'ชื่อมีแต่ช่องว่าง', () => raw(c.s.jar(), place([' ', '0812345678', '12.50'])));
      await refused(c, 'ไม่มีเบอร์', () => raw(c.s.jar(), place(['ก', '', '12.50'])));
      for (const b of ['', '{', '\n\n\n\n', 'k', 'o', '=', '&&', 'MED-01', '%', '%zz=1']) await harmless(c, `body ${JSON.stringify(b)} ไม่มีผลกับข้อมูล`, () => raw(c.s.jar(), b));
      const PR = ['MED-03', 'ก', 'ข', '1.00', '1', OPEN.yes], RC = ['MED-01/N', plus(c.D, 30), '1', '1.00'];
      const put = (a, i, x) => (x === undefined ? a.slice(0, i) : a.map((y, j) => (j === i ? x : y)));
      for (const [i, x] of [[3, '0.00'], [3, '00.00'], [3, '-5.00'], [3, '1.505'], [3, '1'], [3, '๑.๐๐'], [4, '0.5'], [4, '-1'], [4, 'x'], [4, '๕'], [0, 'มี ช่องว่าง'], [0, '<b>'], [0, "a'b"], [1, ''], [2, ''], [5, 't>ฟรี']]) await refused(c, `สินค้าช่อง ${i}=${JSON.stringify(x)}`, () => c.s.api(c.stock, 'product', put(PR, i, x)));
      await refused(c, 'สินค้าไม่ส่งจุดเตือน', () => raw(c.stock, body([OPEN.yes, ...PR.slice(0, 4)])));
      for (const [i, x] of [[2, '0'], [2, '-1'], [2, '2.5'], [2, 'x'], [2, '99999999999'], [3, '0.00'], [3, '-1.00'], [3, 'x'], [1, c.D], [1, plus(c.D, -1)], [1, '2027-02-30'], [1, 'zzzz'], [0, 'NOPE/A'], [0, 'MED-01'], [0, 'MED-01/'], [0, 'MED-01/A B'], [3, undefined]]) await refused(c, `รับเข้าช่อง ${i}=${JSON.stringify(x)}`, () => c.s.api(c.stock, 'receive', put(RC, i, x)));
      for (const [label, o, x] of [['รับเข้าไม่มีล็อตแต่กรอกช่องเหตุ', CODE.receive, ['MED-01', 'เหตุผล', plus(c.D, 90), '1.00', '1']], ['รับเข้าไม่มีล็อตแต่ใส่ล็อตผิดช่อง', CODE.receive, ['MED-01', 'MED-01/A', plus(c.D, 90), '1.00', '1']], ['รับเข้าสลับช่องวันกับเหตุ', CODE.receive, ['MED-01/N', plus(c.D, 90), '', '1.00', '1']], ['รับเข้าไม่มีวันหมดอายุ', CODE.receive, ['MED-01/N', '', '1.00', '1']], ['สินค้า SKU มี /', OPEN.yes, ['MED-09/A', 'ก', 'ข', '1.00', '5']], ['เปิดขายด้วยข้อมูลรับเข้า', OPEN.yes, ['MED-01/N', plus(c.D, 90), '6.25', '40']], ['ปิดขายด้วยข้อมูลรับเข้า', OPEN.no, ['MED-01/N', plus(c.D, 90), '6.25', '40']], ['รับเข้าด้วยข้อมูลสินค้า', CODE.receive, ['MED-01', NAME, 'กล่อง', '12.50', '5']], ['รับเข้าไม่มีล็อต วันที่ต่อกันได้พอดี', CODE.receive, ['MED-01', '-01', '2099-04', '5.00', '10']]]) await refused(c, label, () => raw(c.stock, body([o, ...x])));
      c.eq('ยอดสุดท้ายไม่เปลี่ยนจากคำขอผิด และยังไม่มีบิล', [available(await c.s.state(c.stock)), orders(await c.s.db.events()).length], [12, 0]);
      const more = await raw(g, place(['ก', '08', '12.50'], [[SKU, '1']], [SKU, 'ของแถม', 'กล่อง', '0.01', '1']));
      const extra = orders(await c.s.db.events());
      c.ok('บรรทัดราคาและชื่อที่เติมมาเอง: ถูกปฏิเสธ หรือบิลใช้ชื่อและราคาของ server', more.ok ? JSON.stringify(lines(extra[0])) === JSON.stringify([{ sku: SKU, name: NAME, unit: 'กล่อง', price: 1250, qty: 1 }]) : more.status === 404 && !extra.length, `HTTP ${more.status} ${JSON.stringify(extra.map(lines))}`);
      if (!more.ok) await raw(g, place(['ก', '08', '12.50']));
      const o = orders(await c.s.db.events())[0];
      c.eq('บิลใช้ชื่อและราคาของ server', [lines(o), statedTotal(o)], [[{ sku: SKU, name: NAME, unit: 'กล่อง', price: 1250, qty: 1 }], 1250]);
      const r7 = await raw(c.s.jar(), place(['ก', '08', '87.50'], [[SKU, '007']])), o7 = r7.ok ? orders(await c.s.db.events()).at(-1) : undefined;
      c.ok('จำนวน "007" ถูกปฏิเสธ หรือนับเป็น 7 พอดีทั้งยอดเงินและการตัด', r7.ok ? total(o7) === 8750 && cuts(o7).reduce((a, x) => a + x[2], 0) === 7 : r7.status === 404 && orders(await c.s.db.events()).length === 1, `HTTP ${r7.status} ${o7 ? JSON.stringify([total(o7), cuts(o7)]) : 'ไม่มีบิล'}`);
      const have = orders(await c.s.db.events()).length, r2 = await raw(c.s.jar(), place(['ก', '08', '12.50'], [[SKU, '1'], [SKU, '2']])), o2 = orders(await c.s.db.events())[have];
      c.ok('SKU ซ้ำสองช่องที่อ้างยอดของช่องแรก: ถูกปฏิเสธ หรือบิลกับการตัดตรงกับยอดที่อ้าง', r2.ok ? total(o2) === 1250 && cuts(o2).reduce((a, x) => a + x[2], 0) === 1 : o2 === undefined, `HTTP ${r2.status} ${o2 ? JSON.stringify([total(o2), cuts(o2)]) : 'ไม่มีบิล'}`);
      await refused(c, 'ไม่มี key', () => raw(c.s.jar(), place(['ก', '08', '12.50']), { key: null }));
      for (const [label, a] of [['ชื่อ 101 ตัว', ['ก'.repeat(101), '08', '12.50']], ['เบอร์ 101 ตัว', ['ก', '0'.repeat(101), '12.50']]]) await refused(c, label, () => raw(c.s.jar(), place(a)));
      for (const q of ['-1', '1.5', '1234567', 'x', '๗']) {
        await refused(c, `สั่งซื้อจำนวน ${JSON.stringify(q)}`, () => raw(c.s.jar(), place(['ก', '08', '12.50'], [[SKU, q]])));
        await c.see(`หน้าจอใส่จำนวน ${JSON.stringify(q)}: ช่องจำนวนไม่รับค่านั้น (เกินของที่มีถูกจำกัดพร้อมแจ้ง)`, async () => { const p = await c.page(390, 844), empty = await c.ui.cart(p); await c.ui.setQuantity(p, SKU, q); const got = [empty, await qtys(c, p), (await c.ui.failure(p))?.atLimit.length ?? 0], free = available(await c.s.state(c.stock)); await p.close(); return [got, q === '1234567' ? [[], [free], 1] : [[], q === 'x' || q === '๗' ? [] : [1], 0]]; });
      }
      for (const [label, op, x] of [['ราคาขาย 999999.99', 'product', put(PR, 3, '999999.99')], ['ราคาขาย 21474836.48', 'product', put(PR, 3, '21474836.48')], ['ราคาขาย 99999999999.00', 'product', put(PR, 3, '99999999999.00')], ['จุดเตือน 99999999999', 'product', put(PR, 4, '99999999999')], ['ต้นทุน 999999.99 จำนวน 9999999', 'receive', ['MED-01/N', RC[1], '9999999', '999999.99']], ['ต้นทุน 21474836.48', 'receive', put(RC, 3, '21474836.48')], ['รับเข้า 99999999999', 'receive', put(RC, 2, '99999999999')], ['ปรับ 99999999999', 'adjust', [String(R(3)), '99999999999', 'ก']], ['ปรับ 16777210', 'adjust', [String(R(3)), '16777210', 'ก']], ['ปรับ 0', 'adjust', [String(R(3)), '0', 'ก']], ['ส่งมอบเลข 99999999999', 'deliver', ['99999999999']], ['ยกเลิกเลข 99999999999', 'cancel', ['99999999999', 'ก']]]) {
        const jar = ['deliver', 'cancel'].includes(op) ? c.sales : c.stock, r = await c.s.api(jar, op, x);
        const buys = await buy(c, c.s.jar(), one(4000)), views = await Promise.all([c.s.jar(), c.stock, c.sales, c.admin].map((j) => c.s.look(j, '')));
        const home = await fetch(c.s.url);
        c.ok(`ค่าสุดขั้ว ${label}: ทุกบทบาทยังอ่านได้และสั่งซื้อไม่ทำให้ server ล้ม`, r.status < 500 && buys.status < 500 && views.every((v) => v.status === 200) && home.status === 200, `HTTP ${r.status} สั่งซื้อ ${buys.status} หน้า ${home.status} ข้อมูล ${views.map((v) => v.status)}`);
      }
      const big = 900000, date = plus(c.D, 90), long = [
        ['ล็อตเป็นเครื่องหมาย / ล้วน', [CODE.receive, '/'.repeat(big), date, 'x', '1']], ['เบอร์เป็นตัวเลขล้วน', [CODE.place, 'ก', '1'.repeat(big), '0.00', 'x']],
        ['ต้นทุนเป็นเลข 0 ล้วน', [CODE.receive, 'MED-01/A', date, '0'.repeat(big), '1']], ['SKU ยาว', [OPEN.yes, 'A'.repeat(big), 'ก', 'ข', '1.00', 'x']], ['รหัสคำสั่งยาว', ['P'.repeat(big), 'ก', '08']], ['รายการสินค้ายาว', [CODE.place, 'ก', '08', '12.50', 'MED-01 1 '.repeat(big / 9) + 'x']], ['ขึ้นบรรทัดใหม่ล้วน', [CODE.cancel + '\n'.repeat(big / 3), '1']],
      ];
      for (const [who, jar] of [['Guest', c.s.jar()], ['Stock', c.stock], ['Sales', c.sales]]) {
        await c.s.use(jar);
        const calls = [...long.map(([label, a]) => [label, () => raw(jar, body(a), { signal: AbortSignal.timeout(20000) })]), ['คำค้นยาว', () => c.s.look(jar, 'x'.repeat(big), { signal: AbortSignal.timeout(20000) })]];
        for (const [label, call] of calls) {
          const n = (await c.s.db.events()).length, at = Date.now(), r = await call().catch((e) => ({ status: 'ค้าง ' + e.name })), ms = Date.now() - at;
          c.ok(`${who} ส่งคำขอเกือบ 1 MB (${label}) ตอบใน 3 วินาทีและไม่บันทึกข้อมูล`, r.status < 500 && ms < 3000 && (await c.s.db.events()).length === n, `HTTP ${r.status} ${ms} ms`);
          if (ms >= 20000) throw new Error('เว็บค้างจากคำขอเดียว');
        }
      }
      const huge = (await c.s.db.events()).length, over = await raw(c.s.jar(), body([CODE.place, 'x'.repeat(1100000)])).catch((e) => ({ status: 'หลุด ' + e.name }));
      c.eq('เนื้อเกิน 1 MB ถูกปฏิเสธด้วย 413 และไม่บันทึกข้อมูล', [over.status, (await c.s.db.events()).length], [413, huge]);
      c.ok('ระบบยังอ่านข้อมูลได้ทุกบทบาทหลังคำขอผิด', (await Promise.all([g, c.stock, c.sales, c.admin].map((j) => c.s.state(j)))).every((x) => x.rows.length));
      await balanced(c);
    },
  },

  T08: {
    title: 'กดซ้ำพร้อมกัน 5 ครั้ง',
    async run(c) {
      const rounds = [];
      for (const i of range(10)) {
        await c.reset(standard(c.D));
        const sku = SKU, mine = orders;
        const g = c.s.jar(), seven = [line(sku, 7)];
        await c.s.state(g);
        const rs = await Promise.all(range(5).map(() => buy(c, { ...g }, seven, 'same')));
        const again = [await buy(c, g, seven, 'same'), await buy(c, g, seven, 'same')];
        const ev = await c.s.db.events(), all = [...rs, ...again];
        const changed = await buy(c, g, [line(sku, 6)], 'same'), end = await c.s.db.events();
        const st = await c.s.state(c.stock);
        rounds.push({ status: uniq(all.map((r) => r.status)), id: uniq(all.map((r) => r.text)).length, orders: mine(end).length, cut: 12 - available(st, sku), tally: tally(st, end), changed: (c.refusal('เปลี่ยนจำนวนด้วย key เดิม', changed), changed.status === 404) && end.length === ev.length });
        if (i === 9) {
          c.eq('คำตอบคือเลข order จริง', rs[0].text, String(mine(end)[0]._id));
          const full = ['R', 'ลูกค้าทดสอบ', '0812345678', '87.50', sku + ' 7'];
          await refused(c, 'key เดิมกับเนื้อที่ถูกตัดท้าย (ไม่มีรายการสินค้า) ต้องถูกปฏิเสธ', () => c.s.api(g, null, [], { form: body(full.slice(0, 4)), key: 'same' }));
          await refused(c, 'key เดิมกับเนื้อที่เป็นเพียงบางบรรทัดของบิล ต้องถูกปฏิเสธ', () => c.s.api(g, null, [], { form: body([sku, NAME, 'กล่อง']), key: 'same' }));
          const other = c.s.jar(), r = await buy(c, other, [line(sku, 1)], 'same');
          c.ok('ผู้ซื้อคนอื่นใช้ key เดียวกันได้บิลของตัวเอง', r.ok && r.text !== rs[0].text, `HTTP ${r.status} เลข ${r.text}`);
        }
      }
      c.eq('10 รอบ: ตอบสำเร็จ (200 พร้อมเลขบิล) เลขเดิม บิลเดียว ตัด 7 ยอดแต่ละครั้งรับตรงกับผลรวมความเคลื่อนไหว และเปลี่ยนจำนวนถูกปฏิเสธ', rounds, range(10).map(() => ({ status: [200], id: 1, orders: 1, cut: 7, tally: true, changed: true })));
      await balanced(c);
      await c.reset(standard(c.D));
      let d, posts;
      await c.see('ดับเบิลคลิกปุ่มสั่งซื้อใน Chrome จริง: ได้บิลเดียว 7 หน่วยและเห็นใบยืนยัน', async () => {
        d = await c.page(390, 844);
        await c.ui.setQuantity(d, SKU, 7);
        posts = d.posts.length;
        await c.ui.placeOrder(d, 'สมหญิง ใจดี', '0898765432', { times: 2 });
        await d.settle();
        const dbl = orders(await c.s.db.events());
        return [[dbl.length, lines(dbl[0])[0].qty, (await c.ui.receiptShown(d)).id, await c.ui.failure(d)], [1, 7, dbl[0]._id, null]];
      });
      await c.see('ดับเบิลคลิกส่งคำสั่งจริง', async () => { const got = d.posts.length > posts; await d.close(); return [got, true]; });
      await c.reset(standard(c.D));
      const g = c.s.jar(), first = await buy(c, g, one(12), 'gone'), replay = async (label) => {
        const n = (await c.s.db.events()).length, r = await buy(c, g, one(12), 'gone');
        c.eq(`ส่งคำขอเดิมซ้ำ${label}: ได้เลขบิลเดิม ไม่เขียนเพิ่ม`, [r.ok, r.text, (await c.s.db.events()).length], [true, first.text, n]);
        await refused(c, `เปลี่ยนจำนวนด้วย key เดิม${label}`, () => buy(c, g, one(11), 'gone'));
      };
      c.eq('ซื้อครบ 12 จนพร้อมขายเหลือ 0', [first.ok, available(await c.s.state(c.stock))], [true, 0]);
      await replay('หลังของหมด');
      await c.s.api(c.stock, 'product', [SKU, NAME, 'กล่อง', '12.50', '5', OPEN.no]);
      await replay('หลังปิดขาย');
      await c.s.api(c.stock, 'product', [SKU, NAME, 'กล่อง', '13.00', '5', OPEN.yes]);
      await replay('หลังเปลี่ยนราคา');
      await c.s.api(c.sales, 'cancel', [first.text, 'ทดสอบส่งซ้ำหลังยกเลิก']);
      await replay('หลังยกเลิกและมีของกลับมา');
      await c.s.use(c.stock);
      const RC = ['MED-01/N', plus(c.D, 60), '4', '1.00'], twice = await Promise.all(range(5).map(() => c.s.api({ ...c.stock }, 'receive', RC, { key: 'rc' })));
      c.eq('กดรับเข้าซ้ำพร้อมกัน 5 ครั้งด้วย key เดียว: เกิดครั้งรับเดียว', [uniq(twice.map((r) => r.text)).length, twice.every((r) => r.ok), (await c.s.db.events()).filter((e) => e.a[0] === 'MED-01/N').length], [1, true, 1]);
      await balanced(c);
      await c.reset(standard(c.D));
      const long = await c.s.api(c.s.jar(), 'place', ['ก'.repeat(100), '0'.repeat(100), ...one(1)]);
      c.ok('ชื่อและเบอร์ยาว 100 ตัวพอดียังสั่งได้', long.ok, `HTTP ${long.status}`);
      await c.s.use(c.sales);
      for (const [i, sep] of ['', '+', '%20', ' '].entries()) {
        const id = (await buy(c, c.s.jar(), one(1))).text, key = String(700 + i);
        const evil = await c.s.api(c.s.jar(), 'place', [`zz sales1/${key}${sep}l${sep}${id}`, '08', ...one(1)]);
        const r = await c.s.api(c.sales, 'deliver', [id], { key });
        c.eq(`Guest แปะ key กับคำสั่งส่งมอบของ Sales ไว้ในคำสั่งซื้อ (คั่นด้วย ${JSON.stringify(sep)}, HTTP ${evil.status}): Sales กดส่งมอบแล้วบิลปิดจริง`, [r.ok, r.text !== evil.text, status(await c.s.state(c.sales), id)], [true, true, 'COMPLETED']);
      }
      await c.reset(standard(c.D));
      const fresh = c.s.jar(), sent = await buy(c, fresh, one(2), 'stay'), seen = async (jar) => (await c.s.state(jar)).e.map((e) => e._id);
      c.eq('คำขอแรกที่ยังไม่มี cookie แล้วเปิดดูใบของตัวเองได้', [sent.ok, await seen(fresh)], [true, [+sent.text]]);
      const cookie = fresh.cookie;
      await c.s.reload();
      const resent = await buy(c, fresh, one(2), 'stay');
      c.eq('หลังแอป restart คำสั่งเดิม key เดิม cookie เดิมได้เลขเดิม บิลเดียว และยังเห็นใบ', [resent.text, fresh.cookie === cookie, orders(await c.s.db.events()).length, await seen(fresh)], [sent.text, true, 1, [+sent.text]]);
      const anon = [await buy(c, c.s.jar(), one(1), 'anon'), await buy(c, c.s.jar(), one(1), 'anon')];
      c.eq('คนไม่รับ cookie สองคนได้คนละบิลและไม่เห็นใบของกันและกัน', [anon.map((x) => x.ok), anon[0].text !== anon[1].text, await seen(c.s.jar()), await seen(c.s.jar())], [[true, true], true, [], []]);
    },
  },

  T09: {
    title: 'ลูกค้า 20 คนแย่งของ 12',
    async run(c) {
      const rounds = [], jars = range(20).map(() => c.s.jar());
      await Promise.all(jars.map((j) => c.s.state(j)));
      c.eq('20 session ไม่ซ้ำกัน', uniq(jars.map((j) => j.cookie)).length, 20);
      for (const n of range(10)) {
        await c.reset(standard(c.D));
        await Promise.all(jars.map((j) => c.s.state(j)));
        const sku = SKU;
        const rs = await Promise.all(jars.map((j, i) => buy(c, j, [line(sku, 1)], `k${n}-${i}`)));
        const ev = await c.s.db.events(), l = ledger(ev), bad = rs.filter((r) => !r.ok), st = await c.s.state(c.stock), mine = orders(ev);
        rounds.push([rs.length - bad.length, bad.length, bad.every((r) => (c.refusal('ของไม่พอ', r), r.status === 404)), mine.length, available(st, sku), sum(l), tally(st, ev), uniq(ev.map((e) => e.id)).length === ev.length, uniq(mine.map((e) => e.w)).length]);
      }
      c.eq('10 รอบ: สำเร็จ 12, ไม่พอ 8, บิล 12 จากผู้ซื้อ 12 คน, พร้อมขาย 0, ยอดจริง 14, ยอดแต่ละครั้งรับตรงกับผลรวมความเคลื่อนไหวและไม่ติดลบ', rounds, range(10).map(() => [12, 8, true, 12, 0, 14, true, true, 12]));
      await balanced(c);
      let p;
      await c.see('หน้าจอของผู้ที่สั่งไม่ทันบอกว่าสินค้าใดไม่พอ', async () => { await c.reset(standard(c.D)); p = await c.page(390, 844); await c.ui.setQuantity(p, SKU, 1); await buy(c, c.s.jar(), one(12)); await checkout(c, p); const got = await needs(c, p); await p.close(); return [got, [need(0)]]; });
    },
  },

  T10: {
    title: 'ล้มกลางการเขียน',
    async run(c) {
      await c.reset(standard(c.D));
      const g = c.s.jar(), before = await c.s.db.events();
      await c.s.state(g);
      const point = (mode) => c.s.db.cmd({ configureFailPoint: 'hangAfterCollectionInserts', mode, data: { collectionNS: 'a.a' } }, 'admin');
      const hung = async () => { for (const _ of range(50)) { if ((await c.s.logs('d')).split('\n').some((l) => l.includes('"id":20289') && !c.seen.has(l) && c.seen.add(l))) return true; await sleep(100); } return false; };
      await point('alwaysOn');
      const call = buy(c, g, one(7), 'crash').catch((e) => ({ status: 0, ok: false, text: String(e) }));
      c.ok('log ของ MongoDB ยืนยันว่า insert เริ่มแล้วแต่ยังไม่ commit', await hung(), 'hangAfterCollectionInserts (id 20289)');
      await c.s.killDb();
      const r = await call;
      c.ok('คำขอที่ล้มไม่ตอบว่าสำเร็จและไม่มีรายละเอียดภายใน', !r.ok && r.status >= 400 && !/exception|mongo|java\.|\tat /i.test(r.text), `HTTP ${r.status} ${r.text.slice(0, 90)}`);
      const left = await c.s.db.events();
      c.ok('อ่าน DB ใหม่: ไม่มีข้อมูลขายค้าง ทุกเหตุการณ์เหมือนเดิมทุกตัวอักษร', JSON.stringify(left) === JSON.stringify(before), `ก่อน ${before.length} เหตุการณ์ หลัง ${left.length} เหตุการณ์ บิล ${orders(left).length}`);
      c.eq('พร้อมขายยัง 12', available(await c.s.state(c.stock)), 12);
      const again = [await buy(c, g, one(7), 'crash'), await buy(c, g, one(7), 'crash')];
      c.eq('ลองคำขอเดิมอีกสองครั้งได้บิลเดียว', [again.map((x) => x.status), uniq(again.map((x) => x.text)).length, orders(await c.s.db.events()).length], [[200, 200], 1, 1]);
      await c.reset(standard(c.D));
      await c.s.state(g);
      try {
        await point('alwaysOn');
        const cut = new AbortController(), lost = buy(c, g, one(7), 'lost', { signal: cut.signal }).catch(() => 'หลุด');
        await hung();
        cut.abort();
        c.eq('ลูกค้าหลุดก่อนได้คำตอบ', await lost, 'หลุด');
      } finally { await point('off'); }
      const after = await buy(c, g, one(7), 'lost');
      c.eq('คำตอบหายแต่บันทึกแล้ว: ส่งซ้ำได้บิลเดิมใบเดียว', [after.status, orders(await c.s.db.events()).length], [200, 1]);
      await balanced(c);
      await c.reset([product(P, plus(c.D, -60) + 'T08:00:00', SKU, NAME), receipt(R(1), plus(c.D, -50) + 'T09:00:00', 'MED-01/A', plus(c.D, 180), 100000, 500)]);
      const acked = [], attempt = () => buy(c, c.s.jar(), one(1), null, { signal: AbortSignal.timeout(20000) }).catch(() => ({ ok: false }));
      let stop = false, failed = 0;
      const selling = range(4).map(async () => { while (!stop) { const x = await attempt(); if (x.ok) acked.push(+x.text); else { failed++; await sleep(50); } } });
      for (const _ of range(500)) { if (acked.length >= 30) break; await sleep(20); }
      const early = acked.length;
      await c.s.killDb();
      await sleep(1000);
      stop = true;
      await Promise.all(selling);
      let back = { ok: false };
      for (let i = 0; i < 100 && !back.ok; i++) { back = await attempt(); if (!back.ok) await sleep(200); }
      if (back.ok) acked.push(+back.text);
      const written = await c.s.db.events(), have = new Set(orders(written).map((e) => e._id));
      c.ok('ฆ่า MongoDB ระหว่างขายต่อเนื่อง: มีบิลตอบแล้วก่อนฆ่า และขายต่อได้หลังกลับมา', early >= 30 && back.ok, `ตอบเลขแล้ว ${acked.length} บิล ล้ม ${failed} คำขอ`);
      c.eq('ทุกบิลที่ตอบเลขแล้วอยู่ครบใน DB', acked.filter((x) => !have.has(x)), []);
      c.eq('จำนวนเหตุการณ์ที่แอปนับเท่ากับใน DB', +(await c.s.state(c.admin)).n, written.length);
      await balanced(c);
    },
  },

  T11: {
    title: 'ยกเลิกแล้วคืนครั้งรับเดิม',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(7));
      const o = orders(await c.s.db.events())[0], id = String(o._id);
      const found = await c.s.search(c.sales, id), hit = bills(found);
      c.eq('Sales ค้นด้วยเลข order ได้รายละเอียดและล็อต', hit.map((e) => [e._id, status(found, id), e.a[0], e.a[2], moves(e).map((m) => m.l)]), [[o._id, 'PLACED', 'ลูกค้าทดสอบ', '87.50', ['MED-01/A', 'MED-01/B']]]);
      let p;
      await c.see('Sales ค้นด้วยเลข order เห็นรายละเอียดและล็อต', async () => { p = await c.page(390, 844, 'sales1'); await c.ui.openPage(p, 'bills'); await c.ui.searchRecords(p, '#' + id); return [(await c.ui.bills(p)).map((b) => [b.id, b.status, b.total, b.customer, b.cuts.map((x) => x.lot)]), [[o._id, 'PLACED', '87.50', 'ลูกค้าทดสอบ', ['MED-01/A', 'MED-01/B']]]]; });
      await c.via(() => c.ui.submit(p, 'cancel', { id, reason: 'ลูกค้าเปลี่ยนใจ' }), () => c.s.api(c.sales, 'cancel', [id, 'ลูกค้าเปลี่ยนใจ']));
      const ev = await c.s.db.events(), x = ev.at(-1);
      c.eq('เหตุการณ์ยกเลิกมีผู้ทำและเหตุผล', [opOf(x), x.w, args(x)], ['cancel', 'sales1', [id, 'ลูกค้าเปลี่ยนใจ']]);
      const L = ledger(ev);
      c.eq('R03=5 R04=4 R05=3', [L[3], L[4], L[5]], [5, 4, 3]);
      c.eq('พร้อมขาย 12', available(await c.s.state(c.stock)), 12);
      const replay = await c.s.api(c.sales, 'cancel', [id, 'ลูกค้าเปลี่ยนใจ']);
      c.eq('ยกเลิกซ้ำด้วยเนื้อเดิม: ได้เลขเหตุการณ์เดิม ไม่เขียนเพิ่ม', [replay.status, replay.text, (await c.s.db.events()).length], [200, String(x._id), ev.length]);
      await refused(c, 'ยกเลิกซ้ำครั้งที่สอง', () => c.s.api(c.sales, 'cancel', [id, 'ซ้ำ']));
      await refused(c, 'ยกเลิกแล้วส่งมอบไม่ได้', () => c.s.api(c.sales, 'deliver', [id]));
      c.eq('ไม่มีการคืนซ้ำ', ledger(await c.s.db.events()), L);
      c.eq('ข้อมูลการตัดเดิมยังอยู่', cuts((await c.s.db.events()).find((e) => e._id === o._id)), cuts(o));
      const then = row(await c.s.state(c.sales), id);
      c.eq('ข้อมูลบิลบอกสถานะยกเลิก ผู้ทำ และเหตุผล', [then.x.split(' ')[0], then.x.split(' ')[3], then.x.split(' ').slice(4).join(' ').trim()], ['e', 'sales1', 'ลูกค้าเปลี่ยนใจ']);
      await c.see('หน้าจอแสดง CANCELLED เหตุผล และผู้ทำ', async () => { await p.reload(); await c.ui.openPage(p, 'bills'); await c.ui.searchRecords(p, ''); const b = (await c.ui.bills(p)).find((y) => y.id === o._id); await p.shot(c.file('cancelled-mobile.jpg')); return [[b?.status, b?.total, b?.by, b?.reason], ['CANCELLED', '87.50', 'sales1', 'ลูกค้าเปลี่ยนใจ']]; });
      await buy(c, c.s.jar(), one(1));
      const left = String(orders(await c.s.db.events()).at(-1)._id);
      for (const why of ['', ' ']) await refused(c, `ยกเลิกโดยเหตุผลเป็น "${why}"`, () => c.s.api(c.sales, 'cancel', [left, why]));
      await refused(c, 'ยกเลิกโดยไม่ส่งเหตุผล', () => c.s.api(c.sales, 'cancel', [left]));
      await c.via(() => c.ui.submit(p, 'cancel', { id: '#' + left, reason: 'พิมพ์เลขพร้อมเครื่องหมาย # ตามที่เห็นบนจอ' }), () => c.s.api(c.sales, 'cancel', [left, 'ยกเลิกใบที่สอง']));
      await buy(c, c.s.jar(), one(1));
      const third = String(orders(await c.s.db.events()).at(-1)._id);
      await c.via(async () => { await p.reload(); await c.ui.submit(p, 'deliver', { id: '#' + third }); }, () => c.s.api(c.sales, 'deliver', [third]));
      const both = await c.s.state(c.sales);
      c.eq('ยกเลิกและส่งมอบใบถัดมาได้', [status(both, left), status(both, third)], ['CANCELLED', 'COMPLETED']);
      for (const spelled of ['#' + third, '0' + third]) await refused(c, `ส่งมอบซ้ำโดยเปลี่ยนวิธีพิมพ์เลขบิลเป็น ${spelled.replace(third, 'N')}`, () => c.s.api(c.sales, 'deliver', [spelled]));
      for (const spelled of ['#' + third, '0' + third, third]) await refused(c, `ยกเลิกบิลที่ส่งมอบแล้วโดยพิมพ์เลขเป็น ${spelled.replace(third, 'N')}`, () => c.s.api(c.sales, 'cancel', [spelled, 'ก']));
      const settled = ledger(await c.s.db.events());
      await refused(c, 'ยกเลิกบิลที่ยกเลิกแล้วซ้ำโดยพิมพ์เลขเป็น 0N', () => c.s.api(c.sales, 'cancel', ['0' + id, 'ซ้ำ']));
      c.eq('พิมพ์เลขบิลแบบอื่นแล้วของไม่ถูกคืนซ้ำ', ledger(await c.s.db.events()), settled);
      await c.see('ปิดหน้า Sales', async () => { await p.close(); return [true, true]; });
      await balanced(c);
    },
  },

  T12: {
    title: 'กักล็อตก่อนส่งมอบ',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(7));
      const id = String(orders(await c.s.db.events())[0]._id);
      let k, s, early;
      await c.see('เปิดหน้าบิลของ Sales ค้างไว้ก่อนกัก', async () => { early = await c.page(1024, 768, 'sales1'); await c.ui.openPage(early, 'bills'); return [(await c.ui.bills(early)).map((b) => b.id), [+id]]; });
      await c.via(async () => { k = await c.page(1440, 900, 'stock1'); await c.ui.submit(k, 'hold', { lot: 'MED-01/A', on: true, reason: 'พบรอยรั่ว' }); }, () => c.s.api(c.stock, 'hold', ['MED-01/A', HOLD.on, 'พบรอยรั่ว']));
      const h = (await c.s.db.events()).at(-1);
      c.eq('บันทึกผู้กักและเหตุผล', [opOf(h), h.w, args(h)], ['hold', 'stock1', ['MED-01/A', HOLD.on, 'พบรอยรั่ว']]);
      const held = await c.s.state(c.stock);
      c.eq('A ถูกกักทั้งสองครั้งรับ', [R(3), R(5)].map((x) => heldReason(row(held, x))), ['พบรอยรั่ว', 'พบรอยรั่ว']);
      c.ok('บิลที่รอรับของบอกว่าส่งมอบไม่ได้เพราะล็อต A', row(held, id).x.startsWith(' ') && row(held, id).x.includes('MED-01/A'), JSON.stringify(row(held, id).x));
      await c.see('หน้าคลังแสดง A ถูกกักทั้งสองครั้งรับ', async () => { await c.ui.openPage(k, 'stock'); return [(await c.ui.receipts(k)).filter((x) => x.held && x.lot === 'MED-01/A').map((x) => x.id).sort((a, b) => a - b), [R(3), R(5)]]; });
      await refused(c, 'ส่งมอบถูกปฏิเสธ', () => c.s.api(c.sales, 'deliver', [id]));
      await c.see('หน้าจอส่งมอบจากหน้าที่เปิดค้างก่อนกักถูกปฏิเสธพร้อมข้อความ', async () => { const sent = await c.ui.submit(early, 'deliver', { id }), told = (await c.ui.failure(early)) !== null; await early.close(); return [[sent, told], [true, true]]; });
      await c.see('หน้าจอส่งมอบถูกปฏิเสธพร้อมข้อความ', async () => { s = await c.page(1024, 768, 'sales1'); const sent = await c.ui.submit(s, 'deliver', { id }); return [[sent, !!(await c.ui.failure(s))?.messages.some((m) => m.includes('MED-01/A'))], [false, true]]; });
      c.eq('ไม่มีเหตุการณ์ส่งมอบ', (await c.s.db.events()).filter((e) => opOf(e) === 'deliver').length, 0);
      await c.via(() => c.ui.submit(s, 'cancel', { id, reason: 'ล็อตถูกกัก' }), () => c.s.api(c.sales, 'cancel', [id, 'ล็อตถูกกัก']));
      c.eq('ยอดจริง 26 พร้อมขาย 4', [sum(ledger(await c.s.db.events())), available(await c.s.state(c.stock))], [26, 4]);
      await c.s.api(c.stock, 'receive', ['MED-01/A', plus(c.D, 180), '2', '9.00']);
      c.eq('รับล็อตที่ถูกกักเพิ่ม ยังขายไม่ได้', available(await c.s.state(c.stock)), 4);
      await refused(c, 'กักล็อตที่ไม่มีจริง', () => c.s.api(c.stock, 'hold', ['MED-01/NOPE', HOLD.on, 'พิมพ์ผิด']));
      await refused(c, 'กักโดยไม่มีเหตุผล', () => c.s.api(c.stock, 'hold', ['MED-01/A', HOLD.on, '']));
      const stale = (await c.s.state(c.stock)).n;
      await c.via(() => k.reload(), async () => {});
      c.ok('มีคนกักซ้ำด้วยเหตุผลใหม่', (await c.s.api(c.admin, 'hold', ['MED-01/A', HOLD.on, 'พบรอยรั่วเพิ่ม'])).ok);
      await refused(c, 'ปลดกักจากหน้าที่เปิดค้างถูกปฏิเสธ', () => c.s.api(c.stock, 'hold', ['MED-01/A', HOLD.off, 'ตรวจแล้วปกติ'], { key: stale }));
      await c.see('หน้าจอ: ปลดกักจากหน้าที่เปิดค้างถูกปฏิเสธพร้อมข้อความ', async () => { await c.ui.submit(k, 'hold', { lot: 'MED-01/A', on: false, reason: 'ตรวจแล้วปกติ' }); return [[(await c.ui.failure(k)) !== null, heldReason(row(await c.s.state(c.stock), R(3))), available(await c.s.state(c.stock))], [true, 'พบรอยรั่วเพิ่ม', 4]]; });
      await c.via(async () => { await k.reload(); await c.ui.submit(k, 'hold', { lot: 'MED-01/A', on: false, reason: 'ตรวจแล้วปกติ' }); await Promise.all([k.close(), s.close()]); }, () => c.s.api(c.stock, 'hold', ['MED-01/A', HOLD.off, 'ตรวจแล้วปกติ']));
      c.eq('ปลดกักแล้วขายได้ทุกครั้งรับของล็อต', available(await c.s.state(c.stock)), 14);
      await balanced(c);
    },
  },

  T13: {
    title: 'ล็อตหมดอายุตามเวลาระบบ',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(7));
      const o = orders(await c.s.db.events())[0], id = String(o._id), B = plus(c.D, 10);
      await c.s.clock(plus(c.D, 9) + 'T23:59:50');
      c.eq('23:59:50 ของ D+9 B ยังขายได้', available(await c.s.state(c.stock)), 5);
      const t = await c.s.clock(B + 'T00:00:00');
      c.ok('นาฬิกาแอปอยู่ที่ D+10 หลังเที่ยงคืน', t.startsWith(B + ' 00:00'), t);
      c.eq('B หมดอายุทันที เหลือขาย 3', available(await c.s.state(c.stock)), 3);
      const late = row(await c.s.state(c.sales), id);
      c.ok('บิลที่รอรับของบอกว่าส่งมอบไม่ได้เพราะล็อต B', late.x.startsWith(' ') && late.x.includes('MED-01/B'), JSON.stringify(late.x));
      await refused(c, 'ส่งมอบไม่ได้', () => c.s.api(c.sales, 'deliver', [id]));
      await c.s.api(c.sales, 'cancel', [id, 'ล็อตหมดอายุ']);
      const L = ledger(await c.s.db.events());
      c.eq('คืนครบ แต่พร้อมขาย 8 เฉพาะ A', [L[3], L[4], L[5], available(await c.s.state(c.stock))], [5, 4, 3, 8]);
      await c.see('หน้าจอใช้เวลา server: B ขึ้นหมดอายุ', async () => { const p = await c.page(1440, 900, 'stock1'); await c.ui.openPage(p, 'stock'); const b = (await c.ui.receipts(p)).find((x) => x.id === R(4)); await p.shot(c.file('expired.jpg')); await p.close(); return [[b?.lot, b?.expired], ['MED-01/B', true]]; });
      await c.s.clock();
      await balanced(c);
    },
  },

  T14: {
    title: 'ส่งมอบชนยกเลิก',
    async run(c) {
      const rounds = [], seen = {};
      for (const i of range(12)) {
        await c.reset(standard(c.D));
        await buy(c, c.s.jar(), one(7));
        const o = orders(await c.s.db.events()).at(-1), id = String(o._id);
        await Promise.all([c.s.use(c.sales), c.s.use(c.sales2)]);
        const a = () => c.s.api({ ...c.sales }, 'deliver', [id]), b = () => c.s.api({ ...c.sales2 }, 'cancel', [id, 'ชนกัน']);
        const [x, y] = i % 2 ? await Promise.all([a(), b()]) : (await Promise.all([b(), a()])).reverse();
        const ev = await c.s.db.events(), page = await c.s.state(c.admin), st = status(page, o._id);
        seen[st] = (seen[st] || 0) + 1;
        rounds.push(x.ok !== y.ok && ev.filter((e) => ['deliver', 'cancel'].includes(opOf(e)) && e.a[0] === id).length === 1 && st === (x.ok ? 'COMPLETED' : 'CANCELLED') && sum(ledger(ev)) === (x.ok ? 19 : 26) && tally(page, ev));
      }
      c.eq('12 รอบ: ชนะทางเดียว ยอดสต็อกตรงกับผล และยอดแต่ละครั้งรับตรงกับผลรวมความเคลื่อนไหว', rounds, range(12).map(() => true));
      c.ok('ผลแต่ละรอบ', true, JSON.stringify(seen));
      await balanced(c);
    },
  },

  T15: {
    title: 'สิทธิ์และข้อมูลรั่ว',
    async run(c) {
      await c.reset(standard(c.D));
      const g = c.s.jar(), g2 = c.s.jar();
      await buy(c, g, one(2));
      const o = orders(await c.s.db.events())[0], i = String(o._id);
      const pass = 'long-enough-' + Math.random(), a1 = valid(c, i, pass);
      const deny = { Guest: [g2, Object.keys(a1)], Sales: [c.sales, ['product', 'receive', 'adjust', 'hold', 'staff']], Stock: [c.stock, ['staff', 'deliver', 'cancel']] };
      for (const [who, [jar, ops]] of Object.entries(deny)) for (const op of ops) await refused(c, `${who} เรียก ${op}`, () => c.s.api(jar, op, a1[op]));
      for (const m of ['PUT', 'DELETE', 'PATCH', 'OPTIONS', 'GETA', 'X']) await refused(c, `Guest ใช้ HTTP method ${m} กับคำสั่งยกเลิกบิล`, () => c.s.api(g2, 'cancel', a1.cancel, { method: m }), { any: true });
      const fake = `\n\n${c.D} 00:00:00\nadmin\n ${R(3)} 99 MED-01/A 0\n\n`, honest = body(request('place', ['ก', '08', line(SKU, 1)]));
      for (const tail of [`n1\nevil\n${pass}\n${ROLES.A}`, `${CODE.adjust}\n${R(3)}\n99\nก`, `${CODE.place}\nก\n08\n12.50\nMED-01 1`, `${CODE.login}\nก`, `${CODE.logout}`, `${CODE.deliver}\n${i}`]) {
        await harmless(c, `Guest นำหน้าคำสั่งด้วยบรรทัดปลอม ${JSON.stringify(tail.slice(0, 20))} ไม่ได้`, () => c.s.api(c.s.jar(), null, [], { form: fake + tail + '\n' + honest }));
        await harmless(c, `Guest ต่อท้ายคำสั่งซื้อด้วย ${JSON.stringify(tail.slice(0, 20))} ไม่ได้`, () => c.s.api(c.s.jar(), null, [], { form: honest + '\n' + tail }));
      }
      const [a, b, s, k, ad] = await Promise.all([g, g2, c.sales, c.stock, c.admin].map((j) => c.s.state(j)));
      c.eq('Guest อื่นไม่ได้รับใบยืนยัน', b.e.length, 0);
      c.eq('เจ้าของได้รับใบของตัวเอง', a.e.map((e) => e._id), [o._id]);
      c.eq('ใบของเจ้าของไม่มีการตัดและต้นทุน', a.e.map((e) => [e.m, e.costs]), [['', '']]);
      const leak = (r, re) => r.raw.replace(/\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?/g, '').match(re)?.[0] || null;
      const NOT_GUEST = /MED-01\/|stock1|sales1|admin|(?<!\d)([5678]\.00|5\.50)/i;
      c.eq('Guest ไม่มีต้นทุน ล็อต ยอดคงเหลือจริง หรือชื่อพนักงาน', [a, b].map((x) => [leak(x, NOT_GUEST), x.goods.filter((y) => y.real !== undefined).length, x.rows.filter((e) => !['t', 'R'].includes(e.o)).length, x.rows.filter((e) => e.w).length]), [[null, 0, 0, 0], [null, 0, 0, 0]]);
      c.eq('ใบของเจ้าของที่รอรับของมี X เป็นช่องว่างตัวเดียว', a.e.map((e) => e.x), [' ']);
      await c.see('รายงานยอดขายเห็นเฉพาะ Admin', async () => {
        const seen = [];
        for (const who of [null, 'sales1', 'stock1', 'admin']) { const p = await c.page(1440, 900, who); seen.push((await c.ui.pages(p)).includes('sales')); await p.close(); }
        return [seen, [false, false, false, true]];
      });
      for (const q of ['MED-01/A', '#' + i, i, 'admin', 'stock1', CODE.receive, 'รอผลตรวจคุณภาพ', 'Admin', 'ลูกค้าทดสอบ', '6.00', c.D]) {
        const x = await c.s.search(g2, q);
        c.eq(`Guest อื่นค้น "${q}" ไม่พบข้อมูลหลังบ้านหรือบิลของคนอื่น`, [x.e.length, x.raw.match(NOT_GUEST)?.[0] ?? null], [0, null]);
      }
      c.eq('Sales ไม่ได้ต้นทุนและบัญชีพนักงาน', [leak(s, /(?<!\d)(6\.00|7\.00|5\.50|12\.00)/), s.e.filter((e) => !['product', 'place'].includes(opOf(e))).length, s.e.filter((e) => e.costs).length, s.rows.filter((e) => e.w).length], [null, 0, 0, 0]);
      const so = row(s, o._id);
      c.eq('Sales ได้ล็อตที่จัดให้และลูกค้า', [moves(so).map((m) => [m.r, m.q, m.l]), so.a[0], so.a[1]], [[[R(3), -2, 'MED-01/A']], 'ลูกค้าทดสอบ', '0812345678']);
      c.eq('Stock ไม่ได้ลูกค้าและบัญชีพนักงาน', [leak(k, /ลูกค้าทดสอบ|0812345678/), k.rows.filter((e) => e.o === 'n').length, k.e.some((e) => e._id === o._id)], [null, 0, true]);
      const hashes = (await c.s.db.events()).filter((e) => opOf(e) === 'staff').map(secret);
      c.ok('ไม่มีแฮชรหัสผ่านในคำตอบใดเลย', hashes.length >= 4 && hashes.every((h) => h.length > 60) && [a, b, s, k, ad].every((r) => hashes.every((h) => !r.raw.includes(h.slice(-40)))));
      await Promise.all([c.s.use(c.admin), c.s.state(g)]);
      const secrets = [...Object.values(c.s.passwords), c.admin.cookie.split('=')[1], g.cookie.split('=')[1]], all = JSON.stringify(await c.s.db.raw());
      c.ok('DB ไม่มีรหัสผ่านจริงหรือ session token', secrets.every((x) => x?.length > 10 && !all.includes(x)));
      await harmless(c, 'คำสั่งของ Admin ที่ไม่มี Origin ไม่มีผลกับข้อมูล', () => c.s.api(c.admin, 'cancel', a1.cancel, { origin: null }));
      for (const x of ['null', 'http://evil.example', c.s.url + '.evil.example', c.s.url.replace('//', '//x'), c.s.url.replace(/\d+$/, (n) => +n + 1)]) await harmless(c, `คำสั่งของ Admin จาก Origin ${x.replace(/\d{4,}/, 'พอร์ต')} ไม่มีผลกับข้อมูล`, () => c.s.api(c.admin, 'cancel', a1.cancel, { origin: x }));
      await harmless(c, 'สั่งซื้อแทนลูกค้าโดยไม่มี Origin', () => buy(c, c.s.jar(), one(9), null, { origin: null }));
      await harmless(c, 'สั่งซื้อแทนลูกค้าจาก Origin อื่น', () => buy(c, c.s.jar(), one(9), null, { origin: 'http://evil.example' }));
      const proxied = (host, origin) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port: c.s.port, path: '/5', method: 'POST', headers: { host, ...(origin ? { origin } : {}), 'content-length': 1 } }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }); q.on('error', no); q.end(CODE.logout); });
      c.eq('หลัง HTTPS proxy: Origin https กับ Host ชื่อเดียวกันใช้ได้', await proxied('shop.example', 'https://shop.example'), 200);
      for (const origin of [undefined, 'null', 'https://evil.example', 'https://shop.example.evil', 'https://xshop.example', 'https://shop.example:8443']) c.eq(`หลัง HTTPS proxy: Origin ${origin ?? 'ไม่มี'} ได้ 404`, await proxied('shop.example', origin), 404);
      const evil = http.createServer((q, r) => r.setHeader('content-type', 'text/html').end('<h1>evil</h1>')).listen(0, '127.0.0.1');
      await new Promise((r) => evil.once('listening', r));
      const from = `http://127.0.0.1:${evil.address().port}`, p = await c.page(1024, 768), n = (await c.s.db.events()).length;
      await browserLogin(c, p, 'admin');
      c.eq('ก่อนลองโจมตี เบราว์เซอร์นี้ login เป็น Admin อยู่จริง', await browserRole(p), ROLES.A);
      const attack = async (label, fields) => {
        await p.goto(from + '/');
        const seen = p.sent.length, posts = p.posts.length;
        await p.eval(async (u, b) => { await fetch(u, { method: 'POST', mode: 'no-cors', credentials: 'include', body: b }); }, c.s.url + '/1', body(fields));
        let mine = [];
        for (let x = 0; x < 40 && !mine.length; x++) { mine = p.sent.slice(seen).filter((y) => y.origin === from); if (!mine.length) await sleep(50); }
        await sleep(100);
        c.eq(`${label}: คำขอจากพอร์ตอื่นใน Chrome จริงส่ง cookie ของ Admin มาด้วย แต่ server ไม่ทำตาม`, [mine.map((y) => y.cookie), p.posts.slice(posts).every((y) => !(y.status >= 500)), (await c.s.db.events()).length], [[true], true, n]);
      };
      await attack('สร้างบัญชี Admin ใหม่แทน Admin', request('staff', ['evil', pass, ROLES.A]));
      await attack('ยกเลิกบิลแทน Admin', request('cancel', a1.cancel));
      await p.goto(from + '/');
      const tries = await p.eval(async (u, b) => {
        const t = async (o) => { try { const r = await fetch(u, { credentials: 'include', body: b, ...o }); return 'ถึง ' + r.type + r.status; } catch { return 'ถูกบล็อก'; } };
        return [await t({ method: 'POST', mode: 'no-cors' }), await t({ method: 'PUT' }), await t({ method: 'POST', headers: { 'x-a': '1' } })];
      }, c.s.url + '/2', body(request('staff', ['evil', pass, ROLES.A])));
      c.ok('fetch จากเว็บต้นทางอื่นสั่งแทน Admin ไม่ได้', tries[1] === 'ถูกบล็อก' && tries[2] === 'ถูกบล็อก' && (await c.s.db.events()).length === n, tries.join(', '));
      await p.goto(c.s.url);
      c.eq('หลังถูกโจมตี Admin ยัง login อยู่ และบิลยังเป็น PLACED', [await browserRole(p), status(await c.s.state(c.admin), o._id)], [ROLES.A, 'PLACED']);
      await c.see('หลังถูกโจมตี ตะกร้าในหน้าจอยังว่าง', async () => [await c.ui.cart(p), []]);
      evil.close();
      await p.close();
      c.eq('ยอดไม่เปลี่ยนจากคำขอที่ถูกปฏิเสธ', available(await c.s.state(c.stock)), 10);
      const allowed = [], done = {};
      for (const [jar, op, x] of [[c.stock, 'product', [SKU, NAME, 'กล่อง', '12.50', '5', OPEN.yes]], [c.stock, 'receive'], [c.stock, 'adjust'], [c.stock, 'hold'], [c.stock, 'hold', ['MED-01/A', HOLD.off, 'ก']], [c.sales, 'deliver'], [c.admin, 'staff', ['temp9', pass, ROLES.S]]]) allowed.push([op, (done[op] = await c.s.api(jar, op, x ?? a1[op])).ok]);
      await buy(c, g, one(1));
      const second = String(orders(await c.s.db.events()).at(-1)._id);
      allowed.push(['cancel', (await c.s.api(c.sales, 'cancel', [second, 'ก'])).ok]);
      c.eq('คำขอรูปแบบเดียวกันสำเร็จเมื่อผู้มีสิทธิ์เป็นคนส่ง (การปฏิเสธข้างบนจึงมาจากสิทธิ์)', allowed.filter((x) => !x[1]), []);
      for (const [who, jar] of [['Guest', c.s.jar()], ['Stock', c.stock]]) {
        await refused(c, `${who} ส่งคำสั่งส่งมอบบิลที่ส่งมอบแล้วซ้ำ ต้องถูกปฏิเสธ`, () => c.s.api(jar, 'deliver', [i]));
        await refused(c, `${who} ส่งคำสั่งยกเลิกที่สำเร็จแล้วซ้ำ ต้องถูกปฏิเสธ`, () => c.s.api(jar, 'cancel', [second, 'ก']));
      }
      const ev = await c.s.db.events(), ended = ev.filter((e) => ['deliver', 'cancel'].includes(opOf(e))).map((e) => e._id).sort((x, y) => x - y);
      for (const [who, jar, ops] of [['Sales', c.sales, []], ['Admin', c.admin, ['deliver', 'cancel']], ['Stock', c.stock, ['cancel']]]) c.eq(`${who} ได้แถวเหตุการณ์ ${ops.join(' และ ') || 'ส่งมอบและยกเลิกเป็นศูนย์แถว'} ตามสัญญา`, (await c.s.state(jar)).rows.filter((e) => ['deliver', 'cancel'].includes(opOf(e))).map((e) => e._id).sort((x, y) => x - y), ended.filter((id) => ops.includes(opOf(ev[id]))));
      await balanced(c);
      await c.s.db.replace([]);
      await c.s.reload();
      for (const role of [ROLES.S, ROLES.K]) await refused(c, `ยังไม่มีบัญชี: สร้างบัญชีแรกเป็น ${role} ไม่ได้`, () => c.s.api(c.s.jar(), 'staff', ['first', pass, role]));
      await refused(c, 'ยังไม่มีบัญชี: สั่งรับเข้าไม่ได้', () => c.s.api(c.s.jar(), 'receive', ['MED-01/A', plus(c.D, 180), '1', '1.00']));
      await c.reset(standard(c.D));
    },
  },

  T16: {
    title: 'บทบาท ระงับ และ logout',
    async run(c) {
      await c.reset(standard(c.D));
      const pw = 'pw-' + Math.random();
      c.s.passwords.temp1 = pw;
      let a;
      const staff = (password, role) => c.via(async () => { if (!a) { a = await c.page(1440, 900, 'admin'); } await c.ui.submit(a, 'staff', { user: 'temp1', password, role, active: role !== ROLES.X }); }, () => c.s.api(c.admin, 'staff', ['temp1', password, role]));
      await staff(pw, ROLES.S);
      c.eq('Admin สร้างบัญชี Sales', args((await c.s.db.events()).at(-1)).at(-1), ROLES.S);
      const j = await c.s.login('temp1');
      c.eq('บทบาทเริ่มเป็น Sales', (await c.s.state(j)).r, 'S');
      await staff('', ROLES.K);
      c.eq('คำขอถัดไปของ session เดิมเป็น Stock ทันที', (await c.s.state(j)).r, 'K');
      await buy(c, c.s.jar(), one(1));
      const o = orders(await c.s.db.events())[0]._id;
      await refused(c, 'สิทธิ์ Sales เดิมใช้ไม่ได้', () => c.s.api(j, 'deliver', [String(o)]));
      c.ok('เปลี่ยนรหัสผ่าน (ส่งผ่าน API)', (await c.s.api(c.admin, 'staff', ['temp1', pw + '2', ROLES.K])).ok);
      c.s.passwords.temp1 = pw + '2';
      c.eq('เปลี่ยนรหัสผ่านแล้ว session เดิมเป็นลูกค้าในคำขอถัดไป', (await c.s.state(j)).r, 'G');
      await refused(c, 'เข้าด้วยรหัสเดิมหลังเปลี่ยนรหัสไม่ได้', () => c.s.api(c.s.jar(), 'login', ['temp1', pw], { key: '1' }));
      const j2 = await c.s.login('temp1');
      c.eq('เข้าด้วยรหัสใหม่ได้', (await c.s.state(j2)).r, 'K');
      await c.via(async () => { await a.reload(); await c.ui.submit(a, 'staff', { user: 'temp1', password: '', role: ROLES.K, active: false }); }, () => c.s.api(c.admin, 'staff', ['temp1', '', ROLES.X]));
      c.eq('ระงับโดยไม่ส่งรหัสผ่าน: session ที่ค้างเป็นลูกค้าในคำขอถัดไป', (await c.s.state(j2)).r, 'G');
      const off = await c.s.state(j);
      c.ok('ระงับแล้ว session เดิมไม่มีสิทธิ์หลังบ้านและไม่ได้ข้อมูล', off.r === 'G' && off.e.length === 0 && !/stock1|MED-01\//.test(off.raw), `r=${off.r} ${off.e.length} แถว`);
      await refused(c, 'ระงับแล้วรับเข้าไม่ได้', () => c.s.api(j, 'receive', ['MED-01/A', plus(c.D, 180), '1', '1.00']));
      const x = await refused(c, 'ระงับแล้ว login ด้วยรหัสเดิมไม่ได้', () => c.s.api(c.s.jar(), 'login', ['temp1', pw], { key: '1' }));
      const w = await refused(c, 'รหัสผิด', () => c.s.api(c.s.jar(), 'login', ['admin', 'รหัสผ่านที่ผิดแน่นอน'], { key: '1' })), u = await refused(c, 'ไม่มีบัญชีนี้', () => c.s.api(c.s.jar(), 'login', ['nobody', 'รหัสผ่านที่ผิดแน่นอน'], { key: '1' }));
      const own = c.s.jar(), nw = await c.s.api(own, 'login', ['temp1', pw + '2']);
      c.ok('ระงับแล้ว login ด้วยรหัสใหม่ก็ยังไม่มีสิทธิ์หลังบ้าน', (await c.s.state(own)).r === 'G' && (await c.s.state(own)).e.length === 0, `HTTP ${nw.status}`);
      c.eq('คำตอบที่ผิดพลาดเหมือนกันทุกกรณี', uniq([x, w, u].map((r) => r.status + r.text)).length, 1);
      const twice = { key: '8' }, sent = [await c.s.api(c.admin, 'staff', ['temp8', pw, ROLES.S], twice), await c.s.api(c.admin, 'staff', ['temp8', pw, ROLES.S], twice)];
      c.eq('ส่งคำสั่งบัญชีเดิมซ้ำด้วย key เดิมได้เลขเดิม', [sent[1].status, sent[1].text], [200, sent[0].text]);
      await c.see('ข้อความหน้าเข้าระบบเหมือนกันทุกกรณีที่เข้าไม่ได้', async () => {
        const shown = [];
        for (const [name, password] of [['temp1', c.s.passwords.temp1], ['admin', 'รหัสผ่านที่ผิดแน่นอน'], ['nobody', 'รหัสผ่านที่ผิดแน่นอน']]) { const p = await c.page(1024, 768); await c.ui.signIn(p, name, password); shown.push(await c.ui.loginError(p)); await p.close(); }
        return [[uniq(shown).length, !!shown[0]], [1, true]];
      });
      const log = (await c.s.db.events()).filter((e) => opOf(e) === 'staff' && args(e)[0] === 'temp1');
      c.eq('audit มีผู้ทำและบทบาทครบ', log.map((e) => [e.w, args(e).at(-1)]), [['admin', ROLES.S], ['admin', ROLES.K], ['admin', ROLES.K], ['admin', ROLES.X]]);
      const audit = (await c.s.search(c.admin, 'temp1')).rows.filter((e) => e.o === 'n').reverse();
      c.eq('ข้อมูล audit ของ Admin มีผู้ทำ เวลา บทบาท และไม่มีรหัสหรือแฮช', audit.map((e) => [e.w, !!e.t, args(e).at(-1), e.a.slice(2).join('')]), [['admin', true, ROLES.S, ''], ['admin', true, ROLES.K, ''], ['admin', true, ROLES.K, ''], ['admin', true, ROLES.X, '']]);
      c.ok('DB ไม่มีรหัสผ่านที่พิมพ์', !JSON.stringify(log).includes(pw));
      await c.see('หน้าจอ audit แสดงการเปลี่ยนบทบาท ไม่แสดงรหัสหรือแฮช', async () => {
        await c.ui.openPage(a, 'history');
        const rows = (await c.ui.history(a)).filter((h) => h.text.includes('temp1')), t = await c.ui.text(a);
        await a.shot(c.file('staff.jpg'));
        await a.close();
        return [[rows.map((h) => h.by), t.includes(secret(log[0]).slice(-40)), t.includes(pw)], [['admin', 'admin', 'admin', 'admin'], false, false]];
      });
      const s = await c.page(1024, 768);
      await browserLogin(c, s, 'sales1');
      const old = await s.send('Network.getCookies');
      const jar = { cookie: old.cookies.map((k) => `${k.name}=${k.value}`).join('; ') };
      c.eq('cookie ของ session เป็น HttpOnly และ SameSite', old.cookies.map((k) => [k.httpOnly, k.sameSite]), [[true, 'Lax']]);
      c.eq('ก่อน logout ใช้ได้', (await c.s.state({ ...jar })).r, 'S');
      await c.via(async () => { await s.reload(); await c.ui.signOut(s); }, () => s.eval(async () => (await fetch('/1', { method: 'POST', body: 'C' })).status));
      c.eq('หลัง logout session เดิมใช้ไม่ได้', (await c.s.state({ ...jar })).r, 'G');
      c.eq('หลัง logout เบราว์เซอร์เป็นลูกค้า', await browserRole(s), '');
      await c.see('หน้าจอหลังบ้านหายไป', async () => { const got = [await c.ui.pages(s), await c.ui.failure(s), (await c.ui.bills(s)).length]; return [[got[0].includes('bills'), got[0].includes('login'), got[1], got[2]], [false, true, null, 0]]; });
      await s.close();
      const fix = c.s.jar();
      await c.s.state(fix);
      const pre = fix.cookie;
      await c.s.api(fix, 'login', ['sales1', c.s.passwords.sales1]);
      c.ok('login แล้วได้ session id ใหม่', pre !== fix.cookie && (await c.s.state({ cookie: pre })).r === 'G' && (await c.s.state(fix)).r === 'S');
      const desk = await c.s.login('sales1'), phone = await c.s.login('sales1'), private_ = /ลูกค้าโทรมา|0899999999/;
      c.ok('Sales คีย์บิลให้ลูกค้าได้', (await c.s.api(desk, 'place', ['ลูกค้าโทรมา', '0899999999', ...one(1)])).ok);
      c.ok('ก่อนระงับ Sales เห็นชื่อลูกค้า', private_.test((await c.s.state(desk)).raw));
      await c.s.api(c.admin, 'staff', ['sales1', '', ROLES.X]);
      const gone = await c.s.state(desk);
      c.eq('Sales ที่ถูกระงับไม่เห็นชื่อกับเบอร์ตั้งแต่คำขอถัดไป', [gone.r, private_.test(gone.raw), (await c.s.search(desk, '0899999999')).e.length], ['G', false, 0]);
      await c.s.api(c.admin, 'staff', ['sales1', '', ROLES.S]);
      const original = c.s.passwords.sales1;
      await c.s.api(c.admin, 'staff', ['sales1', 'changed-' + Math.random(), ROLES.S]);
      c.eq('เปลี่ยนรหัสผ่านแล้วทุกเครื่องที่ค้างอยู่หลุด', [(await c.s.state(desk)).r, (await c.s.state(phone)).r, (await c.s.state(fix)).r], ['G', 'G', 'G']);
      for (const [label, role] of [['ลดสิทธิ์', ROLES.S], ['ระงับ', ROLES.X]]) await refused(c, `Admin ${label}ตัวเองไม่ได้`, () => c.s.api(c.admin, 'staff', ['admin', '', role]));
      c.eq('Admin ยังเป็น Admin', (await c.s.state(c.admin)).r, 'A');
      await c.see('หน้าจอไม่ให้ Admin ลดสิทธิ์หรือระงับตัวเอง', async () => { const p = await c.page(1440, 900, 'admin'), sent = [await c.ui.submit(p, 'staff', { user: 'admin', password: '', role: ROLES.S, active: true }), await c.ui.submit(p, 'staff', { user: 'admin', password: '', role: ROLES.A, active: false })]; await p.close(); return [[sent, (await c.s.state(c.admin)).r], [[false, false], 'A']]; });
      await c.s.api(c.admin, 'staff', ['sales1', original, ROLES.S]);
    },
  },

  T17: {
    title: 'รับเข้าขัดกันและปรับยอด',
    async run(c) {
      await c.reset(standard(c.D));
      const r3 = String(R(3));
      await refused(c, 'วันหมดอายุเป็นปี พ.ศ. ถูกปฏิเสธ', () => c.s.api(c.stock, 'receive', ['MED-01/BE', '2570-06-30', '1', '6.00']));
      await c.see('หน้าจอ: วันหมดอายุปี พ.ศ. บันทึกไม่ได้', async () => { const p = await c.page(1440, 900, 'stock1'), n = (await c.s.db.events()).length; await c.ui.submit(p, 'receive', { lot: 'MED-01/BE', expiry: '2570-06-30', qty: '1', cost: '6.00' }); const got = (await c.s.db.events()).length - n; await p.close(); return [got, 0]; });
      await refused(c, 'ล็อต A วันหมดอายุขัดกัน', () => c.s.api(c.stock, 'receive', ['MED-01/A', plus(c.D, 181), '1', '1.00']));
      await refused(c, 'ปรับ R03 −6 จนติดลบ', () => c.s.api(c.stock, 'adjust', [r3, '-6', 'นับผิด']));
      await refused(c, 'ปรับโดยไม่มีเหตุผล', () => c.s.api(c.stock, 'adjust', [r3, '-1', '']));
      await refused(c, 'ปรับโดยไม่ส่งเหตุผล', () => c.s.api(c.stock, 'adjust', [r3, '-1']));
      for (const id of ['999', '-1', String(P), String(R(6)), '0']) await refused(c, `ปรับครั้งรับที่ไม่มีจริง #${id}`, () => c.s.api(c.stock, 'adjust', [id, '1', 'ก']));
      let k, g;
      await c.via(async () => { k = await c.page(390, 844, 'stock1'); await c.ui.submit(k, 'adjust', { id: r3, qty: '-2', reason: 'กล่องชำรุด' }); }, () => c.s.api(c.stock, 'adjust', [r3, '-2', 'กล่องชำรุด']));
      const e = (await c.s.db.events()).at(-1);
      c.eq('บันทึกผู้ทำ เหตุผล และจำนวนมีเครื่องหมาย', [opOf(e), e.w, args(e), moves(e).map((m) => [m.r - FIRST, m.q])], ['adjust', 'stock1', [r3, '-2', 'กล่องชำรุด'], [[3, -2]]]);
      const hist = (await c.s.search(c.stock, r3)).rows, got = hist.find((x) => x._id === R(3)), adj = hist.find((x) => x._id === e._id);
      c.eq('ค้นด้วยรหัสครั้งรับ ประวัติมีรับ 5 เหลือ 3 และปรับ -2 พร้อมเหตุผลและผู้ทำ', [got?.w, got?.a[3], got?.x.split(' ')[0], moves(got ?? { m: '', costs: '' }).map((m) => [m.r, m.q, m.left]), adj?.w, adj?.a[2], moves(adj ?? { m: '', costs: '' }).map((m) => [m.r, m.q, m.left])], ['stock1', '5', '3', [[R(3), 5, 5]], 'stock1', 'กล่องชำรุด', [[R(3), -2, 3]]]);
      await c.see('หน้าจอค้นด้วยรหัสครั้งรับ เห็นรับ 5 เหลือ 3 และปรับ -2 พร้อมเหตุผลและผู้ทำ', async () => {
        await c.ui.openPage(k, 'history');
        await c.ui.searchRecords(k, r3);
        const h = (await c.ui.history(k)).filter((x) => x.text.includes('ปรับยอด') && x.text.split(' | ').includes('R' + r3)), y = h.length === 1 ? h[0] : undefined;
        await k.shot(c.file('history-mobile.jpg'));
        await c.ui.openPage(k, 'stock');
        const z = (await c.ui.receipts(k)).find((x) => x.id === R(3));
        return [[z?.received, z?.left, z?.by, y?.by, y?.text.includes('-2'), y?.text.includes('กล่องชำรุด')], [5, 3, 'stock1', 'stock1', true, true]];
      });
      await c.see('มือถือไม่ล้นแนวนอน', async () => [(await k.overflow()) <= 0, true]);
      await c.via(async () => { await c.ui.searchRecords(k, ''); await c.ui.submit(k, 'receive', { lot: 'MED-01/A', expiry: plus(c.D, 180), qty: '4', cost: '6.25' }); }, () => c.s.api(c.stock, 'receive', ['MED-01/A', plus(c.D, 180), '4', '6.25']));
      const r = (await c.s.db.events()).at(-1);
      c.eq('รับล็อตเดิม แยกครั้งรับและต้นทุน 6.25', [opOf(r), args(r), moves(r)[0].r === r._id], ['receive', ['MED-01/A', plus(c.D, 180), '4', '6.25'], true]);
      const evil = 'ยาธาตุ, <b>"น้ำขาว"</b>';
      await c.via(() => c.ui.submit(k, 'product', { sku: 'MED-07', name: evil, unit: 'ขวด', price: '45.29', min: '3', open: true }), () => c.s.api(c.stock, 'product', ['MED-07', evil, 'ขวด', '45.29', '3', OPEN.yes]));
      c.ok('เพิ่มสินค้า ราคา 45.29', args((await c.s.db.events()).at(-1)).includes('45.29'), JSON.stringify(args((await c.s.db.events()).at(-1))));
      await c.see('ชื่อที่มี HTML แสดงเป็นข้อความ', async () => { await c.ui.openPage(k, 'stock'); return [(await c.ui.text(k)).includes('<b>"น้ำขาว"</b>'), true]; });
      await c.s.api(c.stock, 'receive', ['MED-07/1', plus(c.D, 180), '9', '1.00']);
      await c.via(async () => { g = await c.page(390, 844); await c.ui.setQuantity(g, 'MED-07', 3); await checkout(c, g); }, () => buy(c, c.s.jar(), [line('MED-07', 3, 4529)]));
      c.eq('ซื้อสินค้าที่ชื่อมีจุลภาคและ HTML ได้ 3 × 45.29 = 135.87', orders(await c.s.db.events()).map((x) => [total(x), statedTotal(x), lines(x)[0].name]), [[13587, 13587, evil]]);
      await c.see('ใบยืนยันแสดง 135.87 ไม่มีข้อความผิดพลาด', async () => [[(await c.ui.receiptShown(g)).total, await c.ui.failure(g)], ['135.87', null]]);
      await c.see('ไม่มี error ใน console', async () => { const errors = [...k.errors, ...g.errors]; await Promise.all([k.close(), g.close()]); return [errors, []]; });
      await balanced(c);
    },
  },

  T18: {
    title: 'ยอดขายข้ามวันและ restart', restarts: true,
    async run(c) {
      await c.reset(standard(c.D));
      for (const q of [1, 2, 3]) await buy(c, c.s.jar(), one(q));
      const [o1, o2, o3] = orders(await c.s.db.events()), next = plus(c.D, 1);
      await c.s.clock(next + 'T10:00:00');
      const noted = await c.s.api(c.sales, 'deliver', [String(o1._id), c.D]);
      if (!noted.ok) c.ok('ส่งมอบโดยไม่มีหมายเหตุ', (await c.s.api(c.sales, 'deliver', [String(o1._id)])).ok, `แบบมีหมายเหตุเป็นวันที่ของวันสั่ง: HTTP ${noted.status}`);
      await c.s.api(c.sales, 'cancel', [String(o2._id), 'ไม่มารับ']);
      const look = async (when) => {
        const jar = await c.s.login('admin'), st = await c.s.state(jar);
        c.eq(`${when}: วันสั่ง 0 บิล วันถัดไป 1 บิล 12.50 สถานะและยอดคลังถูก`, { status: [o1, o2, o3].map((o) => status(st, o._id)), v: available(st), ledger: ledger(await c.s.db.events()), zero: sales(st, c.D), all: sales(st), one: sales(st, next) }, { status: ['COMPLETED', 'CANCELLED', 'PLACED'], v: 8, ledger: { 1: 8, 2: 6, 3: 2, 4: 3, 5: 3 }, zero: { bills: 0, total: '0.00' }, all: { bills: 1, total: '12.50' }, one: { bills: 1, total: '12.50' } });
        await c.see(`${when}: หน้ายอดขายแสดง 1 บิล 12.50 วันส่งมอบ และ 0 บิลวันสั่ง วันก่อน วันถัดจากส่งมอบ`, async () => {
          const p = await c.page(1440, 900, 'admin');
          await c.ui.openPage(p, 'sales');
          const got = [];
          for (const day of [plus(c.D, -1), c.D, next, plus(c.D, 2)]) got.push(await c.ui.salesReport(p, day));
          await c.ui.salesReport(p, next);
          await p.shot(c.file('sales-report.jpg'));
          await p.close();
          return [got, [{ bills: 0, total: '0.00' }, { bills: 0, total: '0.00' }, { bills: 1, total: '12.50' }, { bills: 0, total: '0.00' }]];
        });
      };
      await look('ก่อน restart');
      await c.s.restart();
      await look('หลัง restart แอปและ MongoDB');
      await c.s.clock();
    },
  },

  X02: {
    title: 'รหัสคำสั่งที่ไม่มีจริงหรือไม่มีสิทธิ์',
    async run(c) {
      await c.reset(standard(c.D));
      const guest = c.s.jar();
      await buy(c, c.s.jar(), one(2));
      const a1 = { ...valid(c, String(orders(await c.s.db.events())[0]._id), 'long-enough-' + Math.random()), place: ['ก', '08', line(SKU, 1)] };
      const opFor = (code) => Object.keys(OP).find((k) => OP[k] === code[0]);
      const batch = async (label, jar, codes, ops, good) => {
        await c.s.use(jar);
        const before = JSON.stringify(await c.s.db.events()), bad = [], todo = codes.flatMap((o) => (ops ?? [opFor(o) ?? 'place', 'cancel']).map((op) => [o, op])), count = todo.length;
        await Promise.all(Array.from({ length: 8 }, async () => {
          for (let x; (x = todo.shift()); ) {
            const r = await c.s.api(jar, null, [], { form: body([x[0], ...request(x[1], a1[x[1]]).slice(1)]) });
            if (!good(r)) bad.push([...x, r.status, r.text.slice(0, 40)]);
          }
        }));
        c.ok(`${label}: ${codes.length} รหัส ${count} คำขอ`, count > 2 && !bad.length && JSON.stringify(await c.s.db.events()) === before, bad.length ? JSON.stringify(bad.slice(0, 5)) : 'ข้อมูลใน DB เหมือนเดิมทุกตัวอักษร');
      };
      const refuse = (r) => (c.refusal('รหัสที่ไม่มีสิทธิ์', r), r.status === 404), quiet = (r) => r.status < 500;
      const roles = [ROLES.S, ROLES.K, ROLES.A];
      const parts = uniq(roles.flatMap((r) => range(r.length).flatMap((i) => range(r.length - i).map((n) => r.slice(i, i + n + 1)))));
      const real = [CODE.place, CODE.receive, CODE.adjust, CODE.deliver, CODE.cancel, 't0', 't1', 'o0', 'o1', 'n0', 'n1'];
      const near = uniq([...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', ...parts, ...real.flatMap((x) => [x + 'x', x + ' ', ' ' + x, x.toUpperCase() === x ? x.toLowerCase() : x.toUpperCase(), x + x]), 't', 'o', 'n', 't2', 'o2', 'n2', 'null', 'PLACED', ' ', '-', '>', '<', '#', '.', '?0', '0.00']);
      const session = (x) => x[0] < 'G';
      await batch('Guest ส่งรหัสสั่งการที่ไม่มีสิทธิ์หรือสะกดไม่ตรง ถูกปฏิเสธ', guest, uniq([...real.filter((x) => x !== CODE.place), ...near.filter((x) => !session(x) && !real.includes(x))]), ['staff', 'cancel', 'product'], refuse);
      c.eq('หลังจากนั้นยังเป็น Guest ที่ไม่เห็นบิลใด', [(await c.s.state(guest)).r, (await c.s.state(guest)).e.length], ['G', 0]);
      await batch('Guest ส่งรหัสที่ขึ้นต้นเหมือนเข้าหรือออกจากระบบ ไม่มีผลกับข้อมูล', c.s.jar(), near.filter(session), ['staff', 'cancel', 'product'], quiet);
      const allowed = { Sales: [CODE.deliver, CODE.cancel, CODE.place], Stock: ['t0', 't1', CODE.receive, CODE.adjust, 'o0', 'o1', CODE.place], Admin: real };
      for (const [who, user] of [['Sales', 'sales1'], ['Stock', 'stock1'], ['Admin', 'admin']]) {
        const jar = c.s.jar(user), bad = near.filter((x) => !session(x) && !real.includes(x));
        await batch(`${who} ส่งรหัสที่ไม่มีจริง รวมถึงทุกช่วงอักษรของชื่อบทบาท ถูกปฏิเสธ`, jar, bad, null, refuse);
        const denied = real.filter((x) => !allowed[who].includes(x));
        if (denied.length) await batch(`${who} ส่งรหัสของบทบาทอื่น ถูกปฏิเสธ`, jar, denied, null, refuse);
        await batch(`${who} ส่งรหัสที่ขึ้นต้นเหมือนเข้าหรือออกจากระบบ ไม่มีผลกับข้อมูล`, c.s.jar(user), near.filter(session), ['cancel', 'staff'], quiet);
      }
      for (const code of ['0', 'A']) {
        const jar = c.s.jar('admin');
        await c.s.use(jar);
        const r = await refused(c, `Admin ส่งรหัส ${code} ที่ไม่ใช่คำสั่ง ถูกปฏิเสธ`, () => c.s.api(jar, null, [], { form: code }));
        c.eq(`Admin ยังอยู่ในระบบหลังส่งรหัส ${code} (HTTP ${r.status})`, (await c.s.state(jar)).r, 'A');
      }
      for (const [who, user, role] of [['Sales', 'sales1', 'S'], ['Stock', 'stock1', 'K'], ['Admin', 'admin', 'A']]) {
        const jar = c.s.jar(user);
        await c.s.use(jar);
        for (const code of ['C1', 'CC', 'CANCELLED', 'C ', 'F1', `FF\nadmin\n${c.s.passwords.admin}`]) await refused(c, `${who} ส่งรหัส ${JSON.stringify(code.split('\n')[0])} ที่ขึ้นต้นด้วย C หรือ F ได้ 404`, () => c.s.api(jar, null, [], { form: code }));
        c.eq(`${who} ยังอยู่ในระบบหลังรหัสเหล่านั้น`, (await c.s.state(jar)).r, role);
      }
      await balanced(c);
    },
  },

  X01: {
    title: 'หน้าจอทุกขนาดและ XSS',
    async run(c) {
      const evil = '<img src=x onerror=alert(1)>"\'';
      const why = evil + ' </script><script>alert(2)</script>';
      await c.reset(standard(c.D));
      await c.s.api(c.stock, 'product', ['MED-02', evil, evil, '9.99', '5', OPEN.yes]);
      await c.s.api(c.stock, 'receive', ['MED-02/Z', plus(c.D, 200), '5', '1.00']);
      await c.s.api(c.stock, 'hold', ['MED-01/A', HOLD.on, why]);
      let g;
      await c.via(async () => { g = await c.page(360, 740); await c.ui.setQuantity(g, 'MED-02', 1); await checkout(c, g, evil, evil); }, () => c.s.api(c.s.jar(), 'place', [evil, evil, line('MED-02', 1, 999)]));
      c.eq('สั่งซื้อด้วยชื่อที่มี HTML ได้', orders(await c.s.db.events()).map((x) => [customer(x), lines(x)[0].name]), [[{ name: evil, phone: evil }, evil]]);
      await refused(c, 'ซ่อน HTML ไว้หลังการขึ้นบรรทัดใหม่ในช่องคำสั่ง: ถูกปฏิเสธ', () => c.s.api(c.s.jar(), null, [], { form: body([CODE.place, 'ก', '08', '22.49', itemsField([line(SKU, 1), line('MED-02', 1, 999)]), '<img src=x onerror=alert(3)>', '081']) }));
      for (const [label, jar, op, x] of [['ชื่อผู้ซื้อ', c.s.jar(), 'place', ['ก\rข', '08', line(SKU, 1)]], ['เบอร์', c.s.jar(), 'place', ['ก', '0\r8', line(SKU, 1)]], ['ชื่อสินค้า', c.stock, 'product', ['MED-03', 'ก\rข', 'ข', '1.00', '1', OPEN.yes]], ['หน่วย', c.stock, 'product', ['MED-03', 'ก', 'ข\rค', '1.00', '1', OPEN.yes]], ['ล็อต', c.stock, 'receive', ['MED-01/N\rx', plus(c.D, 30), '1', '1.00']], ['เหตุผลกัก', c.stock, 'hold', ['MED-01/A', HOLD.on, 'ก\rข']], ['เหตุผลปรับยอด', c.stock, 'adjust', [String(R(3)), '1', 'ก\rข']], ['เหตุผลยกเลิก', c.sales, 'cancel', [String(orders(await c.s.db.events())[0]._id), 'ก\rข']]]) await refused(c, `อักขระคั่นแถวในช่อง${label}ถูกปฏิเสธ`, () => c.s.api(jar, op, x));
      const id = String(orders(await c.s.db.events())[0]._id);
      await c.s.api(c.sales, 'cancel', [id, evil]);
      const staff = await c.s.state(c.admin);
      c.eq('ข้อมูลส่งข้อความตามที่กรอก แถวไม่แตก', [row(staff, id).a[0], row(staff, id).x.includes(evil), heldReason(row(staff, R(3))), staff.goods.find((x) => x.sku === 'MED-02')?.name, staff.rows.length], [evil, true, why, evil, (await c.s.db.events()).length - 0]);
      for (const who of ['admin', 'sales1', 'stock1']) {
        let p;
        await c.see(`${who}: HTML แสดงเป็นข้อความ ไม่มีแท็กที่ผู้ใช้ใส่และไม่มี alert`, async () => {
          p = await c.page(1440, 900, who);
          await c.ui.openPage(p, 'bills');
          return [[p.alerts, await p.eval(() => document.querySelectorAll('img[src="x"],[onerror]').length + [...document.scripts].filter((x) => x.textContent.trim() === 'alert(2)').length), (await c.ui.text(p)).includes('<img src=x onerror=alert(1)>')], [[], 0, true]];
        });
        for (const [w, h] of [[1024, 768], [390, 844], [360, 740]]) await c.see(`${who} ${w}px ไม่ล้นแนวนอน`, async () => { await p.size(w, h); return [(await p.overflow()) <= 0, true]; });
        await c.see(`${who}: ไม่มี error ใน console`, async () => { await p.shot(c.file(`${who}-360.jpg`)); const errors = p.errors; await p.close(); return [errors, []]; });
      }
      await c.see('ลูกค้า 360px ไม่ล้นแนวนอน ไม่มี alert', async () => { await g.reload(); const got = [(await g.overflow()) <= 0, g.alerts]; await g.shot(c.file('guest-360.jpg')); await g.close(); return [got, [true, []]]; });
    },
  },
};
