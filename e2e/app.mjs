export const FIRST = 4;
export const ROLES = { A: 'nCktocle>Admin', S: 'nC>Sale', K: 'nC>Stock', X: 'n  **>ระงับ' };
export const OP = { place: 'R', deliver: 'l', cancel: 'e', product: 't', receive: 'c', adjust: 'k', hold: 'o', staff: 'n' };
export const LABEL = { place: 'R>สั่งซื้อ ', look: 'K>ค้น/คิดยอด', login: 'F>เข้าระบบ', logout: 'C>ออก', receive: 'c>รับเข้า', adjust: 'k>ปรับยอด', deliver: 'l>ส่งมอบ COMPLETED', cancel: 'e>ยกเลิก CANCELLED', staff: 'nC>Sale', product: 't>เปิดขาย', hold: 'o>กัก' };
export const HOLD = { on: 'o>กัก', off: 'o>ปลดกัก' };
export const OPEN = { yes: 't>เปิดขาย', no: 't>ปิดขาย' };
export const FLAG = { held: 'กัก', expired: 'EXP', soon: 'ใกล้EXP', low: 'ต่ำ', out: 'หมด' };
export const FAIL = 'โปรดตรวจ', OVER = 'มี';
export const SEARCH = 'ชื่อ/SKU';
export const shown = (label) => label.slice(label.indexOf('>') + 1).trim();
export const SEEN = { ...Object.fromEntries(Object.entries(LABEL).map(([k, v]) => [k, shown(v)])), place: 'PLACED', deliver: 'COMPLETED', cancel: 'CANCELLED' };
export const bill = (satang) => 'สั่งซื้อ ' + baht(satang);
export const stockWord = (free, real, low = false) => (free ? 'มี ' + free : FLAG.out) + (real === undefined ? '' : ' / ' + real + (low ? ' ' + FLAG.low : ''));
export const report = (bills, satang) => `d>ยอดขาย ${bills} บิล ${baht(satang)}`;
export const REPORT = /d>ยอดขาย \d+ บิล [\d.]+/;
export const REAL_LEAK = /(มี \d+|หมด) \/ -?\d/;

export const baht = (satang) => (satang / 100).toFixed(2);
export const satang = (s) => Math.round(String(s).replace(/[^-\d.]/g, '') * 100);

export const line = (sku, qty, price = 1250) => ({ sku, qty: String(qty), price });
export const claim = (lines) => baht(lines.reduce((a, l) => a + l.price * (Number(l.qty) || 0), 0));

const sent = (...x) => x.filter((v) => v !== undefined);
export const request = (op, a) => {
  if (op === 'logout') return { o: LABEL.logout, a: ['', ''] };
  if (op === 'login') return { o: LABEL.login, a };
  if (op === 'look') return { o: LABEL.look, a: [a[0] ?? '', '', '', '', ''] };
  if (op === 'staff') return { o: a[2], a: [a[0], a[1]] };
  if (op === 'product') return { o: a[5], a: sent(...a.slice(0, 5)) };
  if (op === 'hold') return { o: a[1], a: sent(a[0], a[2], '', '', '') };
  if (op === 'receive') return { o: LABEL.receive, a: sent(a[0], '', a[1], a[3], a[2]) };
  if (op === 'adjust') return { o: LABEL.adjust, a: sent(a[0], a[2], '', '', a[1]) };
  if (op === 'place') {
    const lines = a.filter((x) => typeof x === 'object'), text = a.filter((x) => typeof x === 'string');
    return { o: LABEL.place + claim(lines), a: [...text, '', '', ''], items: lines.map((l) => [l.sku, l.qty]) };
  }
  return { o: LABEL[op], a: sent(a[0], op === 'cancel' ? a[1] : a[1] ?? '', '', '', '') };
};
export const encodeForm = ({ o, a = [], items = [], extra = [] }) => new URLSearchParams([...(o === undefined ? [] : [['.', o]]), ...a.map((v) => ['.', v]), ...items, ...extra]).toString();

export const decode = ({ _id: id, o }, _id) => {
  const [first, items, t, w, m, costs, label, ...rest] = o.split('\n'), h = first.slice(id.length);
  if (!first.startsWith(id)) throw new Error('บรรทัดแรกไม่ขึ้นต้นด้วย _id');
  while (rest.at(-1) === '') rest.pop();
  return { _id, id, h, costs, m, w, t, items, label, o: label[0], a: rest };
};
export const encode = ({ id, h, costs, m, w, t, items, label, a }) => ({ _id: id, o: [id + h, items, t, w, m, costs, label, ...a].join('\n') + '\n'.repeat(5) });

