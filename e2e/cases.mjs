import http from 'node:http';
import { sleep } from './stack.mjs';

const SKU = 'MED-01';
export const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const range = (n) => [...Array(n).keys()];
const cuts = (e) => e.m.map((m) => [m.r, m.l, -m.q, m.c]);
const cost = (e) => e.m.reduce((a, m) => a - m.q * m.c, 0);
const total = (e) => e.l.reduce((a, l) => a + l[1] * l[2], 0);
const uniq = (a) => [...new Set(a)];

const event = (_id, t, o, w, b, m = []) => ({ _id, t, w, o, b, m });
const product = (id, t, n, d, p = 1250, m = 5, a = true) => event(id, t, 'p', 'stock1', { n, d, u: 'กล่อง', p, m, a });
const receipt = (id, t, l, e, q, c) => event(id, t, 'r', 'stock1', { l, e, q, c }, [{ r: id, l, q, c }]);

export const standard = (D) => [
  product(0, plus(D, -60) + 'T08:00:00', SKU, 'พาราเซตามอล 500 มก.'),
  receipt(1, plus(D, -50) + 'T09:00:00', 'MED-01/X', D, 8, 500),
  receipt(2, plus(D, -40) + 'T09:00:00', 'MED-01/Q', plus(D, 90), 6, 550),
  receipt(3, plus(D, -30) + 'T09:00:00', 'MED-01/A', plus(D, 180), 5, 600),
  receipt(4, plus(D, -20) + 'T09:00:00', 'MED-01/B', plus(D, 10), 4, 700),
  receipt(5, plus(D, -10) + 'T09:00:00', 'MED-01/A', plus(D, 180), 3, 800),
  event(6, plus(D, -9) + 'T09:00:00', 'h', 'stock1', { n: 'MED-01/Q', h: true, x: 'รอผลตรวจคุณภาพ' }),
];
const second = (D, q = 1, p = 2000) => [product(7, plus(D, -8) + 'T08:00:00', 'MED-02', 'วิตามินซี', p, 0), receipt(8, plus(D, -7) + 'T09:00:00', 'MED-02/Z', plus(D, 200), q, 900)];

export const ledger = (events) => {
  const r = {};
  for (const e of events) for (const m of e.m) r[m.r] = (r[m.r] || 0) + m.q;
  return r;
};

const buy = (c, jar, lines, key = 'k-' + Math.random(), extra = {}) => c.s.api(jar, 'PLACED', { k: key, n: 'ลูกค้าทดสอบ', f: '0812345678', l: lines, ...extra });
const mine = (r) => r.json?.e.filter((e) => e.o === 'PLACED') || [];
const v = (st, sku = SKU) => st.p.find((p) => p.n === sku)?.v;
const orders = (ev) => ev.filter((e) => e.o === 'PLACED');

async function refused(c, label, call, ...words) {
  const before = (await c.s.db.events()).length, r = await call(), after = (await c.s.db.events()).length;
  const good = r.status >= 400 && r.status < 500 && after === before && words.every((w) => r.text.includes(w));
  c.ok(label, good, `HTTP ${r.status} "${r.text.slice(0, 90)}" เหตุการณ์ ${before}→${after}`);
  return r;
}

async function balanced(c, label = 'ยอดทุกครั้งรับ = ผลรวมความเคลื่อนไหวใน DB และไม่ติดลบ') {
  const st = await c.s.state(c.admin), sum = ledger(await c.s.db.events());
  const app = Object.fromEntries(st.e.filter((e) => e.o === 'r').map((e) => [e._id, e.q]));
  c.eq(label, app, sum);
  c.ok('ไม่มีครั้งรับใดติดลบ', Object.values(sum).every((q) => q >= 0), JSON.stringify(sum));
}

async function checkout(p, name = 'สมหญิง ใจดี', phone = '0898765432') {
  await p.fill('ชื่อ', name);
  await p.fill('เบอร์โทร', phone);
  await p.click('สั่งซื้อ');
}
const cart = (p) => p.eval(() => [...document.querySelectorAll('tr input[type=number]')].filter((e) => e.offsetParent && [...e.closest('tr').querySelectorAll('button')].some((b) => b.innerText.trim() === 'ลบ')).map((e) => +e.value));

