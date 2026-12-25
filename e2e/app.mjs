export const FIRST = 4;
export const ROLES = { A: 'Admin Sales Stock', S: 'Sales', K: 'Stock', X: '-' };
export const OP = { place: 'P', deliver: 'l', cancel: 'a', product: 't', receive: 'o', adjust: 'c', hold: 'k', staff: 'A', login: 'L' };
const STATUS = { P: 'PLACED', l: 'COMPLETED', a: 'CANCELLED' };
export const LABEL = { place: 'ซื้อ PLACED', login: 'เข้า/ออก', product: 'สินค้า', receive: 'รับ', adjust: 'ปรับ', hold: 'กัก', deliver: 'COMPLETED', cancel: 'CANCELLED', staff: 'พนักงาน' };
export const ROW = 'p';
export const HOLD = { on: 'กัก', off: 'ปล่อย' };
export const OPEN = { yes: 'ขาย', no: 'ปิด' };
export const baht = (satang) => (satang / 100).toFixed(2);
const satang = (s) => Math.round(s * 100);

const event = (_id, t, o, a, m = [], x = {}) => ({ _id, t: t + 'Z', w: 'stock1', o, a: ['s' + _id, ...a], m, h: '', ...x });
export const product = (id, t, sku, name, price = 1250, min = 5, open = true) => event(id, t, OP.product, [sku, name, 'กล่อง', baht(price), String(min), open ? OPEN.yes : OPEN.no]);
export const receipt = (id, t, lot, exp, qty, cost) => event(id, t, OP.receive, [lot, exp, String(qty), baht(cost)], [[id, lot, qty, baht(cost), qty]], { q: qty });
export const hold = (id, t, lot, on, why) => event(id, t, OP.hold, [lot, on ? HOLD.on : HOLD.off, why]);
export const args = (e) => e.a.slice(1);
export const opOf = (e) => Object.keys(OP).find((k) => OP[k] === e.o);
export const move = ([r, l, balance, c, q]) => ({ r, l, balance, c: satang(c), q });
export const moves = (e) => e.m.map(move);
export const line = (sku, qty, price = 1250, name = 'พาราเซตามอล 500 มก.', unit = 'กล่อง') => [sku, name, unit, baht(price), qty].join(', ');
export const lines = (e) => e.a.slice(3).map((s) => { const z = s.split(', '); return { sku: z[0], price: satang(z.at(-2)), qty: +z.at(-1) }; });
export const customer = (e) => ({ name: e.a[1], phone: e.a[2] });
export const secret = (e) => e.h;
export const body = (key, a) => [key, ...a].join('\n');

export const parse = (html) => {
  const m = html.match(/r='(.*?)';t='(.*?)';E=(\{.*?\})\.e;G=/s);
  if (!m) throw new Error('ไม่พบข้อมูลในหน้าเว็บ: ' + html.slice(0, 200));
  return { r: Object.keys(ROLES).find((k) => ROLES[k] === m[1]) || (m[1] === 'A' ? 'SETUP' : 'G'), t: m[2], e: JSON.parse(m[3]).e, raw: m[3] };
};
export const isOrder = (e) => e.o in STATUS && e.a.length !== 2 && !(e.o === 'a' && e.a.length === 3);
export const status = (st, id) => STATUS[st.e.find((e) => e._id === id)?.o];
const latest = (st, sku) => st.e.filter((e) => e.o === OP.product && e.a[1] === sku).at(-1);
export const available = (st, sku = 'MED-01') => latest(st, sku)?.v ?? 0;
export const real = (st, sku = 'MED-01') => latest(st, sku)?.z;
export const balances = (st) => Object.fromEntries(st.e.filter((e) => e.o === OP.receive).map((e) => [e._id, e.q]));
