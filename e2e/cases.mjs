import http from 'node:http';
import { FIRST, HOLD, OP, OPEN, ROLES, args, available, balances, customer, hold, isOrder, line, lines, moves, opOf, product, real, receipt, secret, status } from './app.mjs';
import { sleep } from './stack.mjs';

const SKU = 'MED-01', P = FIRST, R = (n) => FIRST + n, NAME = 'พาราเซตามอล 500 มก.';
export const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const range = (n) => [...Array(n).keys()];
const uniq = (a) => [...new Set(a)];
const cuts = (e) => moves(e).map((m) => [m.r - FIRST, m.l, -m.q, m.c]);
const cost = (e) => moves(e).reduce((a, m) => a - m.q * m.c, 0);
const total = (e) => lines(e).reduce((a, l) => a + l.price * l.qty, 0);
const orders = (ev) => ev.filter((e) => e.o === OP.place);

export const standard = (D) => [
  product(P, plus(D, -60) + 'T08:00:00', SKU, NAME),
  receipt(R(1), plus(D, -50) + 'T09:00:00', 'MED-01/X', D, 8, 500),
  receipt(R(2), plus(D, -40) + 'T09:00:00', 'MED-01/Q', plus(D, 90), 6, 550),
  receipt(R(3), plus(D, -30) + 'T09:00:00', 'MED-01/A', plus(D, 180), 5, 600),
  receipt(R(4), plus(D, -20) + 'T09:00:00', 'MED-01/B', plus(D, 10), 4, 700),
  receipt(R(5), plus(D, -10) + 'T09:00:00', 'MED-01/A', plus(D, 180), 3, 800),
  hold(R(6), plus(D, -9) + 'T09:00:00', 'MED-01/Q', true, 'รอผลตรวจคุณภาพ'),
];
const second = (D, { sku = 'MED-02', name = 'วิตามินซี', price = 2000, min = 0, open = true, qty = 1 } = {}) => [product(R(7), plus(D, -8) + 'T08:00:00', sku, name, price, min, open), receipt(R(8), plus(D, -7) + 'T09:00:00', sku + '/Z', plus(D, 200), qty, 900)];

export const ledger = (events) => {
  const r = {};
  for (const e of events) for (const m of moves(e)) r[m.r - FIRST] = (r[m.r - FIRST] || 0) + m.q;
  return r;
};
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const buy = (c, jar, ls, key, opt = {}) => c.s.api(jar, 'place', ['ลูกค้าทดสอบ', '0812345678', ...ls], { ...(key ? { key } : {}), ...opt });
const one = (q, price) => [line(SKU, q, price)];

async function refused(c, label, call, ...words) {
  const before = (await c.s.db.events()).length, r = await call(), after = (await c.s.db.events()).length;
  const good = r.status >= 400 && r.status < 500 && after === before && words.every((w) => r.text.includes(w));
  c.ok(label, good, `HTTP ${r.status} "${r.text.slice(0, 90)}" เหตุการณ์ ${before}→${after}`);
  return r;
}

async function balanced(c, label = 'ยอดทุกครั้งรับ = ผลรวมความเคลื่อนไหวใน DB และไม่ติดลบ') {
  const st = await c.s.state(c.admin), l = ledger(await c.s.db.events());
  c.eq(label, Object.fromEntries(Object.entries(balances(st)).map(([k, q]) => [k - FIRST, q])), l);
  c.ok('ไม่มีครั้งรับใดติดลบ', Object.values(l).every((q) => q >= 0), JSON.stringify(l));
}

async function checkout(p, name = 'สมหญิง ใจดี', phone = '0898765432') { await p.form('place', [name, phone]); }
const add = async (p, n, word = SKU) => { for (const _ of range(n)) await p.click('+', [word]); };

