export const FIRST = 4;
export const ROLES = { A: 'StockleAdmin', S: 'Sale', K: 'Stock', X: 'ระงับ' };
export const OP = { place: 'R', deliver: 'l', cancel: 'e', product: 't', receive: 'c', adjust: 'k', hold: 'o', staff: 'n' };
export const CODE = { place: 'R', login: 'F', logout: 'C', receive: 'c', adjust: 'k', deliver: 'l', cancel: 'e', staff: 'n1', product: 't1', hold: 'o1' };
export const HOLD = { on: 'o1', off: 'o0' };
export const OPEN = { yes: 't1', no: 't0' };

export const baht = (satang) => (satang / 100).toFixed(2);
export const satang = (s) => Math.round(String(s).replace(/[^-\d.]/g, '') * 100);

export const line = (sku, qty, price = 1250) => ({ sku, qty: String(qty), price });
export const claim = (lines) => baht(lines.reduce((a, l) => a + l.price * (Number(l.qty) || 0), 0));
export const itemsField = (lines) => lines.map((l) => l.sku + ' ' + l.qty).join(' ');

const sent = (...x) => x.filter((v) => v !== undefined);
export const request = (op, a) => {
  if (op === 'logout') return [CODE.logout];
  if (op === 'staff') return [a[2] === ROLES.X ? 'n0' : 'n1', a[0], a[1] ?? '', a[2] === ROLES.X ? ROLES.S : a[2]];
  if (op === 'product') return sent(a[5], ...a.slice(0, 5));
  if (op === 'hold') return sent(a[1], a[0], a[2]);
  if (op === 'receive') return sent(CODE.receive, a[0], a[1], a[3], a[2]);
  if (op === 'adjust') return sent(CODE.adjust, a[0], a[1], a[2]);
  if (op === 'place') {
    const lines = a.filter((x) => typeof x === 'object'), text = a.filter((x) => typeof x === 'string');
    return [CODE.place, ...text, claim(lines), itemsField(lines)];
  }
  return sent(CODE[op], ...a);
};
export const body = (fields) => fields.join('\n');

export const decode = ({ _id, o }, i) => {
  const all = o.split('\n');
  if (all.pop() !== '') throw new Error('เอกสารไม่จบด้วยขึ้นบรรทัดใหม่');
  const [id, t, w, m, costs, label, ...a] = all;
  if (_id !== i) throw new Error(`เอกสารลำดับที่ ${i} มี _id เป็น ${_id}`);
  return { _id, id, costs, m, w, t, label, o: label[0], a };
};
export const encode = ({ _id, id, t, w, m, costs, label, a }) => ({ _id, o: [id, t, w, m, costs, label, ...a].join('\n') + '\n' });

const event = (n, t, label, a, m = '') => ({ _id: n, id: ' seed' + n, costs: '0.00', m, w: 'stock1', t: t.replace('T', ' ').slice(0, 19), label, o: label[0], a });
export const product = (id, t, sku, name, price = 1250, min = 5, open = true, unit = 'กล่อง') => event(id, t, open ? OPEN.yes : OPEN.no, [sku, name, unit, baht(price), String(min)]);
export const receipt = (id, t, lot, exp, qty, cost) => event(id, t, CODE.receive, [lot, exp, baht(cost), String(qty)], ` ${id} ${qty} ${lot} 0`);
export const hold = (id, t, lot, on, why) => event(id, t, on ? HOLD.on : HOLD.off, [lot, why]);

export const opOf = (e) => Object.keys(OP).find((k) => OP[k] === e.o);
export const args = (e) => ({
  t: () => [...e.a, e.label],
  o: () => [e.a[0], e.label, e.a[1]],
  n: () => [e.a[0], e.label === 'n0' ? ROLES.X : e.a[1]],
  c: () => [e.a[0], e.a[1], e.a[3], e.a[2]],
}[e.o]?.() ?? e.a);
export const moves = (e) => {
  const z = e.m.split(' '), costs = e.costs.split(' '), out = [];
  for (let i = 1; i < z.length; i += 4) out.push({ r: +z[i], q: +z[i + 1], l: z[i + 2], left: +z[i + 3], c: satang(costs[(i + 3) / 4] ?? '') });
  return out;
};
export const statedCost = (e) => satang(e.costs.split(' ')[0]);
export const lines = (e) => {
  const z = e.a.slice(4), out = [];
  for (let i = 0; i < z.length; i += 5) out.push({ sku: z[i], name: z[i + 1], unit: z[i + 2], price: satang(z[i + 3]), qty: +z[i + 4] });
  return out;
};
export const customer = (e) => ({ name: e.a[0], phone: e.a[1] });
export const statedTotal = (e) => satang(e.a[2]);
export const secret = (e) => e.a.slice(2).join(' ').trim();

const ROLE_KEY = { '': 'G', n: 'N', [ROLES.S]: 'S', [ROLES.K]: 'K', [ROLES.A]: 'A' };
export const parse = (text) => {
  const [head, ...rest] = text.split('\r'), [n, user, role, t] = head.split('\n');
  if (!/^\d+$/.test(n) || !(role in ROLE_KEY) || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(t)) throw new Error('แถวแรกของข้อมูลผิดรูปแบบ: ' + JSON.stringify(head.slice(0, 200)));
  const rows = rest.filter(Boolean).map((row) => {
    const [id, x, at, w, m, costs, label, ...a] = row.split('\n');
    if (label === undefined) throw new Error('แถวข้อมูลมีช่องไม่ครบ: ' + JSON.stringify(row.slice(0, 200)));
    return { _id: +id, x, t: at, w, m, costs, label, o: label[0], a };
  });
  const goods = rows.filter((e) => e.o === 't' && e.x !== '').map((e) => {
    const [free, real] = e.x.split(' ');
    return { sku: e.a[0], name: e.a[1], unit: e.a[2], price: e.a[3], min: e.a[4], label: e.label, free: +free, real: real === undefined ? undefined : +real };
  });
  const publicGood = (e) => role === '' && e.label === OPEN.yes && /^\d+$/.test(e.x) && !e.w && !e.m && !e.costs;
  return { n, user, r: ROLE_KEY[role], t, rows, e: rows.filter((e) => !publicGood(e)), goods, raw: text };
};
export const status = (st, id) => {
  const e = st.e.find((x) => x._id === +id && x.o === 'R');
  return e && ({ l: 'COMPLETED', e: 'CANCELLED' }[e.x[0]] ?? 'PLACED');
};
const good = (st, sku) => st.goods.find((g) => g.sku === sku);
export const available = (st, sku = 'MED-01') => good(st, sku)?.free ?? 0;
export const real = (st, sku = 'MED-01') => good(st, sku)?.real;
export const balances = (st) => Object.fromEntries(st.e.filter((e) => e.label === CODE.receive).map((e) => [e._id, +e.x.split(' ')[0]]));
export const heldReason = (row) => row.x.slice(row.x.indexOf(' ') + 1);
export const sales = (st, day) => {
  const done = st.rows.filter((e) => e.o === 'R' && e.x.startsWith('l ') && (!day || e.x.split(' ')[1] === day));
  return { bills: done.length, total: baht(done.reduce((a, e) => a + satang(e.a[2]), 0)) };
};