const event = (_id, t, label, a, m = '') => ({ _id, id: 'seed' + _id, h: '', costs: '', m, w: 'stock1', t: t.replace('T', ' ').slice(0, 19), items: '', label, o: label[0], a });
export const product = (id, t, sku, name, price = 1250, min = 5, open = true, unit = 'กล่อง') => event(id, t, open ? OPEN.yes : OPEN.no, [sku, name, unit, baht(price), String(min)]);
export const receipt = (id, t, lot, exp, qty, cost) => event(id, t, LABEL.receive, [lot, '', exp, baht(cost), String(qty)], ` ${id} ${qty}`);
export const hold = (id, t, lot, on, why) => event(id, t, on ? HOLD.on : HOLD.off, [lot, why]);

export const opOf = (e) => Object.keys(OP).find((k) => OP[k] === e.o);
export const args = (e) => ({ t: [...e.a, e.label], o: [e.a[0], e.label, e.a[1]], n: [e.a[0], e.label], c: [e.a[0], e.a[2], e.a[4], e.a[3]], k: [e.a[0], e.a[4], e.a[1]] })[e.o] || e.a;
export const moves = (e) => {
  const z = e.m.split(' '), costs = e.costs.split(' '), out = [];
  for (let i = 1; i < z.length; i += 3) out.push({ r: +z[i], q: +z[i + 1], l: z[i + 2], c: satang(costs[(i + 2) / 3]) });
  return out;
};
export const statedCost = (e) => satang(e.costs.split(' ')[0]);
export const lines = (e) => e.items.split('<br>').filter(Boolean).map((s) => { const [, qty, sku, name, unit, price] = s.match(/^(\d+) (\S+) (.*) (\S+) ([\d.]+)$/); return { sku, name, unit, price: satang(price), qty: +qty }; });
export const customer = (e) => ({ name: e.a[0], phone: e.a[1] });
export const statedTotal = (e) => satang(e.label.match(/ ([\d.]+)$/)[1]);
export const secret = (e) => e.h;

const plain = (s) => s.replace(/<input[^>]*>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
export const message = (html) => html.split(/<tr[^>]*>/).filter((x) => /^\s*<td>\s*<e>/.test(x)).map(plain).join(' ');
export const parse = (html) => {
  if (!/action=\d+>/.test(html)) throw new Error('ไม่พบฟอร์มในหน้าเว็บ: ' + html.slice(0, 200));
  const has = (l) => html.includes(`value='${l}'`), part = html.split('<tr').slice(1);
  const r = has(ROLES.S) ? 'A' : has(LABEL.receive) ? 'K' : has(LABEL.deliver) ? 'S' : 'G';
  const e = part.filter((x) => x.startsWith(' id=')).map((x) => {
    const [, id, rest] = x.match(/^ id=(\d+)><td> #\1 <td> (.*)$/s), cells = rest.split(' <td> ');
    const order = cells[0].match(/^PLACED <(R>สั่งซื้อ [\d.]+)(?: <[el]>\S+ ([A-Z]+))?$/);
    if (!order && !/^<\w+[^>]*>[^<>]+$/.test(cells[0])) throw new Error('อ่านป้ายของแถวไม่ได้: ' + cells[0]);
    const label = order ? order[1] : cells[0].slice(1);
    return { _id: +id, label, o: label[0], status: order ? order[2] ?? 'PLACED' : undefined, cells, text: plain('#' + id + ' ' + rest) };
  });
  const goods = part.filter((x) => x.includes('type=number')).map((x) => ({ sku: x.match(/ name=([\w-]+)/)[1], text: plain(x.slice(x.indexOf('>') + 1)) }));
  return { r, e, goods, raw: html };
};
export const pageKey = (html) => html.match(/action=(\d+)>/)[1];
export const cartOf = (html) => [...html.matchAll(/<input(?=[^>]* type=number)(?=[^>]* name=([\w-]+))(?=[^>]* value=(\d+))[^>]*>/g)].map((m) => [m[1], +m[2]]).filter((x) => x[1]);
export const status = (st, id) => st.e.find((e) => e._id === id)?.status;
const good = (st, sku) => st.goods.find((g) => g.sku === sku);
export const available = (st, sku = 'MED-01') => +(good(st, sku)?.text.match(/^มี (\d+) /)?.[1] ?? 0);
export const real = (st, sku = 'MED-01') => { const m = good(st, sku)?.text.match(/^(?:มี \d+|หมด) \/ (-?\d+) /); return m ? +m[1] : undefined; };
export const balances = (st) => Object.fromEntries(st.e.filter((e) => e.label === LABEL.receive).map((e) => [e._id, +e.cells[6].match(/^(-?\d+) <e>/)[1]]));