export const cases = {
  S00: {
    shard: 'time', title: 'ข้อมูลตั้งต้นที่ใส่ตรงลง DB ตรงกับที่แอปเขียนเองผ่าน API เมื่อย้อนเวลา',
    async run(c) {
      await c.reset([]);
      const want = standard(c.D), k = c.stock;
      for (const e of want) {
        await c.s.clock(e.t.slice(0, 19));
        const r = await c.s.api(k, opOf(e), args(e));
        if (!r.ok) c.ok(`${opOf(e)} ผ่าน API`, false, r.text);
      }
      await c.s.clock();
      const got = (await c.s.db.events()).slice(FIRST);
      const shape = ({ t, a, ...e }) => ({ ...e, day: t.slice(0, 10), a: a.slice(1) });
      c.eq('เหตุการณ์ที่แอปเขียน = ชุดข้อมูลตั้งต้นทุกช่อง', got.map(shape), want.map(shape));
      c.eq('พร้อมขายจากข้อมูลที่แอปเขียนเอง', available(await c.s.state(k)), 12);
    },
  },

  T01: {
    shard: 'ui', title: 'ตะกร้า',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D)]);
      const n = (await c.s.db.events()).length;
      for (const [label, w, h] of [['เดสก์ท็อป', 1440, 900], ['มือถือ', 390, 844]]) {
        const p = await c.page(w, h);
        await p.fill('ค้นหา', 'MED-01');
        c.eq(`${label}: ค้นด้วย SKU`, [(await p.rows(SKU)).length, (await p.rows('MED-02')).length], [1, 0]);
        await p.fill('ค้นหา', 'ตามิน');
        c.eq(`${label}: ค้นด้วยบางส่วนของชื่อ`, [(await p.rows(SKU)).length, (await p.rows('MED-02')).length], [0, 1]);
        await p.fill('ค้นหา', '');
        c.ok(`${label}: แสดงชื่อ หน่วย ราคา และสถานะ`, (await p.rows(SKU))[0]?.includes(NAME) && /กล่อง.*12\.50.*พร้อมขาย/.test((await p.rows(SKU))[0]), (await p.rows(SKU)).join(' | '));
        await add(p, 3);
        c.eq(`${label}: เพิ่ม 3`, await p.cart(), [3]);
        await add(p, 4);
        c.eq(`${label}: เพิ่มอีก 4 รวมเป็นบรรทัดเดียว`, await p.cart(), [7]);
        await add(p, 2, 'MED-02');
        c.ok(`${label}: ยอดต่อรายการและยอดรวม 87.50 + 40.00 = 127.50`, (await p.rows(SKU))[0].includes('87.50') && (await p.rows('MED-02'))[0].includes('40.00') && (await p.text()).includes('รวม 127.50'), (await p.text()).slice(0, 600));
        await p.shot(c.file(`cart-${w}.jpg`));
        await p.reload();
        c.eq(`${label}: รีเฟรชแล้วยังอยู่`, await p.cart(), [7, 2]);
        await p.click('-', [SKU]);
        c.ok(`${label}: ลดเหลือ 6 ยอด 75.00`, (await p.cart())[0] === 6 && (await p.rows(SKU))[0].includes('75.00'));
        for (const _ of range(6)) await p.click('-', [SKU]);
        for (const _ of range(2)) await p.click('-', ['MED-02']);
        c.eq(`${label}: ลบแล้วว่าง`, [await p.cart(), (await p.text()).includes('รวม 0.00')], [[], true]);
        c.ok(`${label}: หน้าไม่ล้นแนวนอน`, (await p.overflow()) <= 0, String(await p.overflow()));
        c.eq(`${label}: ไม่มี error ใน console`, p.errors, []);
        await p.close();
      }
      c.eq('สต็อกและเหตุการณ์ใน DB ไม่เปลี่ยน', (await c.s.db.events()).length, n);
    },
  },

  T02: {
    shard: 'ui', title: 'รายงานก่อนขายและขาย 7',
    async run(c) {
      await c.reset(standard(c.D));
      const k = await c.page(1440, 900, 'stock1'), rec = (n, ...w) => k.rows('#' + R(n), 'รับ', ...w);
      c.eq('X หมดอายุ', (await rec(1, 'MED-01/X', 'เหลือ 8', 'หมดอายุ')).length, 1);
      c.eq('Q ถูกกัก', (await rec(2, 'MED-01/Q', 'เหลือ 6', HOLD.on)).length, 1);
      c.eq('B ใกล้หมดอายุ', (await rec(4, 'MED-01/B', 'เหลือ 4', 'ใกล้หมดอายุ')).length, 1);
      c.eq('A ไม่มีป้ายเตือน', (await Promise.all(['หมดอายุ', HOLD.on, 'ใกล้หมดอายุ'].flatMap((x) => [rec(3, x), rec(5, x)]))).flat().length, 0);
      const stock = () => k.rows('#' + P, SKU);
      c.ok('ยอดจริง 26 พร้อมขาย 12', (await k.rows('#' + P, SKU, 'เหลือ 26', 'พร้อมขาย 12')).length === 1, (await stock()).join(' | '));
      c.eq('ยังไม่เตือนใกล้หมด', (await k.rows('#' + P, 'ใกล้หมด')).length, 0);
      for (const [word, n] of [['หมดอายุ', 1], ['ใกล้หมดอายุ', 1], [HOLD.on, 3], ['ใกล้หมด', 0]]) {
        await k.fill('ค้นหา', word);
        const found = (await k.rows()).filter((r) => r.startsWith('#')).length;
        c.ok(`ค้นคำว่า ${word} เพื่อดูรายงาน`, word === HOLD.on ? found === 2 : found === n, `พบ ${found} แถว`);
      }
      await k.fill('ค้นหา', '');
      await k.shot(c.file('stock-before.jpg'));
      const g = await c.page(390, 844);
      await add(g, 7);
      await checkout(g);
      const ev = await c.s.db.events(), o = orders(ev)[0];
      c.eq('ไม่มีข้อความผิดพลาด', g.alerts, []);
      c.eq('มี order เดียว', orders(ev).length, 1);
      c.eq('ตัด R03×5 และ R04×2', cuts(o), [[3, 'MED-01/A', 5, 600], [4, 'MED-01/B', 2, 700]]);
      c.eq('ต้นทุน 44.00', cost(o), 4400);
      c.eq('ยอดบิล 87.50', total(o), 8750);
      c.eq('เก็บชื่อและเบอร์ของลูกค้า', customer(o), { name: 'สมหญิง ใจดี', phone: '0898765432' });
      c.ok('ใบยืนยันมีเลข รายการ ยอด และสถานะ', (await g.rows('#' + o._id, SKU, '7', '87.50', 'PLACED')).length === 1, (await g.rows('#' + o._id)).join(' | '));
      c.eq('ตะกร้าถูกล้าง', await g.cart(), []);
      await g.shot(c.file('receipt-mobile.jpg'));
      await g.reload();
      c.eq('รีเฟรชแล้วยังดูใบยืนยันได้', (await g.rows('#' + o._id)).length, 1);
      await k.reload();
      c.ok('ยอดจริง 19 พร้อมขาย 5 เตือนใกล้หมด', (await k.rows('#' + P, 'เหลือ 19', 'พร้อมขาย 5', 'ใกล้หมด')).length === 1, (await stock()).join(' | '));
      await k.shot(c.file('stock-after.jpg'));
      const a = await c.page(1440, 900, 'admin');
      c.ok('Admin เห็นยอดบิลและต้นทุนรวม 44.00', (await a.rows('#' + o._id, '87.50', '44.00')).length === 1, (await a.rows('#' + o._id)).join(' | '));
      await a.shot(c.file('admin.jpg'));
      c.eq('ไม่มี error ใน console', [...k.errors, ...g.errors, ...a.errors], []);
      await balanced(c);
      await Promise.all([k.close(), g.close(), a.close()]);
    },
  },

  T03: {
    shard: 'api', title: 'ขาย 10 และค้นย้อนล็อต A',
    async run(c) {
      await c.reset(standard(c.D));
      const g = c.s.jar();
      await buy(c, g, one(10));
      const o = orders(await c.s.db.events())[0];
      c.eq('ตัด R03×5 R04×4 R05×1', cuts(o), [[3, 'MED-01/A', 5, 600], [4, 'MED-01/B', 4, 700], [5, 'MED-01/A', 1, 800]]);
      c.eq('ต้นทุน 66.00', cost(o), 6600);
      const k = await c.page(1440, 900, 'stock1');
      await k.fill('ค้นหา', 'MED-01/A');
      const only = (await k.rows('PLACED')).map((r) => r.match(/^#(\d+)/)[1]);
      c.eq('ค้น MED-01/A พบ order เดียว', only, [String(o._id)]);
      const row = await k.rows('#' + o._id, 'PLACED');
      c.ok('แยกการตัด A สองครั้ง', row.some((r) => r.includes(`#${R(3)}, MED-01/A`) && r.includes(`#${R(5)}, MED-01/A`) && /MED-01\/A[^#]*-5/.test(r) && /MED-01\/A[^#]*-1\b/.test(r)), row.join(' | '));
      c.ok('แสดงต้นทุนรวม 66.00', row.some((r) => r.includes('66.00')), row.join(' | '));
      await k.shot(c.file('trace.jpg'));
      await c.s.api(c.stock, 'receive', ['MED-01/AB', plus(c.D, 100), '9', '1.00']);
      await buy(c, g, one(3));
      const o2 = orders(await c.s.db.events())[1];
      await buy(c, g, one(2));
      const o3 = orders(await c.s.db.events())[2];
      await k.reload();
      await k.fill('ค้นหา', 'MED-01/A');
      c.ok('order ที่ตัด A บางส่วนก็พบ', (await k.rows('#' + o2._id, 'PLACED')).length === 1, JSON.stringify(cuts(o2)));
      c.ok('order ที่ใช้ล็อต AB เท่านั้นไม่ปน', (await k.rows('#' + o3._id, 'PLACED')).length === 0, JSON.stringify(cuts(o3)));
      const t = await k.text();
      c.ok('Stock ไม่เห็นข้อมูลลูกค้า', !t.includes('ลูกค้าทดสอบ') && !t.includes('0812345678'));
      await c.s.api(c.sales, 'cancel', [String(o._id), 'ทดสอบ']);
      await k.reload();
      await k.fill('ค้นหา', 'MED-01/A');
      c.ok('order ยกเลิกยังค้นพบพร้อมสถานะ', (await k.rows('#' + o._id, 'CANCELLED', 'MED-01/A')).length > 0, (await k.rows('#' + o._id)).join(' | '));
      await k.close();
      await balanced(c);
    },
  },

  T04: {
    shard: 'api', title: 'เวลารับเท่ากัน ใช้รหัสตัดสิน',
    async run(c) {
      const same = plus(c.D, -25) + 'T09:00:00Z', runs = [];
      for (const i of range(10)) {
        const base = standard(c.D).map((e) => (e._id === R(3) || e._id === R(4) ? { ...e, t: same } : e));
        await c.reset(i % 2 ? base : [...base].reverse());
        await buy(c, c.s.jar(), one(1));
        runs.push(cuts(orders(await c.s.db.events())[0]).map((x) => x[0]).join());
      }
      c.eq('10 รอบ (สลับลำดับที่ใส่ DB) ตัด R03 ก่อนทุกครั้ง', runs, range(10).map(() => '3'));
      await c.reset(standard(c.D).map((e) => (e._id === R(5) ? { ...e, t: plus(c.D, -45) + 'T09:00:00Z' } : e)));
      await buy(c, c.s.jar(), one(4));
      c.eq('เวลารับมาก่อนรหัส: R05 ที่รับก่อนถูกตัดก่อน', cuts(orders(await c.s.db.events())[0]).map((x) => [x[0], x[2]]), [[5, 3], [3, 1]]);
    },
  },

  T05: {
    shard: 'ui', title: 'ของไม่พอ',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D)]);
      const g = c.s.jar(), before = ledger(await c.s.db.events());
      await refused(c, 'สั่ง 13 จากพร้อมขาย 12', () => buy(c, g, one(13)), SKU);
      await refused(c, 'สั่ง 2 ร่วมกับ MED-02 ที่มีไม่พอ', () => buy(c, g, [line(SKU, 2), line('MED-02', 2, 2000, 'วิตามินซี')]), 'MED-02');
      await refused(c, 'SKU ซ้ำสองบรรทัดรวมเกินของ', () => buy(c, g, [line(SKU, 7), line(SKU, 6)]), SKU);
      c.eq('ยอดทุก SKU คงเดิม', ledger(await c.s.db.events()), before);
      const p = await c.page(390, 844);
      await add(p, 13);
      await checkout(p);
      c.ok('หน้าจอแจ้ง SKU ที่ต้องแก้', p.alerts.some((a) => a.includes(SKU)), p.alerts.join(' | '));
      c.eq('ตะกร้ายังอยู่', await p.cart(), [13]);
      c.eq('ยังไม่มี order', orders(await c.s.db.events()).length, 0);
      await p.click('-', [SKU]);
      await checkout(p);
      c.eq('แก้เป็น 12 แล้วสั่งได้', orders(await c.s.db.events()).map((o) => lines(o)[0].qty), [12]);
      c.ok('ของหมดแล้วกดเพิ่มไม่ได้', (await p.rows(SKU, 'หมด')).length === 1 && (await p.buttons('+', [SKU])) === 0, (await p.rows(SKU)).join(' | '));
      await p.shot(c.file('sold-out.jpg'));
      await p.close();
    },
  },

  T06: {
    shard: 'ui', title: 'ราคาเปลี่ยนระหว่างมีตะกร้า',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(1));
      const old = orders(await c.s.db.events())[0];
      const g = await c.page(1024, 768);
      await add(g, 7);
      const k = await c.page(1440, 900, 'stock1');
      await k.form('product', [SKU, NAME, 'กล่อง', '13.00', '5', OPEN.yes]);
      const pe = (await c.s.db.events()).filter((e) => e.o === OP.product);
      c.eq('ราคาใหม่บันทึกจากฟอร์ม', args(pe.at(-1)), [SKU, NAME, 'กล่อง', '13.00', '5', OPEN.yes]);
      const n = (await c.s.db.events()).length;
      await checkout(g);
      c.ok('แจ้งรายการที่ราคาเปลี่ยน', g.alerts.length === 1 && g.alerts[0].includes(SKU), g.alerts.join(' | '));
      c.eq('ยังไม่ตัดของ', (await c.s.db.events()).length, n);
      c.ok('แสดงราคาและยอดใหม่ 91.00 ตะกร้ายังอยู่', (await g.text()).includes('รวม 91.00') && (await g.cart())[0] === 7, (await g.rows(SKU)).join(' | '));
      await g.shot(c.file('price-changed.jpg'));
      await checkout(g);
      const o = orders(await c.s.db.events());
      c.eq('ยืนยันใหม่ได้บิล 91.00', o.slice(1).map(total), [9100]);
      c.eq('บิลเก่ายังเป็น 12.50', [total(o[0]), lines(o[0])[0].price], [1250, lines(old)[0].price]);
      const a = await c.page(1440, 900, 'admin');
      c.ok('หน้าจอบิลเก่ายัง 12.50', (await a.rows('#' + old._id, '12.50')).length > 0);
      c.ok('audit มีผู้เปลี่ยนราคา', pe.at(-1).w === 'stock1' && (await a.rows('#' + pe.at(-1)._id, 'stock1', '13.00')).length === 1);
      await Promise.all([g.close(), k.close(), a.close()]);
    },
  },

  T07: {
    shard: 'api', title: 'ข้อมูลผิดรูปแบบ',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D, { sku: 'MED-09', name: 'ปิดขาย', price: 1000, open: false, qty: 5 })]);
      const g = c.s.jar();
      for (const q of ['0', '-1', '1.5', '99999999999', '', 'null', '๗', '+7', '007', ' 7', '7 ']) await refused(c, `จำนวน "${q}"`, () => buy(c, g, one(q)));
      await refused(c, 'SKU ปิดขาย', () => buy(c, g, [line('MED-09', 1, 1000, 'ปิดขาย')]), 'MED-09');
      c.eq('สินค้าปิดขาย: ยอดจริง 5 พร้อมขาย 0 และลูกค้าไม่เห็น', [real(await c.s.state(c.stock), 'MED-09'), available(await c.s.state(c.stock), 'MED-09'), (await c.s.state(g)).raw.includes('MED-09')], [5, 0, false]);
      await refused(c, 'SKU ไม่มีจริง', () => buy(c, g, [line('NOPE', 1, 1)]));
      await refused(c, 'ตะกร้าว่าง', () => buy(c, g, []));
      await refused(c, 'แก้ราคาเป็น 0.01', () => buy(c, g, one(1, 1)), SKU);
      await refused(c, 'แก้ชื่อสินค้าในคำขอ', () => buy(c, g, [line(SKU, 1, 1250, 'ของแถม')]), SKU);
      const before = (await c.s.db.events()).length, r = await buy(c, g, [line(SKU, 1), 'total, 0.01']), added = orders(await c.s.db.events());
      c.ok('ใส่ยอดรวมปลอมมาเอง: ถูกปฏิเสธหรือไม่มีผลต่อราคา', (r.status >= 400 && added.length === 0) || total(added[0]) === 1250, `HTTP ${r.status} เหตุการณ์ ${before}→${(await c.s.db.events()).length}`);
      await refused(c, 'ไม่มีชื่อ', () => c.s.api(g, 'place', ['', '0812345678', line(SKU, 1)]));
      await refused(c, 'ชื่อมีแต่ช่องว่าง', () => c.s.api(g, 'place', [' ', '0812345678', line(SKU, 1)]));
      await refused(c, 'ไม่มีเบอร์', () => c.s.api(g, 'place', ['ก', '', line(SKU, 1)]));
      await refused(c, 'ไม่มี key', () => buy(c, g, one(1), '', { key: '' }));
      for (const b of ['', '{', '\n\n\n\n', 'k']) await refused(c, `body ${JSON.stringify(b)}`, () => c.s.api(g, 'place', b));
      const PR = ['MED-03', 'ก', 'ข', '1.00', '0', OPEN.yes], RC = ['MED-01/N', plus(c.D, 30), '1', '1.00'];
      const put = (a, i, x) => (x === undefined ? a.slice(0, i) : a.map((y, j) => (j === i ? x : y)));
      for (const [i, x] of [[3, '0.00'], [3, '00.00'], [3, '-5.00'], [3, '1.505'], [3, '1'], [3, '๑.๐๐'], [4, '-1'], [4, 'x'], [4, '๕'], [0, 'มี ช่องว่าง'], [0, '<b>'], [0, "a'b"], [1, ''], [2, ''], [5, undefined]]) await refused(c, `สินค้าช่อง ${i}=${JSON.stringify(x)}`, () => c.s.api(c.stock, 'product', put(PR, i, x)));
      for (const [i, x] of [[2, '0'], [2, '-1'], [2, '2.5'], [2, 'x'], [3, '-1.00'], [3, 'x'], [1, c.D], [1, plus(c.D, -1)], [1, '2027-02-30'], [1, 'zzzz'], [0, 'NOPE/A'], [0, 'MED-01'], [0, 'MED-01/'], [0, 'MED-01/A B'], [3, undefined]]) await refused(c, `รับเข้าช่อง ${i}=${JSON.stringify(x)}`, () => c.s.api(c.stock, 'receive', put(RC, i, x)));
      c.eq('ยอดสุดท้ายไม่เปลี่ยนจากคำขอผิด', available(await c.s.state(c.stock)), 12 - added.reduce((a, o) => a + lines(o)[0].qty, 0));
      c.ok('ระบบยังอ่านข้อมูลได้ทุกบทบาทหลังคำขอผิด', (await Promise.all([g, c.stock, c.sales, c.admin].map((j) => c.s.state(j)))).every((x) => x.e.length));
    },
  },

  T08: {
    shard: 'api', title: 'กดซ้ำพร้อมกัน 5 ครั้ง',
    async run(c) {
      const rounds = [];
      for (const i of range(10)) {
        await c.reset(standard(c.D));
        const g = c.s.jar();
        await c.s.state(g);
        const rs = await Promise.all(range(5).map(() => buy(c, { ...g }, one(7), 'same')));
        const again = [await buy(c, g, one(7), 'same'), await buy(c, g, one(7), 'same')];
        const ev = await c.s.db.events(), all = [...rs, ...again];
        const changed = await buy(c, g, one(6), 'same'), end = await c.s.db.events();
        rounds.push({ status: uniq(all.map((r) => r.status)), id: uniq(all.map((r) => r.text)).length, orders: orders(end).length, cut: 12 - available(await c.s.state(c.stock)), changed: changed.status >= 400 && end.length === ev.length });
        if (i === 9) {
          c.eq('คำตอบคือเลข order จริง', rs[0].text, String(orders(end)[0]._id));
          const other = c.s.jar(), r = await buy(c, other, one(1), 'same');
          c.ok('ผู้ซื้อคนอื่นใช้ key เดียวกันได้บิลของตัวเอง', r.ok && r.text !== rs[0].text, `HTTP ${r.status} เลข ${r.text}`);
        }
      }
      c.eq('10 รอบ: ตอบ 200 เลขเดิม บิลเดียว ตัด 7 และเปลี่ยนจำนวนถูกปฏิเสธ', rounds, range(10).map(() => ({ status: [200], id: 1, orders: 1, cut: 7, changed: true })));
      await balanced(c);
    },
  },

  T09: {
    shard: 'api', title: 'ลูกค้า 20 คนแย่งของ 12',
    async run(c) {
      const rounds = [], jars = range(20).map(() => c.s.jar());
      await Promise.all(jars.map((j) => c.s.state(j)));
      c.eq('20 session ไม่ซ้ำกัน', uniq(jars.map((j) => j.cookie)).length, 20);
      for (const _ of range(10)) {
        await c.reset(standard(c.D));
        const rs = await Promise.all(jars.map((j, i) => buy(c, j, one(1), 'k' + i)));
        const ev = await c.s.db.events(), l = ledger(ev), bad = rs.filter((r) => !r.ok);
        rounds.push([rs.length - bad.length, bad.length, bad.every((r) => r.status < 500 && r.text.includes(SKU)), orders(ev).length, available(await c.s.state(c.stock)), sum(l), Math.min(...Object.values(l)) >= 0, uniq(ev.map((e) => e._id)).length === ev.length, uniq(orders(ev).map((e) => e.w)).length]);
      }
      c.eq('10 รอบ: สำเร็จ 12, ไม่พอ 8, บิล 12 จากผู้ซื้อ 12 คน, พร้อมขาย 0, ยอดจริง 14, ไม่ติดลบ', rounds, range(10).map(() => [12, 8, true, 12, 0, 14, true, true, 12]));
      await balanced(c);
    },
  },

  T10: {
    shard: 'time', title: 'ล้มกลางการเขียน',
    async run(c) {
      await c.reset(standard(c.D));
      const g = c.s.jar(), before = await c.s.db.events();
      await c.s.state(g);
      const point = (mode) => c.s.db.cmd({ configureFailPoint: 'hangAfterCollectionInserts', mode, data: { collectionNS: 'a.a' } }, 'admin');
      const hung = async () => { for (const _ of range(50)) { if ((await c.s.logs('d')).split('\n').some((l) => l.includes('"id":20289') && !c.seen.has(l) && c.seen.add(l))) return true; await sleep(100); } return false; };
      await point('alwaysOn');
      const call = buy(c, g, one(7), 'crash').catch((e) => ({ status: 0, text: String(e) }));
      c.ok('log ของ MongoDB ยืนยันว่า insert เริ่มแล้วแต่ยังไม่ commit', await hung(), 'hangAfterCollectionInserts (id 20289)');
      await c.s.killDb();
      const r = await call;
      c.ok('คำขอที่ล้มไม่ตอบว่าสำเร็จและไม่มีรายละเอียดภายใน', !(r.status >= 200 && r.status < 300) && !/exception|mongo|at /i.test(r.text), `HTTP ${r.status} ${r.text}`);
      c.eq('อ่าน DB ใหม่: ไม่มีข้อมูลขายค้าง', await c.s.db.events(), before);
      c.eq('พร้อมขายยัง 12', available(await c.s.state(c.stock)), 12);
      const again = [await buy(c, g, one(7), 'crash'), await buy(c, g, one(7), 'crash')];
      c.eq('ลองคำขอเดิมอีกสองครั้งได้บิลเดียว', [again.map((x) => x.status), uniq(again.map((x) => x.text)).length, orders(await c.s.db.events()).length], [[200, 200], 1, 1]);
      await c.reset(standard(c.D));
      await point('alwaysOn');
      const cut = new AbortController(), lost = buy(c, g, one(7), 'lost', { signal: cut.signal }).catch(() => 'หลุด');
      await hung();
      cut.abort();
      c.eq('ลูกค้าหลุดก่อนได้คำตอบ', await lost, 'หลุด');
      await point('off');
      const after = await buy(c, g, one(7), 'lost');
      c.eq('คำตอบหายแต่บันทึกแล้ว: ส่งซ้ำได้บิลเดิมใบเดียว', [after.status, orders(await c.s.db.events()).length], [200, 1]);
      await balanced(c);
    },
  },

  T11: {
    shard: 'ui', title: 'ยกเลิกแล้วคืนครั้งรับเดิม',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(7));
      const o = orders(await c.s.db.events())[0], id = String(o._id), p = await c.page(390, 844, 'sales1');
      await p.fill('ค้นหา', '#' + id);
      c.ok('Sales ค้นด้วยเลข order เห็นรายละเอียดและล็อต', (await p.rows('#' + id, 'PLACED', '87.50', 'MED-01/A', 'MED-01/B', 'ลูกค้าทดสอบ')).length === 1, (await p.rows('#' + id)).join(' | '));
      await p.form('cancel', [id, 'ลูกค้าเปลี่ยนใจ']);
      const ev = await c.s.db.events(), x = ev.at(-1);
      c.eq('เหตุการณ์ยกเลิกมีผู้ทำและเหตุผล', [opOf(x), x.w, args(x)], ['cancel', 'sales1', [id, 'ลูกค้าเปลี่ยนใจ']]);
      const L = ledger(ev);
      c.eq('R03=5 R04=4 R05=3', [L[3], L[4], L[5]], [5, 4, 3]);
      c.eq('พร้อมขาย 12', available(await c.s.state(c.stock)), 12);
      await refused(c, 'ยกเลิกซ้ำครั้งที่สอง', () => c.s.api(c.sales, 'cancel', [id, 'ซ้ำ']));
      await refused(c, 'ยกเลิกแล้วส่งมอบไม่ได้', () => c.s.api(c.sales, 'deliver', [id]));
      c.eq('ไม่มีการคืนซ้ำ', ledger(await c.s.db.events()), L);
      c.eq('ข้อมูลการตัดเดิมยังอยู่', cuts((await c.s.db.events()).find((e) => e._id === o._id)), cuts(o));
      await p.reload();
      await p.fill('ค้นหา', '');
      c.ok('หน้าจอแสดง CANCELLED เหตุผล และผู้ทำ', (await p.rows('#' + id, 'CANCELLED', '87.50')).length === 1 && (await p.rows('sales1', 'CANCELLED', id, 'ลูกค้าเปลี่ยนใจ')).length === 1, (await p.rows('CANCELLED')).join(' | '));
      await p.shot(c.file('cancelled-mobile.jpg'));
      await buy(c, c.s.jar(), one(1));
      const left = String(orders(await c.s.db.events()).at(-1)._id);
      for (const why of ['', ' ']) await refused(c, `ยกเลิกโดยเหตุผลเป็น "${why}"`, () => c.s.api(c.sales, 'cancel', [left, why]));
      await refused(c, 'ยกเลิกโดยไม่ส่งเหตุผล', () => c.s.api(c.sales, 'cancel', [left]));
      await p.close();
      await balanced(c);
    },
  },

  T12: {
    shard: 'ui', title: 'กักล็อตก่อนส่งมอบ',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(7));
      const id = String(orders(await c.s.db.events())[0]._id), k = await c.page(1440, 900, 'stock1');
      await k.form('hold', ['MED-01/A', HOLD.on, 'พบรอยรั่ว']);
      const h = (await c.s.db.events()).at(-1);
      c.eq('บันทึกผู้กักและเหตุผล', [opOf(h), h.w, args(h)], ['hold', 'stock1', ['MED-01/A', HOLD.on, 'พบรอยรั่ว']]);
      c.ok('A ถูกกักทั้งสองครั้งรับ', (await k.rows('#' + R(3), HOLD.on)).length === 1 && (await k.rows('#' + R(5), HOLD.on)).length === 1);
      const s = await c.page(1024, 768, 'sales1');
      await s.form('deliver', [id]);
      c.ok('ส่งมอบถูกปฏิเสธพร้อมข้อความ', s.alerts.length === 1, s.alerts.join(' | '));
      c.eq('ไม่มีเหตุการณ์ส่งมอบ', (await c.s.db.events()).filter((e) => opOf(e) === 'deliver').length, 0);
      await s.form('cancel', [id, 'ล็อตถูกกัก']);
      c.eq('ยอดจริง 26 พร้อมขาย 4', [sum(ledger(await c.s.db.events())), available(await c.s.state(c.stock))], [26, 4]);
      await c.s.api(c.stock, 'receive', ['MED-01/A', plus(c.D, 180), '2', '9.00']);
      c.eq('รับล็อตที่ถูกกักเพิ่ม ยังขายไม่ได้', available(await c.s.state(c.stock)), 4);
      await refused(c, 'กักล็อตที่ไม่มีจริง', () => c.s.api(c.stock, 'hold', ['MED-01/NOPE', HOLD.on, 'พิมพ์ผิด']));
      await refused(c, 'กักโดยไม่มีเหตุผล', () => c.s.api(c.stock, 'hold', ['MED-01/A', HOLD.on, '']));
      await k.reload();
      await k.form('hold', ['MED-01/A', HOLD.off, 'ตรวจแล้วปกติ']);
      c.eq('ปลดกักแล้วขายได้ทุกครั้งรับของล็อต', available(await c.s.state(c.stock)), 14);
      await Promise.all([k.close(), s.close()]);
      await balanced(c);
    },
  },

  T13: {
    shard: 'time', title: 'ล็อตหมดอายุตามเวลาระบบ',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(7));
      const o = orders(await c.s.db.events())[0], id = String(o._id), B = plus(c.D, 10);
      await c.s.clock(plus(c.D, 9) + 'T23:59:50');
      c.eq('23:59:50 ของ D+9 B ยังขายได้', available(await c.s.state(c.stock)), 5);
      const t = await c.s.clock(B + 'T00:00:00');
      c.ok('นาฬิกาแอปอยู่ที่ D+10 หลังเที่ยงคืน', t.startsWith(B + 'T00:00'), t);
      c.eq('B หมดอายุทันที เหลือขาย 3', available(await c.s.state(c.stock)), 3);
      await refused(c, 'ส่งมอบไม่ได้', () => c.s.api(c.sales, 'deliver', [id]));
      await c.s.api(c.sales, 'cancel', [id, 'ล็อตหมดอายุ']);
      const L = ledger(await c.s.db.events());
      c.eq('คืนครบ แต่พร้อมขาย 8 เฉพาะ A', [L[3], L[4], L[5], available(await c.s.state(c.stock))], [5, 4, 3, 8]);
      const p = await c.page(1440, 900, 'stock1');
      c.ok('หน้าจอใช้เวลา server: B ขึ้นหมดอายุ', (await p.rows('#' + R(4), 'MED-01/B', 'หมดอายุ')).length === 1, (await p.rows('#' + R(4))).join(' | '));
      await p.shot(c.file('expired.jpg'));
      await p.close();
      await c.s.clock();
      await balanced(c);
    },
  },

  T14: {
    shard: 'api', title: 'ส่งมอบชนยกเลิก',
    async run(c) {
      const rounds = [], seen = {};
      for (const i of range(12)) {
        await c.reset(standard(c.D));
        await buy(c, c.s.jar(), one(7));
        const o = orders(await c.s.db.events())[0], id = String(o._id);
        const a = () => c.s.api({ ...c.sales }, 'deliver', [id]), b = () => c.s.api({ ...c.sales2 }, 'cancel', [id, 'ชนกัน']);
        const [x, y] = i % 2 ? await Promise.all([a(), b()]) : (await Promise.all([b(), a()])).reverse();
        const ev = await c.s.db.events(), st = status(await c.s.state(c.admin), o._id);
        seen[st] = (seen[st] || 0) + 1;
        rounds.push(x.ok !== y.ok && ev.filter((e) => ['deliver', 'cancel'].includes(opOf(e))).length === 1 && st === (x.ok ? 'COMPLETED' : 'CANCELLED') && sum(ledger(ev)) === (x.ok ? 19 : 26));
      }
      c.eq('12 รอบ: ชนะทางเดียว ยอดสต็อกตรงกับผล', rounds, range(12).map(() => true));
      c.ok('ผลแต่ละรอบ', true, JSON.stringify(seen));
      await balanced(c);
    },
  },

  T15: {
    shard: 'api', title: 'สิทธิ์และข้อมูลรั่ว',
    async run(c) {
      await c.reset(standard(c.D));
      const g = c.s.jar(), g2 = c.s.jar();
      await buy(c, g, one(2));
      const o = orders(await c.s.db.events())[0], i = String(o._id);
      const a1 = { product: [SKU, 'ก', 'ข', '1.00', '0', OPEN.yes], receive: ['MED-01/A', plus(c.D, 180), '1', '1.00'], adjust: [String(R(3)), '1', 'ก'], hold: ['MED-01/A', HOLD.on, 'ก'], staff: ['stock1', 'x', ROLES.A], deliver: [i], cancel: [i, 'ก'] };
      const deny = { Guest: [g2, Object.keys(a1)], Sales: [c.sales, ['product', 'receive', 'adjust', 'hold', 'staff']], Stock: [c.stock, ['staff', 'deliver', 'cancel']] };
      for (const [who, [jar, ops]] of Object.entries(deny)) for (const op of ops) await refused(c, `${who} เรียก ${op}`, () => c.s.api(jar, op, a1[op]));
      const odd = [a1.staff, a1.cancel, a1.product, ['ก', '08', line(SKU, 1)]];
      for (const m of ['PL', 'GETA', 'S', 'X', 'Aa', '-', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'A', 'a', 'l', 't', 'o', 'c', 'k']) for (const [n, b] of odd.entries()) if (n < 1 || /^[A-Z-]/.test(m)) await refused(c, `Guest ใช้ method ${m} แบบที่ ${n}`, () => c.s.api(g2, m, b));
      for (const m of ['POST', 'PUT', 'DELETE', 'Sales', 'ale', 'dm', ' '.trim() || 'Stock']) await refused(c, `Admin ใช้ method ${m}`, () => c.s.api(c.admin, m, a1.cancel));
      const [a, b, s, k, ad] = await Promise.all([g, g2, c.sales, c.stock, c.admin].map((j) => c.s.state(j)));
      c.eq('Guest อื่นไม่เห็นใบยืนยัน', b.e.map(opOf), ['product']);
      c.eq('เจ้าของเห็นใบของตัวเอง', a.e.map((e) => e._id), [P, o._id]);
      const leak = (r, re) => r.raw.match(re)?.[0] || null;
      c.eq('Guest ไม่มีต้นทุน ล็อต ยอดคงเหลือจริง หรือชื่อพนักงาน', [a, b].map((x) => leak(x, /MED-01\/|stock1|sales1|admin|6\.00|7\.00|: 24\b/)), [null, null]);
      c.eq('Sales ไม่เห็นต้นทุนและบัญชีพนักงาน', [leak(s, /6\.00|7\.00|5\.50/), s.e.filter((e) => !['product', 'place', 'deliver', 'cancel'].includes(opOf(e))).length], [null, 0]);
      const so = s.e.find((e) => e._id === o._id);
      c.ok('Sales เห็นล็อตที่จัดให้และลูกค้า', so.m.length === 1 && so.m[0].includes('MED-01/A') && customer(so).name === 'ลูกค้าทดสอบ', JSON.stringify(so));
      c.eq('Stock ไม่เห็นลูกค้าและบัญชีพนักงาน', [leak(k, /ลูกค้าทดสอบ|0812345678/), k.e.filter((e) => opOf(e) === 'staff').length], [null, 0]);
      const hashes = (await c.s.db.events()).filter((e) => opOf(e) === 'staff').map(secret);
      c.ok('ไม่มีแฮชรหัสผ่านในคำตอบใดเลย', hashes.length >= 4 && hashes.every((h) => h.length > 60) && [a, b, s, k, ad].every((r) => hashes.every((h) => !r.raw.includes(h.slice(1, 40)))));
      const secrets = [...Object.values(c.s.passwords), c.admin.cookie.split('=')[1], g.cookie.split('=')[1]], all = JSON.stringify(await c.s.db.events());
      c.ok('DB ไม่มีรหัสผ่านจริงหรือ session token', secrets.every((x) => !all.includes(x)));
      const evil = http.createServer((q, r) => r.setHeader('content-type', 'text/html').end('<h1>evil</h1>')).listen(0, '127.0.0.1');
      await new Promise((r) => evil.once('listening', r));
      const p = await c.page(1024, 768, 'admin'), n = (await c.s.db.events()).length;
      c.ok('ก่อนลองโจมตี เบราว์เซอร์นี้ login เป็น Admin อยู่จริง', (await p.has('staff')) === 1);
      await p.goto(`http://127.0.0.1:${evil.address().port}/`);
      const tries = await p.eval(async (u, b, m) => {
        const t = async (o) => { try { const r = await fetch(u, { credentials: 'include', body: b, ...o }); return 'ถึง ' + r.type + r.status; } catch { return 'ถูกบล็อก'; } };
        const f = document.createElement('form'), i = document.createElement('iframe'); i.name = 'z'; document.body.append(i, f); f.method = 'post'; f.enctype = 'text/plain'; f.action = u; f.target = 'z'; f.innerHTML = '<input name=k value=v>'; f.submit();
        const out = [await t({ method: m }), await t({ method: 'PUT' }), await t({ method: 'POST', mode: 'no-cors' })];
        await new Promise((r) => setTimeout(r, 300));
        return out;
      }, c.s.url, ['evil', ...a1.cancel].join('\n'), OP.cancel);
      c.ok('เว็บต้นทางอื่นใน Chrome จริงสั่งแทน Admin ไม่ได้', tries[0] === 'ถูกบล็อก' && tries[1] === 'ถูกบล็อก' && (await c.s.db.events()).length === n, tries.join(', '));
      evil.close();
      await p.close();
      c.eq('ยอดไม่เปลี่ยนจากคำขอที่ถูกปฏิเสธ', available(await c.s.state(c.stock)), 10);
    },
  },

  T16: {
    shard: 'ui', title: 'บทบาท ระงับ และ logout',
    async run(c) {
      await c.reset(standard(c.D));
      const a = await c.page(1440, 900, 'admin'), pw = 'pw-' + Math.random();
      c.s.passwords.temp1 = pw;
      await a.form('staff', ['temp1', pw, ROLES.S]);
      c.eq('Admin สร้างบัญชีผ่านหน้าจอ', args((await c.s.db.events()).at(-1)).at(-1), ROLES.S);
      const j = await c.s.login('temp1');
      c.eq('บทบาทเริ่มเป็น Sales', (await c.s.state(j)).r, 'S');
      await a.form('staff', ['temp1', pw + '2', ROLES.K]);
      c.eq('คำขอถัดไปของ session เดิมเป็น Stock ทันที', (await c.s.state(j)).r, 'K');
      await buy(c, c.s.jar(), one(1));
      const o = orders(await c.s.db.events())[0]._id;
      await refused(c, 'สิทธิ์ Sales เดิมใช้ไม่ได้', () => c.s.api(j, 'deliver', [String(o)]));
      await a.form('staff', ['temp1', pw + '3', ROLES.X]);
      const off = await c.s.state(j);
      c.ok('ระงับแล้ว session เดิมไม่มีสิทธิ์หลังบ้านและไม่เห็นข้อมูล', !['A', 'S', 'K'].includes(off.r) && off.e.every((e) => opOf(e) === 'product') && !/stock1|MED-01\//.test(off.raw), `r=${off.r} ${off.e.length} แถว`);
      await refused(c, 'ระงับแล้วรับเข้าไม่ได้', () => c.s.api(j, 'receive', ['MED-01/A', plus(c.D, 180), '1', '1.00']));
      const x = await refused(c, 'ระงับแล้ว login ด้วยรหัสเดิมไม่ได้', () => c.s.api(c.s.jar(), 'login', ['temp1', pw]));
      const w = await refused(c, 'รหัสผิด', () => c.s.api(c.s.jar(), 'login', ['admin', 'ผิด'])), u = await refused(c, 'ไม่มีบัญชีนี้', () => c.s.api(c.s.jar(), 'login', ['nobody', 'ผิด']));
      c.eq('ข้อความผิดพลาดเหมือนกันทุกกรณี', uniq([x, w, u].map((r) => r.status + r.text)).length, 1);
      const log = (await c.s.db.events()).filter((e) => opOf(e) === 'staff' && args(e)[0] === 'temp1');
      c.eq('audit มีผู้ทำและบทบาทครบ', log.map((e) => [e.w, args(e).at(-1)]), [['admin', ROLES.S], ['admin', ROLES.K], ['admin', ROLES.X]]);
      const t = await a.text();
      c.ok('หน้าจอ audit แสดงการเปลี่ยนบทบาท ไม่แสดงรหัสหรือแฮช', (await a.rows('พนักงาน', 'temp1')).length === 3 && !t.includes(secret(log[0]).slice(1, 40)) && !t.includes(pw));
      c.ok('DB ไม่มีรหัสผ่านที่พิมพ์', !JSON.stringify(log).includes(pw));
      await a.shot(c.file('staff.jpg'));
      const s = await c.page(1024, 768, 'sales1'), old = await s.send('Network.getCookies');
      const jar = { cookie: old.cookies.map((k) => `${k.name}=${k.value}`).join('; ') };
      c.eq('cookie ของ session เป็น HttpOnly และ SameSite', old.cookies.map((k) => [k.httpOnly, k.sameSite]), [[true, 'Lax']]);
      c.eq('ก่อน logout ใช้ได้', (await c.s.state({ ...jar })).r, 'S');
      await s.logout();
      c.eq('หลัง logout session เดิมใช้ไม่ได้', (await c.s.state({ ...jar })).r, 'G');
      c.eq('หน้าจอหลังบ้านหายไป', [await s.has('deliver'), await s.has('login'), s.alerts], [0, 1, []]);
      const fix = c.s.jar();
      await c.s.state(fix);
      const pre = fix.cookie;
      await c.s.api(fix, 'login', ['sales1', c.s.passwords.sales1]);
      c.ok('login แล้วได้ session id ใหม่', pre !== fix.cookie && (await c.s.state({ cookie: pre })).r === 'G' && (await c.s.state(fix)).r === 'S');
      await Promise.all([a.close(), s.close()]);
    },
  },

  T17: {
    shard: 'ui', title: 'รับเข้าขัดกันและปรับยอด',
    async run(c) {
      await c.reset(standard(c.D));
      const r3 = String(R(3));
      await refused(c, 'ล็อต A วันหมดอายุขัดกัน', () => c.s.api(c.stock, 'receive', ['MED-01/A', plus(c.D, 181), '1', '1.00']));
      await refused(c, 'ปรับ R03 −6 จนติดลบ', () => c.s.api(c.stock, 'adjust', [r3, '-6', 'นับผิด']));
      await refused(c, 'ปรับโดยไม่มีเหตุผล', () => c.s.api(c.stock, 'adjust', [r3, '-1', '']));
      await refused(c, 'ปรับโดยไม่ส่งเหตุผล', () => c.s.api(c.stock, 'adjust', [r3, '-1']));
      for (const id of ['999', '-1', String(P), String(R(6)), '0']) await refused(c, `ปรับครั้งรับที่ไม่มีจริง #${id}`, () => c.s.api(c.stock, 'adjust', [id, '1', 'ก']));
      const k = await c.page(390, 844, 'stock1');
      await k.form('adjust', [r3, '-2', 'กล่องชำรุด']);
      const e = (await c.s.db.events()).at(-1);
      c.eq('บันทึกผู้ทำ เหตุผล และจำนวนมีเครื่องหมาย', [opOf(e), e.w, args(e), cuts(e)], ['adjust', 'stock1', [r3, '-2', 'กล่องชำรุด'], [[3, 'MED-01/A', 2, 600]]]);
      await k.fill('ค้นหา', '#' + r3);
      c.ok('ประวัติแสดงรับ +5 ยอด 5 และปรับ -2 ยอด 3', (await k.rows('stock1', 'รับ', 'MED-01/A', '5')).length === 1 && (await k.rows('stock1', 'ปรับ', '-2', '3', 'กล่องชำรุด')).length === 1, (await k.rows('stock1')).join(' | '));
      await k.shot(c.file('history-mobile.jpg'));
      c.ok('มือถือไม่ล้นแนวนอน', (await k.overflow()) <= 0, `${await k.overflow()}px`);
      await k.fill('ค้นหา', '');
      await k.form('receive', ['MED-01/A', plus(c.D, 180), '4', '6.25']);
      const r = (await c.s.db.events()).at(-1);
      c.eq('รับล็อตเดิมผ่านฟอร์ม แยกครั้งรับและต้นทุน 6.25', [opOf(r), args(r), moves(r)[0].r === r._id], ['receive', ['MED-01/A', plus(c.D, 180), '4', '6.25'], true]);
      await k.form('product', ['MED-07', 'ยาธาตุ, <b>"น้ำขาว"</b>', 'ขวด', '45.29', '3', OPEN.yes]);
      c.ok('เพิ่มสินค้าผ่านฟอร์ม ราคา 45.29', args((await c.s.db.events()).at(-1)).includes('45.29'), JSON.stringify(args((await c.s.db.events()).at(-1))));
      c.ok('ชื่อที่มี HTML แสดงเป็นข้อความ', (await k.text()).includes('<b>"น้ำขาว"</b>'));
      await c.s.api(c.stock, 'receive', ['MED-07/1', plus(c.D, 180), '9', '1.00']);
      const g = await c.page(390, 844);
      await add(g, 3, 'MED-07');
      await checkout(g);
      c.eq('ซื้อสินค้าที่ชื่อมีจุลภาคและ HTML ได้ 3 × 45.29 = 135.87', [orders(await c.s.db.events()).map(total), g.alerts, (await g.text()).includes('135.87')], [[13587], [], true]);
      c.eq('ไม่มี error ใน console', [...k.errors, ...g.errors], []);
      await Promise.all([k.close(), g.close()]);
      await balanced(c);
    },
  },

  T18: {
    shard: 'time', title: 'ยอดขายข้ามวันและ restart',
    async run(c) {
      await c.reset(standard(c.D));
      for (const q of [1, 2, 3]) await buy(c, c.s.jar(), one(q));
      const [o1, o2, o3] = orders(await c.s.db.events()), next = plus(c.D, 1);
      await c.s.clock(next + 'T10:00:00');
      await c.s.api(c.sales, 'deliver', [String(o1._id)]);
      await c.s.api(c.sales, 'cancel', [String(o2._id), 'ไม่มารับ']);
      const look = async () => {
        const jar = await c.s.login('admin'), st = await c.s.state(jar), p = await c.page(1440, 900, 'admin');
        const bills = async (day) => { await p.fill('ค้นหา', day); return (await p.text()).match(/\d+ บิล [\d.]+/)?.[0]; };
        const zero = await bills(c.D), one = await bills(next);
        await p.shot(c.file('sales-report.jpg'));
        await p.close();
        return { status: [o1, o2, o3].map((o) => status(st, o._id)), v: available(st), ledger: ledger(await c.s.db.events()), zero, one };
      };
      const want = { status: ['COMPLETED', 'CANCELLED', 'PLACED'], v: 8, ledger: { 1: 8, 2: 6, 3: 2, 4: 3, 5: 3 }, zero: '0 บิล 0.00', one: '1 บิล 12.50' };
      c.eq('วันสั่ง 0 บิล วันถัดไป 1 บิล 12.50 สถานะและยอดคลังถูก', await look(), want);
      await c.s.restart();
      c.eq('หลัง restart แอปและ MongoDB ได้ผลเดิม', await look(), want);
      await c.s.clock();
    },
  },

  X01: {
    shard: 'ui', title: 'หน้าจอทุกขนาดและ XSS',
    async run(c) {
      const evil = '<img src=x onerror=alert(1)>"\'';
      await c.reset(standard(c.D));
      await c.s.api(c.stock, 'product', ['MED-02', evil, evil, '9.99', '5', OPEN.yes]);
      await c.s.api(c.stock, 'receive', ['MED-02/Z', plus(c.D, 200), '5', '1.00']);
      await c.s.api(c.stock, 'hold', ['MED-01/A', HOLD.on, evil + '</script><script>alert(2)</script>']);
      const g = await c.page(360, 740);
      await add(g, 1, 'MED-02');
      await checkout(g, evil, evil);
      c.ok('สั่งซื้อด้วยชื่อที่มี HTML ได้', orders(await c.s.db.events()).length === 1, g.alerts.join(' | '));
      await c.s.api(c.sales, 'cancel', [String(orders(await c.s.db.events())[0]._id), evil]);
      for (const who of ['admin', 'sales1', 'stock1']) {
        const p = await c.page(1440, 900, who);
        c.ok(`${who}: HTML แสดงเป็นข้อความ ไม่มี alert`, p.alerts.length === 0 && (await p.eval(() => document.querySelectorAll('img').length)) === 0 && (await p.text()).includes('<img src=x'), p.alerts.join());
        for (const [w, h] of [[1024, 768], [390, 844], [360, 740]]) {
          await p.size(w, h);
          await p.idle();
          const over = await p.overflow();
          c.ok(`${who} ${w}px ไม่ล้นแนวนอน`, over <= 0, `${over}px`);
        }
        await p.shot(c.file(`${who}-360.jpg`));
        c.eq(`${who}: ไม่มี error ใน console`, p.errors, []);
        await p.close();
      }
      await g.reload();
      c.ok('ลูกค้า 360px ไม่ล้นแนวนอน ไม่มี alert', (await g.overflow()) <= 0 && g.alerts.length === 0, `${await g.overflow()}px ${g.alerts}`);
      await g.shot(c.file('guest-360.jpg'));
      await g.close();
    },
  },
};