export const cases = {
  S00: {
    shard: 'time', title: 'ข้อมูลตั้งต้นที่ใส่ตรงลง DB ตรงกับที่แอปเขียนเองผ่าน API เมื่อย้อนเวลา',
    async run(c) {
      await c.reset([]);
      const want = standard(c.D), k = c.stock;
      for (const e of want) {
        await c.s.clock(e.t);
        const r = await c.s.api(k, e.o, e.b);
        if (!r.ok) c.ok(`${e.o} ผ่าน API`, false, r.text);
      }
      await c.s.clock();
      const got = (await c.s.db.events()).filter((e) => e.o !== 'u');
      const shape = (e) => ({ _id: e._id, day: e.t.slice(0, 10), w: e.w, o: e.o, b: e.b, m: e.m });
      c.eq('เหตุการณ์ที่แอปเขียน = ชุดข้อมูลตั้งต้น', got.map(shape), want.map(shape));
      c.eq('พร้อมขายจากข้อมูลที่แอปเขียนเอง', v(await c.s.state(k)), 12);
    },
  },

  T01: {
    shard: 'ui', title: 'ตะกร้า',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D)]);
      const n = (await c.s.db.events()).length;
      for (const [label, w, h] of [['เดสก์ท็อป', 1440, 900], ['มือถือ', 390, 844]]) {
        const p = await c.page(w, h);
        await p.fill('ค้นหา', 'med-01');
        c.eq(`${label}: ค้นด้วย SKU ตัวพิมพ์เล็ก`, (await p.rows('พร้อมขาย')).length, 1);
        await p.fill('ค้นหา', 'ตามิน');
        c.ok(`${label}: ค้นด้วยบางส่วนของชื่อ`, (await p.rows('พร้อมขาย')).every((r) => r.includes('วิตามินซี')) && (await p.rows('พร้อมขาย')).length === 1, (await p.rows('พร้อมขาย')).join(' | '));
        await p.fill('ค้นหา', '');
        for (const _ of range(3)) await p.click('เพิ่ม', ['12.50']);
        c.eq(`${label}: เพิ่ม 3`, await cart(p), [3]);
        for (const _ of range(4)) await p.click('เพิ่ม', ['12.50']);
        c.eq(`${label}: เพิ่มอีก 4 รวมเป็นบรรทัดเดียว`, await cart(p), [7]);
        c.ok(`${label}: ยอดรวม 87.50`, (await p.text()).includes('รวม 87.50'));
        await p.shot(c.file(`cart-${w}.jpg`));
        await p.reload();
        c.eq(`${label}: รีเฟรชแล้วยังอยู่`, await cart(p), [7]);
        await p.qty(2);
        c.ok(`${label}: ลดเหลือ 2 ยอด 25.00`, (await p.text()).includes('รวม 25.00'));
        await p.click('ลบ');
        c.eq(`${label}: ลบแล้วว่าง`, await cart(p), []);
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
      const k = await c.page(1440, 900, 'stock1');
      c.eq('X หมดอายุ', (await k.rows('R1', 'MED-01/X', 'หมดอายุ')).length, 1);
      c.eq('Q ถูกกัก', (await k.rows('R2', 'MED-01/Q', 'ถูกกัก')).length, 1);
      c.eq('B ใกล้หมดอายุ', (await k.rows('R4', 'MED-01/B', 'ใกล้หมดอายุ')).length, 1);
      c.eq('A ไม่มีป้ายเตือน', (await Promise.all(['หมดอายุ', 'ถูกกัก', 'ใกล้หมดอายุ'].map((x) => k.rows('MED-01/A', x)))).flat().length, 0);
      c.ok('ยอดจริง 26 พร้อมขาย 12', (await k.rows(SKU, '26', '12')).length > 0, (await k.rows(SKU)).slice(0, 3).join(' | '));
      c.eq('ยังไม่เตือนใกล้หมด', (await k.rows(SKU, 'ใกล้หมด')).length, 0);
      await k.shot(c.file('stock-before.jpg'));
      const g = await c.page(390, 844);
      for (const _ of range(7)) await g.click('เพิ่ม', ['12.50']);
      await checkout(g);
      const ev = await c.s.db.events(), o = orders(ev)[0];
      c.eq('ไม่มีข้อความผิดพลาด', g.alerts, []);
      c.eq('มี order เดียว', orders(ev).length, 1);
      c.eq('ตัด R03×5 และ R04×2', cuts(o), [[3, 'MED-01/A', 5, 600], [4, 'MED-01/B', 2, 700]]);
      c.eq('ต้นทุน 44.00', cost(o), 4400);
      c.eq('ยอดบิล 87.50', total(o), 8750);
      c.ok('ใบยืนยันมีเลข ยอด และสถานะ', (await g.rows('#' + o._id, '87.50', 'PLACED')).length === 1, (await g.rows('#' + o._id)).join(' | '));
      c.eq('ตะกร้าถูกล้าง', await cart(g), []);
      await g.shot(c.file('receipt-mobile.jpg'));
      await g.reload();
      c.eq('รีเฟรชแล้วยังดูใบยืนยันได้', (await g.rows('#' + o._id)).length, 1);
      await k.reload();
      c.ok('ยอดจริง 19 พร้อมขาย 5 เตือนใกล้หมด', (await k.rows(SKU, '19', '5', 'ใกล้หมด')).length > 0, (await k.rows(SKU)).slice(0, 3).join(' | '));
      await k.shot(c.file('stock-after.jpg'));
      const a = await c.page(1440, 900, 'admin');
      c.ok('Admin เห็นต้นทุนรวม 44.00', (await a.rows('#' + o._id, '87.50', '44.00')).length > 0, (await a.rows('#' + o._id)).join(' | '));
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
      await buy(c, g, [[SKU, 10, 1250]]);
      const o = orders(await c.s.db.events())[0];
      c.eq('ตัด R03×5 R04×4 R05×1', cuts(o), [[3, 'MED-01/A', 5, 600], [4, 'MED-01/B', 4, 700], [5, 'MED-01/A', 1, 800]]);
      c.eq('ต้นทุน 66.00', cost(o), 6600);
      await c.s.api(c.stock, 'r', { l: 'MED-01/AB', e: plus(c.D, 100), q: 9, c: 100 });
      await buy(c, g, [[SKU, 3, 1250]]);
      const o2 = orders(await c.s.db.events())[1];
      await buy(c, g, [[SKU, 2, 1250]]);
      const o3 = orders(await c.s.db.events())[2];
      const k = await c.page(1440, 900, 'stock1');
      await k.fill('กรอง', 'MED-01/A');
      const t = await k.text(), row = await k.rows('#' + o._id, 'R3 MED-01/A 5'.split(' ')[1]);
      c.ok('พบ order แรก แยกการตัด A สองครั้ง', row.some((r) => /R3 MED-01\/A 5/.test(r) && /R5 MED-01\/A 1/.test(r)), row.join(' | '));
      c.ok('order ที่ตัด A บางส่วนก็พบ', (await k.rows('#' + o2._id)).length > 0, JSON.stringify(cuts(o2)));
      c.ok('order ที่ใช้ล็อต AB เท่านั้นไม่ปน', (await k.rows('#' + o3._id)).length === 0, JSON.stringify(cuts(o3)));
      c.ok('Stock ไม่เห็นข้อมูลลูกค้า', !t.includes('ลูกค้าทดสอบ') && !t.includes('0812345678'));
      await k.shot(c.file('trace.jpg'));
      await c.s.api(c.sales, 'CANCELLED', { i: o._id, x: 'ทดสอบ' });
      await k.reload();
      await k.fill('กรอง', 'MED-01/A');
      c.ok('order ยกเลิกยังค้นพบพร้อมสถานะ', (await k.rows('#' + o._id, 'CANCELLED', 'MED-01/A')).length > 0);
      await k.close();
      await balanced(c);
    },
  },

  T04: {
    shard: 'api', title: 'เวลารับเท่ากัน ใช้รหัสตัดสิน',
    async run(c) {
      const same = plus(c.D, -25) + 'T09:00:00';
      const runs = [];
      for (const i of range(10)) {
        const base = standard(c.D).map((e) => (e._id === 3 || e._id === 4 ? { ...e, t: same } : e));
        await c.reset(i % 2 ? base : [...base].reverse());
        await buy(c, c.s.jar(), [[SKU, 1, 1250]]);
        runs.push(cuts(orders(await c.s.db.events())[0]).map((x) => x[0]).join());
      }
      c.eq('10 รอบ (สลับลำดับที่ใส่ DB) ตัด R03 ก่อนทุกครั้ง', runs, range(10).map(() => '3'));
      const early = standard(c.D).map((e) => (e._id === 5 ? { ...e, t: plus(c.D, -45) + 'T09:00:00' } : e));
      await c.reset(early);
      await buy(c, c.s.jar(), [[SKU, 4, 1250]]);
      c.eq('เวลารับมาก่อนรหัส: R05 ที่รับก่อนถูกตัดก่อน', cuts(orders(await c.s.db.events())[0]).map((x) => [x[0], x[2]]), [[5, 3], [3, 1]]);
    },
  },

  T05: {
    shard: 'ui', title: 'ของไม่พอ',
    async run(c) {
      await c.reset([...standard(c.D), ...second(c.D, 1)]);
      const g = c.s.jar(), before = ledger(await c.s.db.events());
      await refused(c, 'สั่ง 13 จากพร้อมขาย 12', () => buy(c, g, [[SKU, 13, 1250]]), SKU);
      await refused(c, 'สั่ง 2 ร่วมกับ MED-02 ที่มีไม่พอ', () => buy(c, g, [[SKU, 2, 1250], ['MED-02', 2, 2000]]), 'MED-02');
      await refused(c, 'SKU ซ้ำสองบรรทัดรวมเกินของ', () => buy(c, g, [[SKU, 7, 1250], [SKU, 6, 1250]]), SKU);
      c.eq('ยอดทุก SKU คงเดิม', ledger(await c.s.db.events()), before);
      const p = await c.page(390, 844);
      await p.click('เพิ่ม', ['12.50']);
      await p.qty(13);
      await checkout(p);
      c.ok('หน้าจอแจ้ง SKU ที่ต้องแก้', p.alerts.some((a) => a.includes(SKU)), p.alerts.join(' | '));
      c.eq('ตะกร้ายังอยู่', await cart(p), [13]);
      c.eq('ยังไม่มี order', orders(await c.s.db.events()).length, 0);
      await p.qty(12);
      await p.click('สั่งซื้อ');
      c.eq('แก้เป็น 12 แล้วสั่งได้โดยไม่ต้องกรอกชื่อใหม่', orders(await c.s.db.events()).length, 1);
      await p.reload();
      c.ok('ของหมดแล้วกดเพิ่มไม่ได้', (await p.rows('12.50', 'หมด')).length > 0 && (await p.buttons('เพิ่ม', ['12.50'])) === 0, (await p.rows('12.50')).join(' | '));
      await p.close();
    },
  },

  T06: {
    shard: 'ui', title: 'ราคาเปลี่ยนระหว่างมีตะกร้า',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), [[SKU, 1, 1250]]);
      const old = orders(await c.s.db.events())[0];
      const g = await c.page(1024, 768);
      for (const _ of range(7)) await g.click('เพิ่ม', ['12.50']);
      const k = await c.page(1440, 900, 'stock1');
      await k.click('แก้ไข', [SKU]);
      await k.form('บันทึกสินค้า', [null, null, null, '13.00']);
      const pe = (await c.s.db.events()).filter((e) => e.o === 'p');
      c.eq('ราคาใหม่บันทึกจากฟอร์ม ค่าอื่นคงเดิม', pe.at(-1).b, { ...pe[0].b, p: 1300 });
      const n = (await c.s.db.events()).length;
      await checkout(g);
      c.ok('แจ้งว่าราคาเปลี่ยน', g.alerts.length === 1 && g.alerts[0].includes(SKU), g.alerts.join(' | '));
      c.eq('ยังไม่ตัดของ', (await c.s.db.events()).length, n);
      c.ok('แสดงยอดใหม่ 91.00', (await g.text()).includes('รวม 91.00'));
      await g.shot(c.file('price-changed.jpg'));
      await g.click('สั่งซื้อ');
      const o = orders(await c.s.db.events());
      c.eq('ยืนยันใหม่ได้บิล 91.00', o.slice(1).map(total), [9100]);
      c.eq('บิลเก่ายังเป็น 12.50', [total(o[0]), o[0].l[0][2]], [1250, old.l[0][2]]);
      const a = await c.page(1440, 900, 'admin');
      c.ok('หน้าจอบิลเก่ายัง 12.50', (await a.rows('#' + old._id, '12.50')).length > 0);
      c.ok('audit มีผู้เปลี่ยนราคา', pe.at(-1).w === 'stock1');
      await Promise.all([g.close(), k.close(), a.close()]);
    },
  },

  T07: {
    shard: 'api', title: 'ข้อมูลผิดรูปแบบ',
    async run(c) {
      await c.reset([...standard(c.D), product(7, plus(c.D, -8) + 'T08:00:00', 'MED-09', 'ปิดขาย', 1000, 0, false), receipt(8, plus(c.D, -7) + 'T09:00:00', 'MED-09/Z', plus(c.D, 200), 5, 100)]);
      const g = c.s.jar();
      for (const q of [0, -1, 1.5, '1', 99999999999, null, true, [1]]) await refused(c, `จำนวน ${JSON.stringify(q)}`, () => buy(c, g, [[SKU, q, 1250]]));
      await refused(c, 'SKU ปิดขาย', () => buy(c, g, [['MED-09', 1, 1000]]), 'MED-09');
      await refused(c, 'SKU ไม่มีจริง', () => buy(c, g, [['NOPE', 1, 1]]));
      await refused(c, 'ตะกร้าว่าง', () => buy(c, g, []));
      await refused(c, 'แก้ราคาเป็น 0.01', () => buy(c, g, [[SKU, 1, 1]]), SKU);
      const before = (await c.s.db.events()).length, r = await buy(c, g, [[SKU, 1, 1250]], 'z1', { z: 1, total: 1 }), added = orders(await c.s.db.events());
      c.ok('ใส่ยอดรวมปลอมมาเอง: ถูกปฏิเสธหรือไม่มีผลต่อราคา', (r.status >= 400 && added.length === 0) || total(added[0]) === 1250, `HTTP ${r.status} เหตุการณ์ ${before}→${(await c.s.db.events()).length}`);
      await refused(c, 'ไม่มีชื่อ', () => c.s.api(g, 'PLACED', { k: 'a', n: ' ', f: '0812345678', l: [[SKU, 1, 1250]] }));
      await refused(c, 'ไม่มีเบอร์', () => c.s.api(g, 'PLACED', { k: 'a', n: 'ก', f: '', l: [[SKU, 1, 1250]] }));
      await refused(c, 'ไม่มี key', () => c.s.api(g, 'PLACED', { n: 'ก', f: '0812345678', l: [[SKU, 1, 1250]] }));
      for (const b of ['', '{', '[]', '{"k":{"$gt":""},"n":"ก","f":"0812345678","l":[["MED-01",1,1250]]}']) await refused(c, `body ${b || 'ว่าง'}`, () => c.s.api(g, 'PLACED', b));
      const P = { n: 'MED-03', d: 'ก', u: 'ข', p: 100, m: 0, a: true }, R = { l: 'MED-01/N', e: plus(c.D, 30), q: 1, c: 100 };
      for (const [k, x] of [['p', 0], ['p', -5], ['p', 1.5], ['p', '100'], ['m', -1], ['a', 'yes'], ['n', 'มี ช่องว่าง'], ['n', '<b>'], ['d', ' '], ['u', ''], ['d', undefined]]) await refused(c, `สินค้า ${k}=${JSON.stringify(x)}`, () => c.s.api(c.stock, 'p', { ...P, [k]: x }));
      for (const [k, x] of [['q', 0], ['q', -1], ['q', 2.5], ['c', -1], ['e', c.D], ['e', plus(c.D, -1)], ['e', '2027-02-30'], ['e', 'zzzz'], ['l', 'NOPE/A'], ['l', 'MED-01'], ['l', 'MED-01/'], ['l', 'MED-01/A"onclick='], ['q', undefined]]) await refused(c, `รับเข้า ${k}=${JSON.stringify(x)}`, () => c.s.api(c.stock, 'r', { ...R, [k]: x }));
      c.eq('ยอดสุดท้ายไม่เปลี่ยนจากคำขอผิด', v(await c.s.state(c.stock)), 12 - added.reduce((a, o) => a + o.l[0][1], 0));
      c.ok('ระบบยังอ่านข้อมูลได้ทุกบทบาทหลังคำขอผิด', (await Promise.all([g, c.stock, c.sales, c.admin].map((j) => c.s.api(j, 'g')))).every((r) => r.ok));
    },
  },

  T08: {
    shard: 'api', title: 'กดซ้ำพร้อมกัน 5 ครั้ง',
    async run(c) {
      const rounds = [];
      for (const i of range(10)) {
        await c.reset(standard(c.D));
        const g = c.s.jar();
        await c.s.api(g, 'g');
        const rs = await Promise.all(range(5).map(() => buy(c, { ...g }, [[SKU, 7, 1250]], 'same')));
        const again = await buy(c, g, [[SKU, 7, 1250]], 'same');
        const reordered = await c.s.api(g, 'PLACED', JSON.stringify({ l: [[SKU, 7, 1250]], f: '0812345678', n: 'ลูกค้าทดสอบ', k: 'same' }));
        const ev = await c.s.db.events(), ids = [...rs, again, reordered].map((r) => mine(r).map((e) => e._id).join());
        const changed = await buy(c, g, [[SKU, 6, 1250]], 'same');
        const end = await c.s.db.events();
        rounds.push({ status: uniq([...rs, again, reordered].map((r) => r.status)), id: uniq(ids).length, orders: orders(end).length, cut: 12 - v(await c.s.state(c.stock)), changed: changed.status >= 400 && end.length === ev.length });
        if (i === 9) {
          const other = c.s.jar(), r = await buy(c, other, [[SKU, 1, 1250]], 'same');
          c.ok('ผู้ซื้อคนอื่นใช้ key เดียวกันได้บิลของตัวเอง', r.ok && mine(r).length === 1 && mine(r)[0]._id !== +ids[0], `HTTP ${r.status}`);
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
      await Promise.all(jars.map((j) => c.s.api(j, 'g')));
      c.eq('20 session ไม่ซ้ำกัน', uniq(jars.map((j) => j.cookie)).length, 20);
      for (const _ of range(10)) {
        await c.reset(standard(c.D));
        const rs = await Promise.all(jars.map((j, i) => buy(c, j, [[SKU, 1, 1250]], 'k' + i)));
        const ev = await c.s.db.events(), sum = ledger(ev), bad = rs.filter((r) => !r.ok);
        rounds.push([rs.length - bad.length, bad.length, bad.every((r) => r.status < 500 && r.text.includes(SKU)), orders(ev).length, v(await c.s.state(c.stock)), Object.values(sum).reduce((a, b) => a + b), Math.min(...Object.values(sum)) >= 0, uniq(ev.map((e) => e._id)).length === ev.length]);
      }
      c.eq('10 รอบ: สำเร็จ 12, ไม่พอ 8, บิล 12, พร้อมขาย 0, ยอดจริง 14, ไม่ติดลบ', rounds, range(10).map(() => [12, 8, true, 12, 0, 14, true, true]));
      await balanced(c);
    },
  },

  T10: {
    shard: 'time', title: 'ล้มกลางการเขียน',
    async run(c) {
      await c.reset(standard(c.D));
      const g = c.s.jar(), before = await c.s.db.events();
      await c.s.api(g, 'g');
      const point = (mode) => c.s.db.cmd({ configureFailPoint: 'hangAfterCollectionInserts', mode, data: { collectionNS: 'a.a' } }, 'admin');
      const hung = async () => { for (const _ of range(50)) { if ((await c.s.logs('d')).split('\n').some((l) => l.includes('"id":20289') && !c.seen.has(l) && c.seen.add(l))) return true; await sleep(100); } return false; };
      await point('alwaysOn');
      const call = buy(c, g, [[SKU, 7, 1250]], 'crash').catch((e) => ({ status: 0, text: String(e) }));
      c.ok('log ของ MongoDB ยืนยันว่า insert เริ่มแล้วแต่ยังไม่ commit', await hung(), 'hangAfterCollectionInserts (id 20289)');
      await c.s.killDb();
      const r = await call;
      c.ok('คำขอที่ล้มไม่ตอบว่าสำเร็จและไม่มีรายละเอียดภายใน', !(r.status >= 200 && r.status < 300) && !/exception|mongo|at /i.test(r.text), `HTTP ${r.status} ${r.text}`);
      c.eq('อ่าน DB ใหม่: ไม่มีข้อมูลขายค้าง', await c.s.db.events(), before);
      c.eq('พร้อมขายยัง 12', v(await c.s.state(c.stock)), 12);
      const again = [await buy(c, g, [[SKU, 7, 1250]], 'crash'), await buy(c, g, [[SKU, 7, 1250]], 'crash')];
      c.eq('ลองคำขอเดิมอีกสองครั้งได้บิลเดียว', [again.map((x) => x.status), orders(await c.s.db.events()).length], [[200, 200], 1]);
      await c.reset(standard(c.D));
      await point('alwaysOn');
      const cut = new AbortController(), lost = buy.call(null, { s: { api: (j, o, b) => c.s.api(j, o, b, { signal: cut.signal }) } }, g, [[SKU, 7, 1250]], 'lost').catch(() => 'หลุด');
      await hung();
      cut.abort();
      c.eq('ลูกค้าหลุดก่อนได้คำตอบ', await lost, 'หลุด');
      await point('off');
      const after = await buy(c, g, [[SKU, 7, 1250]], 'lost');
      c.eq('คำตอบหายแต่บันทึกแล้ว: ส่งซ้ำได้บิลเดิมใบเดียว', [after.status, orders(await c.s.db.events()).length], [200, 1]);
      await balanced(c);
    },
  },

  T11: {
    shard: 'ui', title: 'ยกเลิกแล้วคืนครั้งรับเดิม',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), [[SKU, 7, 1250]]);
      const o = orders(await c.s.db.events())[0], p = await c.page(390, 844, 'sales1');
      await p.fill('กรอง', '#' + o._id);
      c.ok('Sales ค้นด้วยเลข order', (await p.rows('#' + o._id, 'PLACED', '87.50')).length === 1);
      p.answers.push('ลูกค้าเปลี่ยนใจ');
      await p.click('ยกเลิก', ['#' + o._id]);
      const ev = await c.s.db.events(), x = ev.at(-1);
      c.eq('เหตุการณ์ยกเลิกมีผู้ทำและเหตุผล', [x.o, x.w, x.b], ['CANCELLED', 'sales1', { i: o._id, x: 'ลูกค้าเปลี่ยนใจ' }]);
      const L = ledger(ev);
      c.eq('R03=5 R04=4 R05=3', [L[3], L[4], L[5]], [5, 4, 3]);
      c.eq('พร้อมขาย 12', v(await c.s.state(c.stock)), 12);
      await refused(c, 'ยกเลิกซ้ำครั้งที่สอง', () => c.s.api(c.sales, 'CANCELLED', { i: o._id, x: 'ซ้ำ' }));
      await refused(c, 'ยกเลิกแล้วส่งมอบไม่ได้', () => c.s.api(c.sales, 'COMPLETED', { i: o._id }));
      c.eq('ไม่มีการคืนซ้ำ', ledger(await c.s.db.events()), L);
      c.eq('ข้อมูลการตัดเดิมยังอยู่', cuts((await c.s.db.events()).find((e) => e._id === o._id)), cuts(o));
      await p.reload();
      c.ok('หน้าจอแสดง CANCELLED และไม่มีปุ่มแล้ว', (await p.rows('#' + o._id, 'CANCELLED')).length > 0 && (await p.buttons('ยกเลิก')) === 0);
      await refused(c, 'ยกเลิกโดยไม่มีเหตุผล', async () => { await buy(c, c.s.jar(), [[SKU, 1, 1250]]); return c.s.api(c.sales, 'CANCELLED', { i: orders(await c.s.db.events()).at(-1)._id, x: ' ' }); }).catch(() => {});
      await p.close();
      await balanced(c);
    },
  },

  T12: {
    shard: 'ui', title: 'กักล็อตก่อนส่งมอบ',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), [[SKU, 7, 1250]]);
      const o = orders(await c.s.db.events())[0], k = await c.page(1440, 900, 'stock1');
      k.answers.push('พบรอยรั่ว');
      await k.click('กัก', ['R3', 'MED-01/A']);
      const h = (await c.s.db.events()).at(-1);
      c.eq('บันทึกผู้กักและเหตุผล', [h.o, h.w, h.b], ['h', 'stock1', { n: 'MED-01/A', h: true, x: 'พบรอยรั่ว' }]);
      c.ok('A ถูกกักทั้งสองครั้งรับ', (await k.rows('R3', 'ถูกกัก')).length > 0 && (await k.rows('R5', 'ถูกกัก')).length > 0);
      const s = await c.page(1024, 768, 'sales1');
      await s.click('ส่งมอบ', ['#' + o._id]);
      c.ok('ส่งมอบถูกปฏิเสธพร้อมข้อความ', s.alerts.length === 1, s.alerts.join(' | '));
      c.eq('ไม่มีเหตุการณ์ส่งมอบ', (await c.s.db.events()).filter((e) => e.o === 'COMPLETED').length, 0);
      s.answers.push('ล็อตถูกกัก');
      await s.click('ยกเลิก', ['#' + o._id]);
      const sum = Object.values(ledger(await c.s.db.events())).reduce((a, b) => a + b);
      c.eq('ยอดจริง 26 พร้อมขาย 4', [sum, v(await c.s.state(c.stock))], [26, 4]);
      await c.s.api(c.stock, 'r', { l: 'MED-01/A', e: plus(c.D, 180), q: 2, c: 900 });
      c.eq('รับล็อตที่ถูกกักเพิ่ม ยังขายไม่ได้', v(await c.s.state(c.stock)), 4);
      await k.reload();
      k.answers.push('ตรวจแล้วปกติ');
      await k.click('ปลดกัก', ['R5', 'MED-01/A']);
      c.eq('ปลดกักแล้วขายได้ทุกครั้งรับของล็อต', v(await c.s.state(c.stock)), 14);
      await Promise.all([k.close(), s.close()]);
      await balanced(c);
    },
  },

  T13: {
    shard: 'time', title: 'ล็อตหมดอายุตามเวลาระบบ',
    async run(c) {
      await c.reset(standard(c.D));
      await buy(c, c.s.jar(), [[SKU, 7, 1250]]);
      const o = orders(await c.s.db.events())[0], B = plus(c.D, 10);
      await c.s.clock(plus(c.D, 9) + 'T23:59:50');
      c.eq('23:59:50 ของ D+9 B ยังขายได้', v(await c.s.state(c.stock)), 5);
      const t = await c.s.clock(B + 'T00:00:00');
      c.ok('นาฬิกาแอปอยู่ที่ D+10 หลังเที่ยงคืน', t.startsWith(B + 'T00:00'), t);
      c.eq('B หมดอายุทันที เหลือขาย 3', v(await c.s.state(c.stock)), 3);
      await refused(c, 'ส่งมอบไม่ได้', () => c.s.api(c.sales, 'COMPLETED', { i: o._id }));
      await c.s.api(c.sales, 'CANCELLED', { i: o._id, x: 'ล็อตหมดอายุ' });
      const ev = await c.s.db.events(), L = ledger(ev);
      c.eq('คืนครบ แต่พร้อมขาย 8 เฉพาะ A', [L[3], L[4], L[5], v(await c.s.state(c.stock))], [5, 4, 3, 8]);
      const p = await c.page(1440, 900, 'stock1');
      c.ok('หน้าจอใช้เวลา server: B ขึ้นหมดอายุ', (await p.rows('R4', 'MED-01/B', 'หมดอายุ')).length > 0);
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
        await buy(c, c.s.jar(), [[SKU, 7, 1250]]);
        const o = orders(await c.s.db.events())[0];
        const a = () => c.s.api({ ...c.sales }, 'COMPLETED', { i: o._id }), b = () => c.s.api({ ...c.sales2 }, 'CANCELLED', { i: o._id, x: 'ชนกัน' });
        const [x, y] = i % 2 ? await Promise.all([a(), b()]) : (await Promise.all([b(), a()])).reverse();
        const ev = await c.s.db.events(), done = x.ok, sum = Object.values(ledger(ev)).reduce((p, q) => p + q);
        const st = (await c.s.state(c.admin)).e.find((e) => e._id === o._id).s;
        seen[st] = (seen[st] || 0) + 1;
        rounds.push(x.ok !== y.ok && ev.filter((e) => /COMPLETED|CANCELLED/.test(e.o)).length === 1 && st === (done ? 'COMPLETED' : 'CANCELLED') && sum === (done ? 19 : 26));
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
      await buy(c, g, [[SKU, 2, 1250]]);
      const o = orders(await c.s.db.events())[0], i = o._id;
      const body = { p: { n: SKU, d: 'ก', u: 'ข', p: 1, m: 0, a: true }, r: { l: 'MED-01/A', e: plus(c.D, 180), q: 1, c: 1 }, j: { i: 3, q: 1, x: 'ก' }, h: { n: 'MED-01/A', h: true, x: 'ก' }, u: { n: 'stock1', r: 'A', k: '' }, COMPLETED: { i }, CANCELLED: { i, x: 'ก' } };
      const deny = { Guest: [g2, Object.keys(body)], Sales: [c.sales, ['p', 'r', 'j', 'h', 'u']], Stock: [c.stock, ['u', 'COMPLETED', 'CANCELLED']] };
      for (const [who, [jar, ops]] of Object.entries(deny)) for (const op of ops) await refused(c, `${who} เรียก ${op}`, () => c.s.api(jar, op, body[op]));
      for (const op of ['lo', 'gl', 'zz', 'KpKr', 'SCOMPLETED', 'X', '%20', 'P']) await refused(c, `Guest เรียก op แปลก ${op}`, () => c.s.api(g2, op, {}));
      for (const op of ['zz', 'pr', 'A']) await refused(c, `Admin เรียก op แปลก ${op}`, () => c.s.api(c.admin, op, {}));
      await refused(c, 'ไม่มี header กัน CSRF', () => c.s.api(c.admin, 'CANCELLED', body.CANCELLED, { csrf: false }));
      for (const m of ['POST', 'GET', 'DELETE']) await refused(c, `${m} /CANCELLED`, () => c.s.api(c.admin, 'CANCELLED', body.CANCELLED, { method: m }));
      const [a, b, s, k, ad] = await Promise.all([g, g2, c.sales, c.stock, c.admin].map((j) => c.s.api(j, 'g')));
      c.eq('Guest อื่นไม่เห็นใบยืนยัน', b.json.e, []);
      c.eq('เจ้าของเห็นใบของตัวเอง', a.json.e.map((e) => e._id), [i]);
      const leak = (r, re) => r.text.match(re)?.[0] || null;
      c.eq('Guest ไม่มีต้นทุน ล็อต หรือชื่อพนักงาน', [leak(a, /MED-01\/|stock1|sales1|"m": ?\[|"c": ?\d|"g":/), leak(b, /MED-01\/|stock1|sales1|"c": ?\d/)], [null, null]);
      c.eq('Sales ไม่เห็นต้นทุนและบัญชีพนักงาน', [leak(s, /"c": ?\d/), s.json.e.filter((e) => e.o !== 'PLACED').length], [null, 0]);
      c.ok('Sales เห็นล็อตที่จัดให้และลูกค้า', s.json.e[0].m.length === 1 && s.json.e[0].b.n === 'ลูกค้าทดสอบ');
      c.eq('Stock ไม่เห็นลูกค้าและบัญชีพนักงาน', [leak(k, /ลูกค้าทดสอบ|0812345678/), k.json.e.filter((e) => e.o === 'u').length], [null, 0]);
      const hashes = (await c.s.db.events()).filter((e) => e.o === 'u').map((e) => e.b.k);
      c.ok('ไม่มีแฮชรหัสผ่านในคำตอบใดเลย', hashes.length >= 4 && [a, b, s, k, ad].every((r) => hashes.every((h) => !r.text.includes(h))));
      const secrets = [...Object.values(c.s.passwords), c.admin.cookie.split('=')[1], g.cookie.split('=')[1]], all = JSON.stringify(await c.s.db.events());
      c.ok('DB ไม่มีรหัสผ่านจริงหรือ session token', secrets.every((x) => !all.includes(x)));
      const evil = http.createServer((q, r) => r.setHeader('content-type', 'text/html').end('<h1>evil</h1>')).listen(0, '127.0.0.1');
      await new Promise((r) => evil.once('listening', r));
      const p = await c.page(1024, 768, 'admin'), n = (await c.s.db.events()).length;
      await p.goto(`http://127.0.0.1:${evil.address().port}/`);
      const tries = await p.eval(async (u, b) => {
        const t = async (o) => { try { const r = await fetch(u, { credentials: 'include', body: b, ...o }); return 'ถึง ' + r.type + r.status; } catch { return 'ถูกบล็อก'; } };
        return [await t({ method: 'PUT', headers: { x: 1 } }), await t({ method: 'PUT' }), await t({ method: 'POST', mode: 'no-cors' })];
      }, `${c.s.url}/CANCELLED`, JSON.stringify(body.CANCELLED));
      c.ok('เว็บต้นทางอื่นใน Chrome จริงสั่งแทน Admin ไม่ได้', tries[0] === 'ถูกบล็อก' && tries[1] === 'ถูกบล็อก' && (await c.s.db.events()).length === n, tries.join(', '));
      evil.close();
      await p.close();
      c.eq('ยอดไม่เปลี่ยนจากคำขอที่ถูกปฏิเสธ', v(await c.s.state(c.stock)), 10);
    },
  },

  T16: {
    shard: 'ui', title: 'บทบาท ระงับ และ logout',
    async run(c) {
      await c.reset(standard(c.D));
      const a = await c.page(1440, 900, 'admin'), pw = 'pw-' + Math.random();
      c.s.passwords.temp1 = pw;
      await a.form('บันทึกพนักงาน', ['temp1', 'S', pw]);
      c.eq('Admin สร้างบัญชีผ่านหน้าจอ', (await c.s.db.events()).at(-1).b.r, 'S');
      const j = await c.s.login('temp1');
      c.eq('บทบาทเริ่มเป็น Sales', (await c.s.state(j)).r, 'S');
      await a.form('บันทึกพนักงาน', ['temp1', 'K', '']);
      c.eq('คำขอถัดไปเป็น Stock ทันที', (await c.s.state(j)).r, 'K');
      await refused(c, 'สิทธิ์ Sales เดิมใช้ไม่ได้', () => c.s.api(j, 'COMPLETED', { i: 1 }));
      c.ok('รหัสเดิมยังใช้ได้หลังเปลี่ยนบทบาท', !!(await c.s.login('temp1')));
      await a.form('บันทึกพนักงาน', ['temp1', 'X', '']);
      const off = await c.s.api(j, 'g');
      c.ok('ระงับแล้ว session เดิมไม่มีสิทธิ์หลังบ้าน', !['A', 'S', 'K'].includes(off.json?.r) && !(off.json?.e.length), `r=${off.json?.r}`);
      await refused(c, 'ระงับแล้วรับเข้าไม่ได้', () => c.s.api(j, 'r', { l: 'MED-01/A', e: plus(c.D, 180), q: 1, c: 1 }));
      const x = await refused(c, 'ระงับแล้ว login ไม่ได้', () => c.s.api(c.s.jar(), 'l', { n: 'temp1', k: pw }));
      const w = await refused(c, 'รหัสผิด', () => c.s.api(c.s.jar(), 'l', { n: 'admin', k: 'ผิด' })), u = await refused(c, 'ไม่มีบัญชีนี้', () => c.s.api(c.s.jar(), 'l', { n: 'nobody', k: 'ผิด' }));
      c.eq('ข้อความผิดพลาดเหมือนกันทุกกรณี', uniq([x, w, u].map((r) => r.status + r.text)).length, 1);
      const log = (await c.s.db.events()).filter((e) => e.b.n === 'temp1');
      c.eq('audit มีผู้ทำและบทบาทครบ', log.map((e) => [e.w, e.b.r]), [['admin', 'S'], ['admin', 'K'], ['admin', 'X']]);
      c.ok('หน้าจอ audit ไม่แสดงแฮช', !(await a.text()).includes(log[0].b.k));
      await a.shot(c.file('staff.jpg'));
      const s = await c.page(1024, 768, 'sales1'), old = await s.send('Network.getCookies');
      const jar = { cookie: old.cookies.map((k) => `${k.name}=${k.value}`).join('; ') };
      c.eq('ก่อน logout ใช้ได้', (await c.s.state({ ...jar })).r, 'S');
      await s.click('ออก');
      c.eq('หลัง logout session เดิมใช้ไม่ได้', (await c.s.state({ ...jar })).r, 'G');
      c.eq('หน้าจอหลังบ้านหายไป', await s.eval(() => [...document.querySelectorAll('input')].filter((e) => e.offsetParent && e.placeholder.startsWith('กรอง')).length), 0);
      const fix = c.s.jar();
      await c.s.api(fix, 'g');
      const pre = fix.cookie;
      await c.s.api(fix, 'l', { n: 'sales1', k: c.s.passwords.sales1 });
      c.ok('login แล้วได้ session id ใหม่', pre !== fix.cookie && (await c.s.state({ cookie: pre })).r === 'G');
      await Promise.all([a.close(), s.close()]);
    },
  },

  T17: {
    shard: 'ui', title: 'รับเข้าขัดกันและปรับยอด',
    async run(c) {
      await c.reset(standard(c.D));
      await refused(c, 'ล็อต A วันหมดอายุขัดกัน', () => c.s.api(c.stock, 'r', { l: 'MED-01/A', e: plus(c.D, 181), q: 1, c: 100 }));
      await refused(c, 'ปรับ R03 −6 จนติดลบ', () => c.s.api(c.stock, 'j', { i: 3, q: -6, x: 'นับผิด' }));
      await refused(c, 'ปรับ 0', () => c.s.api(c.stock, 'j', { i: 3, q: 0, x: 'ก' }));
      await refused(c, 'ปรับโดยไม่มีเหตุผล', () => c.s.api(c.stock, 'j', { i: 3, q: -1, x: '' }));
      await refused(c, 'ปรับครั้งรับที่ไม่มีจริง', () => c.s.api(c.stock, 'j', { i: 999, q: 1, x: 'ก' }));
      const k = await c.page(390, 844, 'stock1');
      k.answers.push('-2', 'กล่องชำรุด');
      await k.click('ปรับยอด', ['R3', 'MED-01/A']);
      const e = (await c.s.db.events()).at(-1);
      c.eq('บันทึกผู้ทำ เหตุผล และจำนวนมีเครื่องหมาย', [e.o, e.w, e.b, e.m], ['j', 'stock1', { i: 3, q: -2, x: 'กล่องชำรุด' }, [{ r: 3, l: 'MED-01/A', q: -2, c: 600 }]]);
      await k.fill('กรอง', 'R3');
      c.ok('ประวัติแสดงรับ +5 ยอด 5 และปรับ -2 ยอด 3', (await k.rows('R3', '+5', '5', 'stock1')).length > 0 && (await k.rows('R3', '-2', '3', 'stock1', 'กล่องชำรุด')).length > 0, (await k.rows('R3')).join(' | '));
      await k.shot(c.file('history-mobile.jpg'));
      c.ok('มือถือไม่ล้นแนวนอน', (await k.overflow()) <= 0);
      await k.fill('กรอง', '');
      await k.form('รับเข้า', ['MED-01/A', plus(c.D, 180), '4', '6.25']);
      const r = (await c.s.db.events()).at(-1);
      c.eq('รับล็อตเดิมผ่านฟอร์ม แยกครั้งรับและต้นทุน 6.25', [r.o, r.b, r.m[0].r === r._id], ['r', { l: 'MED-01/A', e: plus(c.D, 180), q: 4, c: 625 }, true]);
      await k.form('บันทึกสินค้า', ['MED-07', 'ยาธาตุ <b>"น้ำขาว"</b>', 'ขวด', '45.29', '3', true]);
      c.eq('เพิ่มสินค้าผ่านฟอร์ม 45.29 = 4529 สตางค์', (await c.s.db.events()).at(-1).b, { n: 'MED-07', d: 'ยาธาตุ <b>"น้ำขาว"</b>', u: 'ขวด', p: 4529, m: 3, a: true });
      c.ok('ชื่อที่มี HTML แสดงเป็นข้อความ', (await k.text()).includes('<b>"น้ำขาว"</b>'));
      c.eq('ไม่มี error ใน console', k.errors, []);
      await k.close();
      await balanced(c);
    },
  },

  T18: {
    shard: 'time', title: 'ยอดขายข้ามวันและ restart',
    async run(c) {
      await c.reset(standard(c.D));
      for (const q of [1, 2, 3]) await buy(c, c.s.jar(), [[SKU, q, 1250]]);
      const [o1, o2, o3] = orders(await c.s.db.events()), next = plus(c.D, 1);
      await c.s.clock(next + 'T10:00:00');
      await c.s.api(c.sales, 'COMPLETED', { i: o1._id });
      await c.s.api(c.sales, 'CANCELLED', { i: o2._id, x: 'ไม่มารับ' });
      const look = async () => {
        const jar = await c.s.login('admin'), st = await c.s.state(jar), p = await c.page(1440, 900, 'admin');
        const pick = `()=>[...document.querySelectorAll('input[type=date]')].filter(e=>e.offsetParent&&!e.closest('form')?.querySelector('input[type=number],input[placeholder]'))[0]`;
        const today = (await p.text()).match(/\d+ บิล [\d.]+/)?.[0];
        await p.type(pick, c.D);
        const zero = (await p.text()).match(/\d+ บิล [\d.]+/)?.[0];
        await p.type(pick, next);
        const one = (await p.text()).match(/\d+ บิล [\d.]+/)?.[0];
        await p.shot(c.file('sales-report.jpg'));
        await p.close();
        return { status: [o1, o2, o3].map((o) => st.e.find((e) => e._id === o._id).s), v: v(st), ledger: ledger(await c.s.db.events()), today, zero, one };
      };
      const want = { status: ['COMPLETED', 'CANCELLED', 'PLACED'], v: 8, ledger: { 1: 8, 2: 6, 3: 1, 4: 4, 5: 3 }, today: '1 บิล 12.50', zero: '0 บิล 0.00', one: '1 บิล 12.50' };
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
      await c.reset([...standard(c.D), product(7, plus(c.D, -8) + 'T08:00:00', 'MED-02', evil, 999), receipt(8, plus(c.D, -7) + 'T09:00:00', 'MED-02/Z', plus(c.D, 200), 5, 100)]);
      const g = await c.page(360, 740);
      await g.click('เพิ่ม', ['9.99']);
      await checkout(g, evil);
      c.ok('สั่งซื้อด้วยชื่อที่มี HTML ได้', (await c.s.db.events()).at(-1).b.n === evil, g.alerts.join(' | '));
      for (const who of ['admin', 'sales1', 'stock1']) {
        const p = await c.page(1440, 900, who);
        c.ok(`${who}: HTML แสดงเป็นข้อความ ไม่มี alert`, p.alerts.length === 0 && (await p.eval(() => document.querySelectorAll('img[src=x]').length)) === 0 && (await p.text()).includes('<img src=x'), p.alerts.join());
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
      c.ok('ลูกค้า 360px ไม่ล้นแนวนอน', (await g.overflow()) <= 0);
      await g.close();
    },
  },
};
