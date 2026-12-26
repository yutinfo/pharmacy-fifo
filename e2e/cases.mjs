import http from 'node:http';
import { args, available, balances, bill, cartOf, claim, customer, encodeForm, FAIL, FIRST, FLAG, HOLD, hold, LABEL, line, lines, moves, OP, OPEN, opOf, OVER, pageKey, product, real, REAL_LEAK, receipt, REPORT, report, request, ROLES, secret, SEEN, shown, statedCost, statedTotal, status, stockWord } from './app.mjs';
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
const second = (D, { sku = 'MED-02', name = 'วิตามินซี', price = 2000, min = 1, open = true, qty = 1 } = {}) => [product(R(7), plus(D, -8) + 'T08:00:00', sku, name, price, min, open), receipt(R(8), plus(D, -7) + 'T09:00:00', sku + '/Z', plus(D, 200), qty, 900)];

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

async function refused(c, label, call, ...words) {
  const before = (await c.s.db.events()).length, r = await call(), after = (await c.s.db.events()).length;
  const good = r.status >= 400 && r.status < 500 && after === before && r.text.startsWith(FAIL) && words.every((w) => r.text.includes(w));
  c.ok(label, good, `HTTP ${r.status} "${r.text.slice(0, 90)}" เหตุการณ์ ${before}→${after}`);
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

const checkout = (p, name = 'สมหญิง ใจดี', phone = '0898765432') => p.form('place', [name, phone]);
const goods = async (p, sku = SKU) => (await p.rows(sku)).filter((r) => /^\d/.test(r));
const item = (qty, free, price, sum, sku = SKU, name = NAME) => `${qty} ${stockWord(free)} ${sku} ${name} กล่อง ${price} =${sum}`;
const last = (p) => { const { method, status } = p.docs.at(-1); return [method, status]; };

export const cases = {
  S00: {
    title: 'ข้อมูลตั้งต้นที่ใส่ตรงลง DB ตรงกับที่แอปเขียนเองผ่าน API เมื่อย้อนเวลา',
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
      const shape = ({ id, h, t, ...e }) => ({ ...e, day: t.slice(0, 10) });
      c.eq('เหตุการณ์ที่แอปเขียน = ชุดข้อมูลตั้งต้นทุกช่อง', got.map(shape), want.map(shape));
      c.eq('พร้อมขายจากข้อมูลที่แอปเขียนเอง', available(await c.s.state(k)), 12);
    },
  },

  T01: {
    title: 'ตะกร้า',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D, { qty: 3 })]);
      const n = (await c.s.db.events()).length;
      for (const [label, w, h] of [['เดสก์ท็อป', 1440, 900], ['มือถือ', 390, 844]]) {
        const p = await c.page(w, h);
        await p.search('MED-01');
        c.eq(`${label}: ค้นด้วย SKU`, [(await goods(p)).length, (await goods(p, 'MED-02')).length], [1, 0]);
        await p.search('ตามิน');
        c.eq(`${label}: ค้นด้วยบางส่วนของชื่อ`, [(await goods(p)).length, (await goods(p, 'MED-02')).length], [0, 1]);
        await p.search('');
        c.eq(`${label}: แสดงจำนวนที่เลือก สถานะ SKU ชื่อ หน่วย ราคา และยอดต่อรายการ`, await goods(p), [item(0, 12, '12.50', '0.00')]);
        await p.setQuantity(SKU, 3);
        c.eq(`${label}: เพิ่ม 3`, await p.cart(), [3]);
        await p.arrow(SKU, 4);
        c.eq(`${label}: เพิ่มอีก 4 ด้วยปุ่มเพิ่มของช่องจำนวน รวมเป็นบรรทัดเดียว`, [await p.cart(), (await goods(p)).length], [[7], 1]);
        await p.setQuantity('MED-02', 2);
        c.ok(`${label}: ยอดต่อรายการและยอดรวม 87.50 + 40.00 = 127.50`, (await goods(p))[0] === item(7, 12, '12.50', '87.50') && (await goods(p, 'MED-02'))[0] === item(2, 3, '20.00', '40.00', 'MED-02', 'วิตามินซี') && (await p.total()) === '127.50', (await p.text()).slice(0, 600));
        await p.shot(c.file(`cart-${w}.jpg`));
        await p.reload();
        c.eq(`${label}: รีเฟรชแล้วยังอยู่`, [await p.cart(), last(p)[1]], [[7, 2], 200]);
        await p.goto(c.s.url);
        c.eq(`${label}: เปิดหน้าร้านใหม่ใน session เดิม ตะกร้ายังอยู่`, [await p.cart(), last(p)], [[7, 2], ['GET', 200]]);
        await p.arrow(SKU, 1, 'ArrowDown');
        c.ok(`${label}: ลดเหลือ 6 ยอด 75.00`, (await p.cart())[0] === 6 && (await goods(p))[0] === item(6, 12, '12.50', '75.00'), (await goods(p)).join(' | '));
        await p.setQuantity(SKU, 5);
        c.eq(`${label}: พิมพ์จำนวนแล้วกด Enter ได้ 5 ตามที่พิมพ์`, await p.cart(), [5, 2]);
        await p.setQuantity(SKU, 0);
        await p.setQuantity('MED-02', '');
        c.eq(`${label}: ลบแล้วว่าง (ใส่ 0 หรือลบตัวเลขทิ้ง)`, [await p.cart(), await p.total()], [[], '0.00']);
        c.ok(`${label}: หน้าไม่ล้นแนวนอน`, (await p.overflow()) <= 0, String(await p.overflow()));
        c.eq(`${label}: ไม่มี error ใน console`, p.errors, []);
        await p.close();
      }
      c.eq('สต็อกและเหตุการณ์ใน DB ไม่เปลี่ยน', (await c.s.db.events()).length, n);
    },
  },

  T02: {
    title: 'รายงานก่อนขายและขาย 7',
    async run(c) {
      await c.reset(standard(c.D));
      const k = await c.page(1440, 900, 'stock1'), rec = (n, ...w) => k.rows('#' + R(n), SEEN.receive, ...w);
      c.eq('X หมดอายุ', (await rec(1, 'MED-01/X', `8 8 ${FLAG.expired}`)).length, 1);
      c.eq('Q ถูกกัก', (await rec(2, 'MED-01/Q', `6 6 ${FLAG.held}`)).length, 1);
      c.eq('B ใกล้หมดอายุ', (await rec(4, 'MED-01/B', `4 4 ${FLAG.soon}`)).length, 1);
      c.eq('A ไม่มีป้ายเตือน', [(await rec(3, 'MED-01/A', '5 5')).length, (await rec(5, 'MED-01/A', '3 3')).length, (await Promise.all([FLAG.expired, FLAG.held, FLAG.soon].flatMap((x) => [rec(3, x), rec(5, x)]))).flat().length], [1, 1, 0]);
      const stock = () => goods(k);
      c.ok('ยอดจริง 26 พร้อมขาย 12', (await k.rows(SKU, stockWord(12, 26))).length === 1, (await stock()).join(' | '));
      c.eq('ยังไม่เตือนใกล้หมด', (await k.rows(SKU, stockWord(12, 26, true))).length, 0);
      for (const [word, n] of [[FLAG.expired, [R(1)]], [FLAG.soon, [R(4)]], [FLAG.held, [R(2)]], ['รอผลตรวจคุณภาพ', [R(6)]], ['MED-01/Q', [R(6), R(2)]]]) {
        await k.search(word);
        const found = (await k.rows()).filter((r) => /^#\d/.test(r)).map((r) => +r.match(/\d+/)[0]);
        c.eq(`ค้น ${word} เพื่อดูรายงาน`, [found, (await stock()).length], [n, 0]);
      }
      await k.search('');
      await k.shot(c.file('stock-before.jpg'));
      const g = await c.page(390, 844);
      await g.setQuantity(SKU, 7);
      await checkout(g);
      const ev = await c.s.db.events(), o = orders(ev)[0];
      c.eq('ไม่มีข้อความผิดพลาด', [await g.failed(), g.alerts], [null, []]);
      c.eq('มี order เดียว', orders(ev).length, 1);
      c.eq('ตัด R03×5 และ R04×2', cuts(o), [[3, 'MED-01/A', 5, 600], [4, 'MED-01/B', 2, 700]]);
      c.eq('ต้นทุน 44.00 ทั้งที่คำนวณจากการตัดและที่แอปบันทึก', [cost(o), statedCost(o)], [4400, 4400]);
      c.eq('ยอดบิล 87.50 ทั้งที่คำนวณจากรายการและที่แอปบันทึก', [total(o), statedTotal(o)], [8750, 8750]);
      c.eq('เก็บชื่อและเบอร์ของลูกค้า', customer(o), { name: 'สมหญิง ใจดี', phone: '0898765432' });
      c.ok('ใบยืนยันมีเลข รายการ ยอด และสถานะ', (await g.rows('#' + o._id, '7 ' + SKU, NAME, `${SEEN.place} ${bill(8750)}`)).length === 1, (await g.rows('#' + o._id)).join(' | '));
      c.eq('ตะกร้าถูกล้าง', await g.cart(), []);
      c.eq('หน้าเว็บเลื่อนไปที่ใบยืนยันใหม่และเน้นแถวนั้นแถวเดียว', await g.eval(() => [...document.querySelectorAll(':target')].map((x) => [x.cells[0].innerText.trim(), x.getBoundingClientRect().top < innerHeight])), [['#' + o._id, true]]);
      await g.shot(c.file('receipt-mobile.jpg'));
      await g.reload();
      c.eq('รีเฟรชแล้วยังดูใบยืนยันได้ และไม่ส่งคำสั่งซื้อซ้ำ', [(await g.rows('#' + o._id)).length, last(g), orders(await c.s.db.events()).length], [1, ['GET', 200], 1]);
      await k.reload();
      c.ok('ยอดจริง 19 พร้อมขาย 5 เตือนใกล้หมด', (await k.rows(SKU, stockWord(5, 19, true))).length === 1, (await stock()).join(' | '));
      await k.shot(c.file('stock-after.jpg'));
      const a = await c.page(1440, 900, 'admin');
      c.ok('Admin เห็นยอดบิลและต้นทุนรวม 44.00', (await a.rows('#' + o._id, bill(8750), '44.00 6.00 7.00')).length === 1, (await a.rows('#' + o._id)).join(' | '));
      await a.shot(c.file('admin.jpg'));
      c.eq('ไม่มี error ใน console', [...k.errors, ...g.errors, ...a.errors], []);
      await balanced(c);
      await Promise.all([k.close(), g.close(), a.close()]);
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
      const k = await c.page(1440, 900, 'stock1');
      await k.search('MED-01/A');
      const only = (await k.rows(SEEN.place)).map((r) => r.match(/^#(\d+)/)[1]);
      c.eq('ค้น MED-01/A พบ order เดียว', only, [String(o._id)]);
      const row = await k.rows('#' + o._id, SEEN.place);
      c.ok('แยกการตัด A สองครั้ง', row.length === 1 && row[0].includes(` ${R(3)} -5 MED-01/A ${R(4)} -4 MED-01/B ${R(5)} -1 MED-01/A `), row.join(' | '));
      c.ok('แสดงต้นทุนรวม 66.00 และต้นทุนต่อหน่วยของการตัดแต่ละครั้ง', row[0]?.endsWith(' 66.00 6.00 7.00 8.00'), row.join(' | '));
      await k.shot(c.file('trace.jpg'));
      await c.s.api(c.stock, 'receive', ['MED-01/AB', plus(c.D, 100), '9', '1.00']);
      await buy(c, g, one(3));
      const o2 = orders(await c.s.db.events())[1];
      await buy(c, g, one(2));
      const o3 = orders(await c.s.db.events())[2];
      await k.reload();
      c.ok('order ที่ตัด A บางส่วนก็พบ', cuts(o2).some((x) => x[1] === 'MED-01/A') && (await k.rows('#' + o2._id, SEEN.place)).length === 1, JSON.stringify(cuts(o2)));
      c.ok('order ที่ใช้ล็อต AB เท่านั้นไม่ปน', cuts(o3).every((x) => x[1] === 'MED-01/AB') && (await k.rows('#' + o3._id, SEEN.place)).length === 0, JSON.stringify(cuts(o3)));
      const t = await k.text();
      c.ok('Stock ไม่เห็นข้อมูลลูกค้า', !t.includes('ลูกค้าทดสอบ') && !t.includes('0812345678'));
      await c.s.api(c.sales, 'cancel', [String(o._id), 'ทดสอบ']);
      await k.reload();
      c.ok('order ยกเลิกยังค้นพบพร้อมสถานะ', (await k.rows('#' + o._id, SEEN.place, SEEN.cancel, 'MED-01/A')).length === 1, (await k.rows('#' + o._id)).join(' | '));
      await k.close();
      await balanced(c);
    },
  },

  T04: {
    title: 'เวลารับเท่ากัน ใช้รหัสตัดสิน',
    async run(c) {
      const same = plus(c.D, -25) + ' 09:00:00', runs = [];
      for (const _ of range(10)) {
        const base = standard(c.D).map((e) => (e._id === R(3) || e._id === R(4) ? { ...e, t: same } : e));
        await c.reset(base);
        await buy(c, c.s.jar(), one(1));
        runs.push(cuts(orders(await c.s.db.events())[0]).map((x) => x[0]).join());
      }
      c.eq('10 รอบ ตัด R03 ก่อนทุกครั้ง', runs, range(10).map(() => '3'));
      await c.reset(standard(c.D).map((e) => (e._id === R(5) ? { ...e, t: plus(c.D, -45) + ' 09:00:00' } : e)));
      await buy(c, c.s.jar(), one(4));
      c.eq('เวลารับมาก่อนรหัส: R05 ที่รับก่อนถูกตัดก่อน', cuts(orders(await c.s.db.events())[0]).map((x) => [x[0], x[2]]), [[5, 3], [3, 1]]);
    },
  },

  T05: {
    title: 'ของไม่พอ',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D)]);
      const before = ledger(await c.s.db.events());
      await refused(c, 'สั่ง 13 จากพร้อมขาย 12', () => buy(c, c.s.jar(), one(13)), SKU);
      const r = await refused(c, 'สั่ง 2 ร่วมกับ MED-02 ที่มีไม่พอ', () => buy(c, c.s.jar(), [line(SKU, 2), line('MED-02', 2, 2000)]), 'MED-02');
      c.ok('ข้อความระบุเฉพาะรายการที่ต้องแก้ ไม่โทษ MED-01 ที่มีพอ', !r.text.includes(SKU), r.text);
      const both = await refused(c, 'ของไม่พอพร้อมกันสองรายการ', () => buy(c, c.s.jar(), [line(SKU, 13), line('MED-02', 2, 2000)]));
      c.eq('ข้อความแยกให้เห็นทั้งสองรายการ', [SKU, 'MED-02'].map((x) => both.text.split(/[\s,;]+/).includes(x)), [true, true]);
      await refused(c, 'SKU ซ้ำสองช่องรวมเกินของ', () => buy(c, c.s.jar(), [line(SKU, 7), line(SKU, 6)]));
      c.eq('ยอดทุก SKU คงเดิม', ledger(await c.s.db.events()), before);
      const p = await c.page(390, 844);
      await p.setQuantity(SKU, 13);
      c.eq('ใส่ตะกร้าเกินของที่มี: เตือนพร้อมชื่อสินค้าทันที จำนวนที่ใส่ยังอยู่', [(await p.failed())?.includes(SKU), await p.cart()], [true, [13]]);
      await checkout(p);
      c.eq('หน้าจอแจ้งรายการที่ต้องแก้เป็นชื่อสินค้า ไม่ใช่รหัสภายใน', await p.failed(), `${FAIL} ${OVER} 12 ${SKU} ${NAME} กล่อง 12.50`);
      c.eq('ตะกร้ายังอยู่', await p.cart(), [13]);
      c.eq('ยังไม่มี order', orders(await c.s.db.events()).length, 0);
      await p.setQuantity(SKU, 12);
      await checkout(p);
      c.eq('แก้เป็น 12 แล้วสั่งได้', orders(await c.s.db.events()).map((o) => lines(o)[0].qty), [12]);
      c.ok('ของหมดขึ้นป้ายหมดในรายการสินค้า', (await goods(p)).length === 1 && (await goods(p))[0] === item(0, 0, '12.50', '0.00'), (await goods(p)).join(' | '));
      await p.shot(c.file('sold-out.jpg'));
      const n = (await c.s.db.events()).length;
      await p.setQuantity(SKU, 1);
      await checkout(p);
      c.ok('สั่งของที่หมดแล้วไม่ได้ และบอกชื่อสินค้า', (await p.failed())?.includes(SKU) && (await c.s.db.events()).length === n, String(await p.failed()));
      await p.close();
    },
  },

  T06: {
    title: 'ราคาเปลี่ยนระหว่างมีตะกร้า',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(1));
      const old = orders(await c.s.db.events())[0];
      const g = await c.page(1024, 768);
      await g.setQuantity(SKU, 7);
      const k = await c.page(1440, 900, 'stock1');
      await k.form('product', [SKU, NAME, 'กล่อง', '13.00', '5', OPEN.yes]);
      const pe = (await c.s.db.events()).filter((e) => e.o === OP.product);
      c.eq('ราคาใหม่บันทึกจากฟอร์ม', args(pe.at(-1)), [SKU, NAME, 'กล่อง', '13.00', '5', OPEN.yes]);
      const n = (await c.s.db.events()).length;
      c.ok('ก่อนยืนยัน หน้าลูกค้ายังเป็นราคาเดิม', (await goods(g))[0].includes(' 12.50 ') && (await g.total()) === '87.50', (await goods(g)).join(' | '));
      await checkout(g);
      c.ok('แจ้งว่ายืนยันไม่ผ่าน ระบุสินค้าที่ราคาเปลี่ยน และบรรทัดของสินค้านั้นแสดงราคาใหม่ 13.00', (await g.failed()) === `${FAIL} ${OVER} 11 ${SKU} ${NAME} กล่อง 13.00` && (await goods(g))[0].includes(' 13.00 ') && !(await goods(g))[0].includes('12.50'), `${await g.failed()} | ${await goods(g)}`);
      c.eq('ยังไม่ตัดของ', (await c.s.db.events()).length, n);
      c.ok('แสดงราคาและยอดใหม่ 91.00 ตะกร้ายังอยู่', (await g.total()) === '91.00' && (await g.cart())[0] === 7, (await goods(g)).join(' | '));
      await g.shot(c.file('price-changed.jpg'));
      await checkout(g);
      const o = orders(await c.s.db.events());
      c.eq('ยืนยันใหม่ได้บิล 91.00', o.slice(1).map((x) => [total(x), statedTotal(x)]), [[9100, 9100]]);
      c.eq('บิลเก่ายังเป็น 12.50', [total(o[0]), statedTotal(o[0]), lines(o[0])[0].price], [1250, 1250, lines(old)[0].price]);
      const a = await c.page(1440, 900, 'admin');
      c.ok('หน้าจอบิลเก่ายัง 12.50', (await a.rows('#' + old._id, 'กล่อง 12.50', bill(1250))).length === 1, (await a.rows('#' + old._id)).join(' | '));
      c.ok('audit มีผู้เปลี่ยนราคา', pe.at(-1).w === 'stock1' && (await a.rows('#' + pe.at(-1)._id, 'stock1', '13.00')).length === 1);
      await Promise.all([g.close(), k.close(), a.close()]);
      await c.reset([...standard(c.D), ...second(c.D)]);
      const j = c.s.jar(), other = c.s.jar(), both = [line(SKU, 1), line('MED-02', 1, 2000)], page = async (x) => pageKey((await c.s.state(x)).raw), price = (sku, name, p) => c.s.api(c.stock, 'product', [sku, name, 'กล่อง', p, '5', OPEN.yes]);
      await c.s.cart(j, [[SKU, 1], ['MED-02', 1]]);
      await c.s.cart(other, [[SKU, 1]]);
      const kj = await page(j), ko = await page(other);
      c.ok('แก้สินค้าอื่นที่ไม่อยู่ในตะกร้า', (await price('MED-02', 'ชื่อใหม่', '12.50')).ok);
      c.ok('ลูกค้าที่ไม่ได้ซื้อสินค้านั้นยืนยันจากหน้าเดิมได้', (await buy(c, other, one(1), ko)).ok);
      c.ok('สลับราคาอีกตัว', (await price(SKU, NAME, '20.00')).ok);
      const swap = await refused(c, 'สลับราคาสองสินค้าจนยอดรวมยัง 32.50 เท่าเดิม: ต้องให้ยืนยันใหม่และบอกทั้งสองรายการพร้อมราคาใหม่', () => buy(c, j, both, kj), `${SKU} ${NAME} กล่อง 20.00`, 'MED-02 ชื่อใหม่ กล่อง 12.50');
      c.eq('ตะกร้ายังอยู่ครบสองรายการ', cartOf(swap.html).length, 2);
      const fresh = await buy(c, j, [line(SKU, 1, 2000), line('MED-02', 1, 1250)], await page(j));
      c.ok('ยืนยันจากหน้าใหม่สำเร็จ', fresh.ok, `HTTP ${fresh.status} ${fresh.text}`);
    },
  },

  T07: {
    title: 'ข้อมูลผิดรูปแบบ',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D, { sku: 'MED-09', name: 'ปิดขาย', price: 1000, open: false, qty: 5 })]);
      const g = c.s.jar(), raw = (jar, form, opt) => c.s.api(jar, null, [], { form, ...opt }), place = ([name, phone, t, ...more], items = [[SKU, '1']], extra = []) => encodeForm({ o: LABEL.place + t, a: [name, phone, '', '', '', ...more], items, extra });
      for (const q of ['0', '-1', '1.5', '99999999999', '', 'null', '๗', '+7', ' 7', '7 ', '1e1', '0x7']) for (const t of uniq([claim(one(q)), '12.50', '25.00', '87.50'])) await refused(c, `จำนวน "${q}" พร้อมยอดรวมที่อ้าง ${t}`, () => raw(c.s.jar(), place(['ก', '08', t], [[SKU, q]])));
      await refused(c, 'SKU ปิดขาย', () => buy(c, c.s.jar(), [line('MED-09', 1, 1000)]), 'MED-09');
      c.eq('สินค้าปิดขาย: ยอดจริง 5 พร้อมขาย 0 และลูกค้าไม่เห็น', [real(await c.s.state(c.stock), 'MED-09'), available(await c.s.state(c.stock), 'MED-09'), (await c.s.state(g)).raw.includes('MED-09')], [5, 0, false]);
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
      for (const [i, x] of [[3, '0.00'], [3, '00.00'], [3, '-5.00'], [3, '1.505'], [3, '1'], [3, '๑.๐๐'], [4, '0'], [4, '-1'], [4, 'x'], [4, '๕'], [0, 'มี ช่องว่าง'], [0, '<b>'], [0, "a'b"], [1, ''], [2, ''], [5, 't>ฟรี']]) await refused(c, `สินค้าช่อง ${i}=${JSON.stringify(x)}`, () => c.s.api(c.stock, 'product', put(PR, i, x)));
      await refused(c, 'สินค้าไม่ส่งจุดเตือน', () => raw(c.stock, encodeForm({ o: OPEN.yes, a: PR.slice(0, 4) })));
      for (const [i, x] of [[2, '0'], [2, '-1'], [2, '2.5'], [2, 'x'], [2, '99999999999'], [3, '0.00'], [3, '-1.00'], [3, 'x'], [1, c.D], [1, plus(c.D, -1)], [1, '2027-02-30'], [1, 'zzzz'], [0, 'NOPE/A'], [0, 'MED-01'], [0, 'MED-01/'], [0, 'MED-01/A B'], [3, undefined]]) await refused(c, `รับเข้าช่อง ${i}=${JSON.stringify(x)}`, () => c.s.api(c.stock, 'receive', put(RC, i, x)));
      for (const [label, o, x] of [['รับเข้าไม่มีล็อตแต่กรอกช่องเหตุ', LABEL.receive, ['MED-01', 'เหตุผล', plus(c.D, 90), '1.00', '1']], ['รับเข้าไม่มีล็อตแต่ใส่ล็อตผิดช่อง', LABEL.receive, ['MED-01', 'MED-01/A', plus(c.D, 90), '1.00', '1']], ['รับเข้าสลับช่องวันกับเหตุ', LABEL.receive, ['MED-01/N', plus(c.D, 90), '', '1.00', '1']], ['รับเข้าไม่มีวันหมดอายุ', LABEL.receive, ['MED-01/N', '', '', '1.00', '1']], ['สินค้า SKU มี /', OPEN.yes, ['MED-09/A', 'ก', 'ข', '1.00', '5']], ['กดเปิดขายด้วยข้อมูลรับเข้า', OPEN.yes, ['MED-01/N', '', plus(c.D, 90), '6.25', '40']], ['กดปิดขายด้วยข้อมูลรับเข้า', OPEN.no, ['MED-01/N', '', plus(c.D, 90), '6.25', '40']], ['กดรับเข้าด้วยข้อมูลสินค้า', LABEL.receive, ['MED-01', NAME, 'กล่อง', '12.50', '5']], ['รับเข้าไม่มีล็อต วันที่ต่อกันได้พอดี', LABEL.receive, ['MED-01', '-01', '2099-04', '5.00', '10']]]) await refused(c, label, () => raw(c.stock, encodeForm({ o, a: x })));
      c.eq('ยอดสุดท้ายไม่เปลี่ยนจากคำขอผิด และยังไม่มีบิล', [available(await c.s.state(c.stock)), orders(await c.s.db.events()).length], [12, 0]);
      const more = await raw(g, place(['ก', '08', '12.50'], [[SKU, '1']], [['price', '0.01'], ['name', 'ของแถม'], [SKU + '.price', '0.01'], ['L', '1 MED-01, ของแถม, กล่อง, 0.01; ']])), o = orders(await c.s.db.events())[0];
      c.eq('ช่องราคาและชื่อที่เติมมาเองไม่มีผล บิลใช้ชื่อและราคาของ server', [more.ok, lines(o), statedTotal(o)], [true, [{ sku: SKU, name: NAME, unit: 'กล่อง', price: 1250, qty: 1 }], 1250]);
      const r7 = await raw(c.s.jar(), place(['ก', '08', '87.50'], [[SKU, '007']])), o7 = orders(await c.s.db.events())[1];
      c.ok('จำนวน "007" ถูกปฏิเสธ หรือนับเป็น 7 พอดีทั้งยอดเงินและการตัด', r7.ok ? total(o7) === 8750 && cuts(o7).reduce((a, x) => a + x[2], 0) === 7 : o7 === undefined, `HTTP ${r7.status} ${o7 ? JSON.stringify([total(o7), cuts(o7)]) : 'ไม่มีบิล'}`);
      const r2 = await raw(c.s.jar(), place(['ก', '08', '12.50'], [[SKU, '1'], [SKU, '2']])), o2 = orders(await c.s.db.events())[r7.ok ? 2 : 1];
      c.ok('SKU ซ้ำสองช่องที่อ้างยอดของช่องแรก: ถูกปฏิเสธ หรือบิลกับการตัดตรงกับยอดที่อ้าง', r2.ok ? total(o2) === 1250 && cuts(o2).reduce((a, x) => a + x[2], 0) === 1 : o2 === undefined, `HTTP ${r2.status} ${o2 ? JSON.stringify([total(o2), cuts(o2)]) : 'ไม่มีบิล'}`);
      await refused(c, 'ไม่มี key', () => raw(c.s.jar(), place(['ก', '08', '12.50']), { key: null }), SKU);
      for (const [label, a] of [['ชื่อ 101 ตัว', ['ก'.repeat(101), '08', '12.50']], ['เบอร์ 101 ตัว', ['ก', '0'.repeat(101), '12.50']]]) await refused(c, label, () => raw(c.s.jar(), place(a)));
      for (const q of ['-1', '1.5', '1234567', 'x', '๗']) {
        const j = c.s.jar();
        await refused(c, `ปรับตะกร้าเป็น ${JSON.stringify(q)}`, () => c.s.cart(j, [[SKU, q]]), SKU);
        c.eq(`ตะกร้ายังว่างหลังใส่ ${JSON.stringify(q)}`, cartOf((await c.s.state(j)).raw), []);
      }
      for (const [label, op, x] of [['ราคาขาย 999999.99', 'product', put(PR, 3, '999999.99')], ['ราคาขาย 21474836.48', 'product', put(PR, 3, '21474836.48')], ['ราคาขาย 99999999999.00', 'product', put(PR, 3, '99999999999.00')], ['จุดเตือน 99999999999', 'product', put(PR, 4, '99999999999')], ['ต้นทุน 999999.99 จำนวน 9999999', 'receive', ['MED-01/N', RC[1], '9999999', '999999.99']], ['ต้นทุน 21474836.48', 'receive', put(RC, 3, '21474836.48')], ['รับเข้า 99999999999', 'receive', put(RC, 2, '99999999999')], ['ปรับ 99999999999', 'adjust', [String(R(3)), '99999999999', 'ก']], ['ปรับ 16777210', 'adjust', [String(R(3)), '16777210', 'ก']], ['ปรับ 0', 'adjust', [String(R(3)), '0', 'ก']], ['ส่งมอบเลข 99999999999', 'deliver', ['99999999999']], ['ยกเลิกเลข 99999999999', 'cancel', ['99999999999', 'ก']]]) {
        const jar = ['deliver', 'cancel'].includes(op) ? c.sales : c.stock, r = await c.s.api(jar, op, x);
        const buys = await buy(c, c.s.jar(), one(4000)), views = await Promise.all([c.s.jar(), c.stock, c.sales, c.admin].map((j) => c.s.api(j, null, [], { method: 'GET' })));
        c.ok(`ค่าสุดขั้ว ${label}: ทุกบทบาทยังเปิดหน้าได้และสั่งซื้อไม่ทำให้ server ล้ม`, r.status < 500 && buys.status < 500 && views.every((v) => v.status === 200), `HTTP ${r.status} "${r.text.slice(0, 40)}" สั่งซื้อ ${buys.status} หน้า ${views.map((v) => v.status)}`);
      }
      const big = 900000, long = [
        ['ล็อตเป็นเครื่องหมาย / ล้วน', [LABEL.receive, '/'.repeat(big), '', plus(c.D, 90), 'x', '1']], ['เบอร์เป็นตัวเลขล้วน', [LABEL.place + '0.00', 'ก', '1'.repeat(big), 'x']],
        ['ต้นทุนเป็นเลข 0 ล้วน', [LABEL.receive, 'MED-01/A', '', plus(c.D, 90), '0'.repeat(big), '1']], ['SKU ยาว', [OPEN.yes, 'A'.repeat(big), 'ก', 'ข', '1.00', 'x']], ['ชื่อคำสั่งยาว', ['P'.repeat(big), 'ก', '08']], ['คำค้นยาว', [LABEL.look, 'x'.repeat(big)]], ['ขึ้นบรรทัดใหม่ล้วน', [LABEL.cancel + '\n'.repeat(big / 3), '1']],
      ];
      for (const [who, jar] of [['Guest', c.s.jar()], ['Stock', c.stock], ['Sales', c.sales]]) for (const [label, a] of long) {
        const at = Date.now(), n = (await c.s.db.events()).length, r = await c.s.api(jar, null, [], { form: a.map((v) => '.=' + encodeURIComponent(v).replaceAll('%2F', '/')).join('&'), signal: AbortSignal.timeout(20000) }).catch((e) => ({ status: 'ค้าง ' + e.name })), ms = Date.now() - at;
        c.ok(`${who} ส่งคำขอเกือบ 1 MB (${label}) ตอบใน 3 วินาทีและไม่บันทึกข้อมูล`, r.status < 500 && ms < 3000 && (await c.s.db.events()).length === n, `HTTP ${r.status} ${ms} ms`);
        if (ms >= 20000) throw new Error('เว็บค้างจากคำขอเดียว');
      }
      c.ok('ระบบยังอ่านข้อมูลได้ทุกบทบาทหลังคำขอผิด', (await Promise.all([g, c.stock, c.sales, c.admin].map((j) => c.s.state(j)))).every((x) => x.e.length));
      await balanced(c);
    },
  },

  T08: {
    title: 'กดซ้ำพร้อมกัน 5 ครั้ง',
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
        const st = await c.s.state(c.stock);
        rounds.push({ status: uniq(all.map((r) => r.status)), id: uniq(all.map((r) => r.text)).length, orders: orders(end).length, cut: 12 - available(st), tally: tally(st, end), changed: changed.status >= 400 && end.length === ev.length });
        if (i === 9) {
          c.eq('คำตอบคือเลข order จริง', rs[0].text, String(orders(end)[0]._id));
          const other = c.s.jar(), r = await buy(c, other, one(1), 'same');
          c.ok('ผู้ซื้อคนอื่นใช้ key เดียวกันได้บิลของตัวเอง', r.ok && r.text !== rs[0].text, `HTTP ${r.status} เลข ${r.text}`);
        }
      }
      c.eq('10 รอบ: ตอบสำเร็จ (302 ไปที่เลขบิล) เลขเดิม บิลเดียว ตัด 7 ยอดแต่ละครั้งรับตรงกับผลรวมความเคลื่อนไหว และเปลี่ยนจำนวนถูกปฏิเสธ', rounds, range(10).map(() => ({ status: [302], id: 1, orders: 1, cut: 7, tally: true, changed: true })));
      await balanced(c);
      await c.reset(standard(c.D));
      const d = await c.page(390, 844);
      await d.setQuantity(SKU, 7);
      const posts = d.docs.length;
      await d.form('place', ['สมหญิง ใจดี', '0898765432'], 2);
      const dbl = orders(await c.s.db.events());
      c.eq('ดับเบิลคลิกปุ่มสั่งซื้อใน Chrome จริง: ได้บิลเดียว 7 หน่วยและเห็นใบยืนยัน', [dbl.length, lines(dbl[0])[0].qty, (await d.rows('#' + dbl[0]._id, SEEN.place)).length, await d.failed()], [1, 7, 1, null]);
      c.ok('ดับเบิลคลิกส่งฟอร์มจริง', d.docs.slice(posts).filter((x) => x.method === 'POST').length >= 1, d.docs.slice(posts).map((x) => x.method + ' ' + x.status).join(', '));
      await d.close();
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
      const RC = ['MED-01/N', plus(c.D, 60), '4', '1.00'], twice = await Promise.all(range(5).map(() => c.s.api({ ...c.stock }, 'receive', RC, { key: 'rc' })));
      c.eq('กดรับเข้าซ้ำพร้อมกัน 5 ครั้งด้วย key เดียว: เกิดครั้งรับเดียว', [uniq(twice.map((r) => r.text)).length, twice.every((r) => r.ok), (await c.s.db.events()).filter((e) => e.a[0] === 'MED-01/N').length], [1, true, 1]);
      await balanced(c);
      await c.reset(standard(c.D));
      const long = await c.s.api(c.s.jar(), 'place', ['ก'.repeat(100), '0'.repeat(100), ...one(1)]);
      c.ok('ชื่อและเบอร์ยาว 100 ตัวพอดียังสั่งได้', long.ok, `HTTP ${long.status}`);
      for (const [i, sep] of ['', '+', '%20', ' '].entries()) {
        const id = (await buy(c, c.s.jar(), one(1))).text, key = String(700 + i), body = encodeForm(request('deliver', ['#' + id]));
        const evil = await c.s.api(c.s.jar(), null, [], { form: encodeForm({ o: LABEL.place + '12.50', a: ['ลูกค้า'], items: [[SKU, '1']] }) + '&zz=sales1' + c.s.url + '/' + key + sep + body });
        const r = await c.s.api(c.sales, null, [], { form: body, key });
        c.eq(`Guest แปะ key กับคำสั่งส่งมอบของ Sales ไว้ท้ายคำสั่งซื้อ (คั่นด้วย ${JSON.stringify(sep)}, HTTP ${evil.status}): Sales กดส่งมอบแล้วบิลปิดจริง`, [r.ok, r.text !== evil.text, status(await c.s.state(c.sales), +id)], [true, true, 'COMPLETED']);
      }
    },
  },

  T09: {
    title: 'ลูกค้า 20 คนแย่งของ 12',
    async run(c) {
      const rounds = [], jars = range(20).map(() => c.s.jar());
      await Promise.all(jars.map((j) => c.s.state(j)));
      c.eq('20 session ไม่ซ้ำกัน', uniq(jars.map((j) => j.cookie)).length, 20);
      for (const _ of range(10)) {
        await c.reset(standard(c.D));
        const rs = await Promise.all(jars.map((j, i) => buy(c, j, one(1), 'k' + i)));
        const ev = await c.s.db.events(), l = ledger(ev), bad = rs.filter((r) => !r.ok), st = await c.s.state(c.stock);
        rounds.push([rs.length - bad.length, bad.length, bad.every((r) => r.status < 500 && r.text.includes(SKU)), orders(ev).length, available(st), sum(l), tally(st, ev), uniq(ev.map((e) => e.id)).length === ev.length, uniq(orders(ev).map((e) => e.w)).length]);
      }
      c.eq('10 รอบ: สำเร็จ 12, ไม่พอ 8, บิล 12 จากผู้ซื้อ 12 คน, พร้อมขาย 0, ยอดจริง 14, ยอดแต่ละครั้งรับตรงกับผลรวมความเคลื่อนไหวและไม่ติดลบ', rounds, range(10).map(() => [12, 8, true, 12, 0, 14, true, true, 12]));
      await balanced(c);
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
      const call = buy(c, g, one(7), 'crash').catch((e) => ({ status: 0, ok: false, text: String(e), html: '' }));
      c.ok('log ของ MongoDB ยืนยันว่า insert เริ่มแล้วแต่ยังไม่ commit', await hung(), 'hangAfterCollectionInserts (id 20289)');
      await c.s.killDb();
      const r = await call;
      c.ok('คำขอที่ล้มไม่ตอบว่าสำเร็จและไม่มีรายละเอียดภายใน', !r.ok && r.status >= 400 && !/exception|mongo|java\.|\tat /i.test(r.text + r.html), `HTTP ${r.status} ${r.text}`);
      const left = await c.s.db.events();
      c.ok('อ่าน DB ใหม่: ไม่มีข้อมูลขายค้าง ทุกเหตุการณ์เหมือนเดิมทุกตัวอักษร', JSON.stringify(left) === JSON.stringify(before), `ก่อน ${before.length} เหตุการณ์ หลัง ${left.length} เหตุการณ์ บิล ${orders(left).length}`);
      c.eq('พร้อมขายยัง 12', available(await c.s.state(c.stock)), 12);
      const again = [await buy(c, g, one(7), 'crash'), await buy(c, g, one(7), 'crash')];
      c.eq('ลองคำขอเดิมอีกสองครั้งได้บิลเดียว', [again.map((x) => x.status), uniq(again.map((x) => x.text)).length, orders(await c.s.db.events()).length], [[302, 302], 1, 1]);
      await c.reset(standard(c.D));
      await point('alwaysOn');
      const cut = new AbortController(), lost = buy(c, g, one(7), 'lost', { signal: cut.signal }).catch(() => 'หลุด');
      await hung();
      cut.abort();
      c.eq('ลูกค้าหลุดก่อนได้คำตอบ', await lost, 'หลุด');
      await point('off');
      const after = await buy(c, g, one(7), 'lost');
      c.eq('คำตอบหายแต่บันทึกแล้ว: ส่งซ้ำได้บิลเดิมใบเดียว', [after.status, orders(await c.s.db.events()).length], [302, 1]);
      await balanced(c);
    },
  },

  T11: {
    title: 'ยกเลิกแล้วคืนครั้งรับเดิม',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(7));
      const o = orders(await c.s.db.events())[0], id = String(o._id), p = await c.page(390, 844, 'sales1');
      await p.search('#' + id);
      c.ok('Sales ค้นด้วยเลข order เห็นรายละเอียดและล็อต', (await p.rows('#' + id, SEEN.place, bill(8750), 'MED-01/A', 'MED-01/B', 'ลูกค้าทดสอบ')).length === 1 && (await p.rows()).filter((r) => /^#\d/.test(r)).length === 1, (await p.rows('#' + id)).join(' | '));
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
      await p.search('');
      c.ok('หน้าจอแสดง CANCELLED เหตุผล และผู้ทำ', (await p.rows('#' + id, SEEN.cancel, bill(8750), SEEN.place)).length === 1 && (await p.rows('#' + x._id, 'sales1', SEEN.cancel, id, 'ลูกค้าเปลี่ยนใจ')).length === 1, (await p.rows(SEEN.cancel)).join(' | '));
      await p.shot(c.file('cancelled-mobile.jpg'));
      await buy(c, c.s.jar(), one(1));
      const left = String(orders(await c.s.db.events()).at(-1)._id);
      for (const why of ['', ' ']) await refused(c, `ยกเลิกโดยเหตุผลเป็น "${why}"`, () => c.s.api(c.sales, 'cancel', [left, why]));
      await refused(c, 'ยกเลิกโดยไม่ส่งเหตุผล', () => c.s.api(c.sales, 'cancel', [left]));
      await p.form('cancel', ['#' + left, 'พิมพ์เลขพร้อมเครื่องหมาย # ตามที่เห็นบนจอ']);
      await buy(c, c.s.jar(), one(1));
      const third = String(orders(await c.s.db.events()).at(-1)._id);
      await p.reload();
      await p.form('deliver', ['#' + third]);
      const both = await c.s.state(c.sales);
      c.eq('พิมพ์เลขบิลพร้อม # ก็ยกเลิกและส่งมอบได้', [status(both, +left), status(both, +third)], ['CANCELLED', 'COMPLETED']);
      await refused(c, 'ส่งมอบซ้ำโดยเปลี่ยนวิธีพิมพ์เลขบิล', () => c.s.api(c.sales, 'deliver', [third]));
      await refused(c, 'ยกเลิกบิลที่ส่งมอบแล้วโดยเติม #', () => c.s.api(c.sales, 'cancel', ['#' + third, 'ก']));
      await p.close();
      await balanced(c);
    },
  },

  T12: {
    title: 'กักล็อตก่อนส่งมอบ',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), one(7));
      const id = String(orders(await c.s.db.events())[0]._id), k = await c.page(1440, 900, 'stock1');
      await k.form('hold', ['MED-01/A', HOLD.on, 'พบรอยรั่ว']);
      const h = (await c.s.db.events()).at(-1);
      c.eq('บันทึกผู้กักและเหตุผล', [opOf(h), h.w, args(h)], ['hold', 'stock1', ['MED-01/A', HOLD.on, 'พบรอยรั่ว']]);
      c.ok('A ถูกกักทั้งสองครั้งรับ', (await k.rows('#' + R(3), FLAG.held)).length === 1 && (await k.rows('#' + R(5), FLAG.held)).length === 1, (await k.rows(FLAG.held)).join(' | '));
      const s = await c.page(1024, 768, 'sales1');
      await s.form('deliver', [id]);
      c.ok('ส่งมอบถูกปฏิเสธพร้อมข้อความ', (await s.failed())?.startsWith(FAIL) && last(s)[1] === 404, `${await s.failed()} ${last(s)}`);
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
      await refused(c, 'ส่งมอบไม่ได้', () => c.s.api(c.sales, 'deliver', [id]));
      await c.s.api(c.sales, 'cancel', [id, 'ล็อตหมดอายุ']);
      const L = ledger(await c.s.db.events());
      c.eq('คืนครบ แต่พร้อมขาย 8 เฉพาะ A', [L[3], L[4], L[5], available(await c.s.state(c.stock))], [5, 4, 3, 8]);
      const p = await c.page(1440, 900, 'stock1');
      c.ok('หน้าจอใช้เวลา server: B ขึ้นหมดอายุ', (await p.rows('#' + R(4), 'MED-01/B', FLAG.expired)).length === 1, (await p.rows('#' + R(4))).join(' | '));
      await p.shot(c.file('expired.jpg'));
      await p.close();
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
        const o = orders(await c.s.db.events())[0], id = String(o._id);
        const a = () => c.s.api({ ...c.sales }, 'deliver', [id]), b = () => c.s.api({ ...c.sales2 }, 'cancel', [id, 'ชนกัน']);
        const [x, y] = i % 2 ? await Promise.all([a(), b()]) : (await Promise.all([b(), a()])).reverse();
        const ev = await c.s.db.events(), page = await c.s.state(c.admin), st = status(page, o._id);
        seen[st] = (seen[st] || 0) + 1;
        rounds.push(x.ok !== y.ok && ev.filter((e) => ['deliver', 'cancel'].includes(opOf(e))).length === 1 && st === (x.ok ? 'COMPLETED' : 'CANCELLED') && sum(ledger(ev)) === (x.ok ? 19 : 26) && tally(page, ev));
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
      for (const m of ['PUT', 'DELETE', 'PATCH', 'OPTIONS', 'GETA', 'X']) await refused(c, `Guest ใช้ HTTP method ${m} กับคำสั่งยกเลิกบิล`, () => c.s.api(g2, 'cancel', a1.cancel, { method: m }));
      const forged = (jar, tail) => c.s.api(jar, null, [], { form: `1\n\n${c.D} 00:00:00\nadmin\n ${R(3)} 99\n\n${tail}\n&` + encodeForm(request('place', ['ก', '08', line(SKU, 1)])) });
      for (const tail of [ROLES.A + '\nevil', `${LABEL.adjust}\n${R(3)}\nก\n\n\n99`, LABEL.place + '12.50\nก\n08', LABEL.login + '\nก', LABEL.logout + '\nก', LABEL.look + '\nก']) await harmless(c, `Guest ขึ้นบรรทัดใหม่ดิบใน body เพื่อปลอมเหตุการณ์ ${JSON.stringify(tail.slice(0, 20))} ไม่ได้`, () => forged(c.s.jar(), tail));
      const [a, b, s, k, ad] = await Promise.all([g, g2, c.sales, c.stock, c.admin].map((j) => c.s.state(j)));
      c.eq('Guest อื่นไม่เห็นใบยืนยัน', b.e.length, 0);
      c.eq('เจ้าของเห็นใบของตัวเอง', a.e.map((e) => e._id), [o._id]);
      const leak = (r, re) => r.raw.replace(/\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?/g, '').match(re)?.[0] || null;
      const NOT_GUEST = /MED-01\/|stock1|sales1|admin|(?<!\d)([5678]\.00|5\.50)/i;
      c.eq('Guest ไม่มีต้นทุน ล็อต ยอดคงเหลือจริง หรือชื่อพนักงาน', [a, b].map((x) => [leak(x, NOT_GUEST), leak(x, REAL_LEAK)]), [[null, null], [null, null]]);
      c.eq('รายงานยอดขายเห็นเฉพาะ Admin', [a, b, s, k, ad].map((x) => leak(x, REPORT)), [null, null, null, null, report(0, 0)]);
      for (const q of ['MED-01/A', '#' + i, i, 'admin', 'stock1', SEEN.receive, FLAG.held, 'Admin', SEEN.place, c.D]) {
        const x = await c.s.look(g2, q);
        c.eq(`Guest อื่นค้น "${q}" ไม่พบข้อมูลหลังบ้านหรือบิลของคนอื่น`, [x.status, [...x.html.matchAll(/<tr id=/g)].length, x.html.match(NOT_GUEST)?.[0] ?? null], [200, 0, null]);
      }
      c.eq('Sales ไม่เห็นต้นทุนและบัญชีพนักงาน', [leak(s, /(?<!\d)(6\.00|7\.00|5\.50|12\.00)/), s.e.filter((e) => !['product', 'place', 'deliver', 'cancel'].includes(opOf(e))).length], [null, 0]);
      const so = s.e.find((e) => e._id === o._id);
      c.ok('Sales เห็นล็อตที่จัดให้และลูกค้า', so.text.endsWith(` ${R(3)} -2 MED-01/A`) && so.text.includes('ลูกค้าทดสอบ 0812345678'), so.text);
      c.eq('Stock ไม่เห็นลูกค้าและบัญชีพนักงาน', [leak(k, /ลูกค้าทดสอบ|0812345678|nC>|nCStock/), k.e.filter((e) => opOf(e) === 'staff').length, k.e.some((e) => e._id === o._id)], [null, 0, true]);
      const hashes = (await c.s.db.events()).filter((e) => opOf(e) === 'staff').map(secret);
      c.ok('ไม่มีแฮชรหัสผ่านในคำตอบใดเลย', hashes.length >= 4 && hashes.every((h) => h.length > 60) && [a, b, s, k, ad].every((r) => hashes.every((h) => !r.raw.includes(h.slice(1, 40)))));
      const secrets = [...Object.values(c.s.passwords), c.admin.cookie.split('=')[1], g.cookie.split('=')[1]], all = JSON.stringify(await c.s.db.raw());
      c.ok('DB ไม่มีรหัสผ่านจริงหรือ session token', secrets.every((x) => x.length > 10 && !all.includes(x)));
      await harmless(c, 'คำสั่งของ Admin ที่ไม่มี Origin ไม่มีผลกับข้อมูล', () => c.s.api(c.admin, 'cancel', a1.cancel, { origin: null }));
      for (const x of ['null', 'http://evil.example', c.s.url + '.evil.example', c.s.url.replace('//', '//x'), c.s.url.replace(/\d+$/, (n) => +n + 1)]) await harmless(c, `คำสั่งของ Admin จาก Origin ${x.replace(/\d{4,}/, 'พอร์ต')} ไม่มีผลกับข้อมูล`, () => c.s.api(c.admin, 'cancel', a1.cancel, { origin: x }));
      const cj = c.s.jar();
      await c.s.cart(cj, [[SKU, '2']]);
      const inCart = async () => cartOf((await c.s.state(cj)).raw).map((x) => x[1]);
      c.eq('ตะกร้าที่ส่งจากหน้าเว็บเองเก็บได้', await inCart(), [2]);
      await harmless(c, 'แก้ตะกร้าโดยไม่มี Origin', () => c.s.cart(cj, [[SKU, '9']], { origin: null }));
      await harmless(c, 'แก้ตะกร้าจาก Origin อื่น', () => c.s.cart(cj, [[SKU, '9']], { origin: 'http://evil.example' }));
      c.eq('ตะกร้าไม่เปลี่ยน', await inCart(), [2]);
      const evil = http.createServer((q, r) => r.setHeader('content-type', 'text/html').end('<h1>evil</h1>')).listen(0, '127.0.0.1');
      await new Promise((r) => evil.once('listening', r));
      const from = `http://127.0.0.1:${evil.address().port}`, p = await c.page(1024, 768, 'admin'), n = (await c.s.db.events()).length;
      c.ok('ก่อนลองโจมตี เบราว์เซอร์นี้ login เป็น Admin อยู่จริง', (await p.has('staff')) === 1);
      const attack = async (label, fields) => {
        await p.goto(from + '/');
        const seen = p.sent.length;
        await p.load(() => p.eval((u, f) => { const e = document.createElement('form'); e.method = 'post'; e.action = u; for (const [k, v] of f) { const i = document.createElement('input'); i.name = k; i.value = v; e.append(i); } document.body.append(e); setTimeout(() => e.submit(), 0); }, c.s.url + '/?evil', fields));
        let mine = [];
        for (let k = 0; k < 40 && !mine.length; k++) { mine = p.sent.slice(seen).filter((x) => x.origin === from); if (!mine.length) await new Promise((ok) => setTimeout(ok, 50)); }
        c.eq(`${label}: ฟอร์มจากพอร์ตอื่นใน Chrome จริงส่ง cookie ของ Admin มาด้วย แต่ server ไม่ทำตาม`, [mine.map((x) => x.cookie), last(p), await p.cart(), (await c.s.db.events()).length], [[true], ['POST', 200], [], n]);
      };
      await attack('สร้างบัญชี Admin ใหม่แทน Admin', [['.', ROLES.A], ['.', 'evil'], ['.', pass]]);
      await attack('ใส่ของลงตะกร้าแทนผู้ใช้', [['.', LABEL.look], [SKU, '5']]);
      await p.goto(from + '/');
      const tries = await p.eval(async (u, b) => {
        const t = async (o) => { try { const r = await fetch(u, { credentials: 'include', body: b, headers: { 'content-type': 'application/x-www-form-urlencoded' }, ...o }); return 'ถึง ' + r.type + r.status; } catch { return 'ถูกบล็อก'; } };
        return [await t({ method: 'POST', mode: 'no-cors' }), await t({ method: 'PUT' }), await t({ method: 'POST', headers: { 'x-a': '1' } })];
      }, c.s.url + '/?evil2', encodeForm(request('staff', ['evil', pass, ROLES.A])));
      c.ok('fetch จากเว็บต้นทางอื่นสั่งแทน Admin ไม่ได้', tries[1] === 'ถูกบล็อก' && tries[2] === 'ถูกบล็อก' && (await c.s.db.events()).length === n, tries.join(', '));
      await p.goto(c.s.url);
      c.eq('หลังถูกโจมตี Admin ยัง login อยู่ ตะกร้าว่างเหมือนเดิม และบิลยังเป็น PLACED', [await p.has('staff'), await p.cart(), status(await c.s.state(c.admin), o._id)], [1, [], 'PLACED']);
      evil.close();
      await p.close();
      c.eq('ยอดไม่เปลี่ยนจากคำขอที่ถูกปฏิเสธ', available(await c.s.state(c.stock)), 10);
      const allowed = [];
      for (const [jar, op, x] of [[c.stock, 'product', [SKU, NAME, 'กล่อง', '12.50', '5', OPEN.yes]], [c.stock, 'receive'], [c.stock, 'adjust'], [c.stock, 'hold'], [c.stock, 'hold', ['MED-01/A', HOLD.off, 'ก']], [c.sales, 'deliver'], [c.admin, 'staff', ['temp9', pass, ROLES.S]]]) allowed.push([op, (await c.s.api(jar, op, x ?? a1[op])).ok]);
      await buy(c, g, one(1));
      allowed.push(['cancel', (await c.s.api(c.sales, 'cancel', [String(orders(await c.s.db.events()).at(-1)._id), 'ก'])).ok]);
      c.eq('คำขอรูปแบบเดียวกันสำเร็จเมื่อผู้มีสิทธิ์เป็นคนส่ง (การปฏิเสธข้างบนจึงมาจากสิทธิ์)', allowed.filter((x) => !x[1]), []);
      await balanced(c);
    },
  },

  T16: {
    title: 'บทบาท ระงับ และ logout',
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
      c.ok('ระงับแล้ว session เดิมไม่มีสิทธิ์หลังบ้านและไม่เห็นข้อมูล', off.r === 'G' && off.e.length === 0 && !/stock1|MED-01\//.test(off.raw), `r=${off.r} ${off.e.length} แถว`);
      await refused(c, 'ระงับแล้วรับเข้าไม่ได้', () => c.s.api(j, 'receive', ['MED-01/A', plus(c.D, 180), '1', '1.00']));
      const x = await refused(c, 'ระงับแล้ว login ด้วยรหัสเดิมไม่ได้', () => c.s.api(c.s.jar(), 'login', ['temp1', pw]));
      const w = await refused(c, 'รหัสผิด', () => c.s.api(c.s.jar(), 'login', ['admin', 'รหัสผ่านที่ผิดแน่นอน'])), u = await refused(c, 'ไม่มีบัญชีนี้', () => c.s.api(c.s.jar(), 'login', ['nobody', 'รหัสผ่านที่ผิดแน่นอน']));
      const own = c.s.jar(), nw = await c.s.api(own, 'login', ['temp1', pw + '3']);
      c.ok('ระงับแล้ว login ด้วยรหัสใหม่ก็ยังไม่มีสิทธิ์หลังบ้าน', (await c.s.state(own)).r === 'G' && (await c.s.state(own)).e.length === 0, `HTTP ${nw.status}`);
      c.eq('ข้อความผิดพลาดเหมือนกันทุกกรณี', uniq([x, w, u].map((r) => r.status + r.text)).length, 1);
      const log = (await c.s.db.events()).filter((e) => opOf(e) === 'staff' && args(e)[0] === 'temp1');
      c.eq('audit มีผู้ทำและบทบาทครบ', log.map((e) => [e.w, args(e).at(-1)]), [['admin', ROLES.S], ['admin', ROLES.K], ['admin', ROLES.X]]);
      const t = await a.text();
      c.ok('หน้าจอ audit แสดงการเปลี่ยนบทบาท ไม่แสดงรหัสหรือแฮช', (await a.rows('admin', 'temp1')).length === 3 && (await a.rows('admin', shown(ROLES.X), 'temp1')).length === 1 && !t.includes(secret(log[0]).slice(1, 40)) && !t.includes(pw));
      c.ok('DB ไม่มีรหัสผ่านที่พิมพ์', !JSON.stringify(log).includes(pw));
      await a.shot(c.file('staff.jpg'));
      const s = await c.page(1024, 768, 'sales1'), old = await s.send('Network.getCookies');
      const jar = { cookie: old.cookies.map((k) => `${k.name}=${k.value}`).join('; ') };
      c.eq('cookie ของ session เป็น HttpOnly และ SameSite', old.cookies.map((k) => [k.httpOnly, k.sameSite]), [[true, 'Lax']]);
      c.eq('ก่อน logout ใช้ได้', (await c.s.state({ ...jar })).r, 'S');
      await s.logout();
      c.eq('หลัง logout session เดิมใช้ไม่ได้', (await c.s.state({ ...jar })).r, 'G');
      c.eq('หน้าจอหลังบ้านหายไป', [await s.has('deliver'), await s.has('login'), await s.failed(), (await s.rows()).filter((r) => /^#\d/.test(r)).length], [0, 1, null, 0]);
      const fix = c.s.jar();
      await c.s.state(fix);
      const pre = fix.cookie;
      await c.s.api(fix, 'login', ['sales1', c.s.passwords.sales1]);
      c.ok('login แล้วได้ session id ใหม่', pre !== fix.cookie && (await c.s.state({ cookie: pre })).r === 'G' && (await c.s.state(fix)).r === 'S');
      await Promise.all([a.close(), s.close()]);
    },
  },

  T17: {
    title: 'รับเข้าขัดกันและปรับยอด',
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
      c.eq('บันทึกผู้ทำ เหตุผล และจำนวนมีเครื่องหมาย', [opOf(e), e.w, args(e), moves(e).map((m) => [m.r - FIRST, m.q])], ['adjust', 'stock1', [r3, '-2', 'กล่องชำรุด'], [[3, -2]]]);
      await k.search(r3);
      c.ok('ค้นด้วยรหัสครั้งรับ ประวัติแสดงรับ 5 เหลือ 3 และปรับ -2 พร้อมเหตุผลและผู้ทำ', (await k.rows('#' + r3, 'stock1', SEEN.receive, `${r3} 5`, 'MED-01/A', '5 3')).length === 1 && (await k.rows('#' + e._id, 'stock1', SEEN.adjust, `${r3} -2`, 'กล่องชำรุด')).length === 1, (await k.rows('stock1')).join(' | '));
      await k.shot(c.file('history-mobile.jpg'));
      c.ok('มือถือไม่ล้นแนวนอน', (await k.overflow()) <= 0, `${await k.overflow()}px`);
      await k.search('');
      await k.form('receive', ['MED-01/A', plus(c.D, 180), '4', '6.25']);
      const r = (await c.s.db.events()).at(-1);
      c.eq('รับล็อตเดิมผ่านฟอร์ม แยกครั้งรับและต้นทุน 6.25', [opOf(r), args(r), moves(r)[0].r === r._id], ['receive', ['MED-01/A', plus(c.D, 180), '4', '6.25'], true]);
      await k.form('product', ['MED-07', 'ยาธาตุ, <b>"น้ำขาว"</b>', 'ขวด', '45.29', '3', OPEN.yes]);
      c.ok('เพิ่มสินค้าผ่านฟอร์ม ราคา 45.29', args((await c.s.db.events()).at(-1)).includes('45.29'), JSON.stringify(args((await c.s.db.events()).at(-1))));
      c.ok('ชื่อที่มี HTML แสดงเป็นข้อความ', (await k.text()).includes('<b>"น้ำขาว"</b>'));
      await c.s.api(c.stock, 'receive', ['MED-07/1', plus(c.D, 180), '9', '1.00']);
      const g = await c.page(390, 844);
      await g.setQuantity('MED-07', 3);
      await checkout(g);
      c.eq('ซื้อสินค้าที่ชื่อมีจุลภาคและ HTML ได้ 3 × 45.29 = 135.87', [orders(await c.s.db.events()).map((x) => [total(x), statedTotal(x)]), await g.failed(), (await g.text()).includes(bill(13587))], [[[13587, 13587]], null, true]);
      c.eq('ไม่มี error ใน console', [...k.errors, ...g.errors], []);
      await Promise.all([k.close(), g.close()]);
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
      const look = async () => {
        const jar = await c.s.login('admin'), st = await c.s.state(jar), p = await c.page(1440, 900, 'admin');
        const bills = async (day) => { await p.search(day); return (await p.labels()).find((x) => REPORT.test(x)); };
        const zero = await bills(c.D);
        await p.click(zero);
        const cleared = (await p.labels()).find((x) => REPORT.test(x)), one = await bills(next);
        await p.shot(c.file('sales-report.jpg'));
        await p.close();
        return { status: [o1, o2, o3].map((o) => status(st, o._id)), v: available(st), ledger: ledger(await c.s.db.events()), zero, cleared, one };
      };
      const want = { status: ['COMPLETED', 'CANCELLED', 'PLACED'], v: 8, ledger: { 1: 8, 2: 6, 3: 2, 4: 3, 5: 3 }, zero: report(0, 0), cleared: report(1, 1250), one: report(1, 1250) };
      c.eq('วันสั่ง 0 บิล วันถัดไป 1 บิล 12.50 สถานะและยอดคลังถูก', await look(), want);
      await c.s.restart();
      c.eq('หลัง restart แอปและ MongoDB ได้ผลเดิม', await look(), want);
      await c.s.clock();
    },
  },

  X02: {
    title: 'ชื่อคำสั่งที่ไม่ตรงกับปุ่มบนหน้าจอ',
    async run(c) {
      await c.reset(standard(c.D));
      const guest = c.s.jar();
      await buy(c, c.s.jar(), one(2));
      const a1 = { ...valid(c, String(orders(await c.s.db.events())[0]._id), 'long-enough-' + Math.random()), place: ['ก', '08', line(SKU, 1)] };
      const batch = async (label, jar, names, ops, good) => {
        const before = JSON.stringify(await c.s.db.events()), bad = [], todo = names.flatMap((o) => (ops ?? [Object.keys(OP).find((k) => OP[k] === o[0]) ?? 'place', 'cancel']).map((op) => [o, op])), count = todo.length;
        await Promise.all(Array.from({ length: 8 }, async () => {
          for (let x; (x = todo.shift()); ) {
            const r = await c.s.api(jar, null, [], { form: encodeForm({ ...request(x[1], a1[x[1]]), o: x[0] }) });
            if (!good(r)) bad.push([...x, r.status, r.text.slice(0, 40)]);
          }
        }));
        c.ok(`${label}: ${names.length} ชื่อ ${count} คำขอ`, count > 2 && !bad.length && JSON.stringify(await c.s.db.events()) === before, bad.length ? JSON.stringify(bad.slice(0, 5)) : 'ข้อมูลใน DB เหมือนเดิมทุกตัวอักษร');
      };
      const refuse = (r) => r.status >= 400 && r.status < 500 && r.text.startsWith(FAIL), noEffect = (r) => !r.ok && r.status < 500, quiet = (r) => r.status < 500;
      const early = (x) => (x[0] ?? '1') < 'G', near = (html) => { const all = [...html.matchAll(/value='([^']*)'/g)].map((m) => m[1]), out = new Set(); for (const b of all) { const z = [...b]; for (let k = 1; k < Math.min(z.length, 7); k++) out.add(z.slice(k).join('')); out.add(z.slice(0, -1).join('')); } for (const x of html.split("'")) out.add(x); for (const b of all) out.delete(b); return [...out]; };
      await batch('Guest ส่งชื่อที่เป็นแค่การดูหน้าเว็บ ไม่มีผลกับข้อมูล', guest, ['K', 'K>', 'Kx', 'd', 'd>ยอดขาย 0 บิล 0.00', '2', '}', '2e>ยกเลิก CANCELLED'], ['staff', 'cancel', 'product'], noEffect);
      const loose = c.s.jar();
      await batch('Guest ส่งชื่อที่ server ถือเป็นการออกจากระบบ ไม่มีผลกับข้อมูล', loose, ['', '-', ' e>ยกเลิก CANCELLED', '>', '<', '\ne>ยกเลิก CANCELLED', '0.00', '1', 'A', 'C', 'C>ออก', '?0', '#', '.', '\n' + ROLES.A, 'D', 'E', 'F', 'F>x', LABEL.login + ' '], ['staff', 'cancel', 'product'], quiet);
      c.eq('หลังจากนั้นยังเป็น Guest ที่ไม่เห็นบิลใด', [(await c.s.state(loose)).r, (await c.s.state(loose)).e.length], ['G', 0]);
      await batch('Guest ส่งชื่อคำสั่งที่ไม่มีสิทธิ์หรือสะกดไม่ตรง ถูกปฏิเสธ', guest, ['e', 'n', 'l', 't', 'c', 'k', 'o', 'R', 'null', 'PLACED', LABEL.place, LABEL.place + '0.00', 'R>x', LABEL.cancel, LABEL.cancel + ' ', 'e>CANCELLED', ...Object.values(ROLES), LABEL.deliver, OPEN.no, HOLD.off, 'x', `${LABEL.cancel}'><e`, `${LABEL.place}0.00\n${LABEL.cancel}`, "n' value='" + LABEL.look, "n'" + LABEL.look + "'", 'n placeholder=ชื่อ/SKU', 'name=. value=', 'text', 'post action=?0', 'Zx', 'jx'], ['staff', 'cancel', 'product'], refuse);
      await batch('Admin ส่งชื่อคำสั่งที่ไม่มีบนหน้าจอ ถูกปฏิเสธ', c.admin, ['e', 'n', 'S', 'Sale', 'n>Sale', 'n>Admin', 'nC>Sale ', 'nC>Admin', 'nStockSale>Admin', 'e>CANCELLED', ROLES.S + '\n' + ROLES.A, 'Zx', "nC>Sale' x='", 'name=. value='], ['staff', 'cancel'], refuse);
      for (const [who, jar] of [['Guest', guest], ['Sales', c.sales], ['Stock', c.stock], ['Admin', c.admin]]) {
        const all = near((await c.s.state(jar)).raw);
        await batch(`${who} ส่งข้อความทุกช่วงที่ตัวตรวจชื่อปุ่มอาจเข้าใจผิดจากหน้าเว็บของตัวเอง ไม่มีผล`, jar, all.filter((x) => !early(x)), ['cancel'], noEffect);
        const own = c.s.jar();
        if (who !== 'Guest') await c.s.api(own, 'login', [{ Sales: 'sales1', Stock: 'stock1', Admin: 'admin' }[who], c.s.passwords[{ Sales: 'sales1', Stock: 'stock1', Admin: 'admin' }[who]]]);
        await batch(`${who} ส่งข้อความที่ server ถือเป็นการออกจากระบบ ไม่มีผลกับข้อมูล`, own, all.filter(early), ['cancel'], quiet);
      }
      await balanced(c);
    },
  },

  X01: {
    title: 'หน้าจอทุกขนาดและ XSS',
    async run(c) {
      const evil = '<img src=x onerror=alert(1)>"\'';
      await c.reset(standard(c.D));
      await c.s.api(c.stock, 'product', ['MED-02', evil, evil, '9.99', '5', OPEN.yes]);
      await c.s.api(c.stock, 'receive', ['MED-02/Z', plus(c.D, 200), '5', '1.00']);
      await c.s.api(c.stock, 'hold', ['MED-01/A', HOLD.on, evil + ' </script><script>alert(2)</script>']);
      const g = await c.page(360, 740);
      await g.setQuantity('MED-02', 1);
      await checkout(g, evil, evil);
      c.ok('สั่งซื้อด้วยชื่อที่มี HTML ได้', orders(await c.s.db.events()).length === 1, String(await g.failed()));
      const sneak = await c.s.api(c.s.jar(), null, [], { form: encodeForm({ items: [[SKU, '1'], ['MED-02', '1']], o: `${LABEL.place}22.49\n<img src=x onerror=alert(3)>\n081`, a: [] }) });
      c.ok('ซ่อน HTML ไว้หลังการขึ้นบรรทัดใหม่ในช่องคำสั่ง: ถูกปฏิเสธ หรือเก็บแบบไม่เป็นแท็ก', sneak.status < 500 && !JSON.stringify((await c.s.db.events()).map(({ h, ...e }) => e)).includes('<img'), `HTTP ${sneak.status}`);
      await c.s.api(c.sales, 'cancel', [String(orders(await c.s.db.events())[0]._id), evil]);
      for (const who of ['admin', 'sales1', 'stock1']) {
        const p = await c.page(1440, 900, who);
        c.eq(`${who}: HTML แสดงเป็นข้อความ ไม่มีแท็กที่ผู้ใช้ใส่และไม่มี alert`, [p.alerts, await p.eval(() => document.querySelectorAll('img,script,b').length), (await p.text()).includes('<img src=x onerror=alert(1)>')], [[], 0, true]);
        for (const [w, h] of [[1024, 768], [390, 844], [360, 740]]) {
          await p.size(w, h);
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
