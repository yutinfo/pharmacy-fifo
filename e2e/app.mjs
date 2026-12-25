export const FIRST = 4;
export const ROLES = { A: 'iAdminStockSale', S: 'iSale', K: 'iStock', X: 'i--' };
export const OP = { place: 'P', deliver: 'l', cancel: 'a', product: 't', receive: 'o', adjust: 'c', hold: 'k', staff: 'i' };
export const LABEL = { place: 'PLACED', look: '-ดู', login: 'LOGIN', logout: 'Mออก', receive: 'oรับ', adjust: 'cแก้', deliver: 'lCOMPLETED', cancel: 'aCANCELLED', staff: 'iSale', product: 'tขาย', hold: 'kกัก' };
export const HOLD = { on: 'kกัก', off: 'kOK' };
export const OPEN = { yes: 'tขาย', no: 'tงด' };
export const FLAG = { held: 'กัก', expired: 'EXP', soon: '!', low: '!', out: 'หมด' };
export const FAIL = 'ผิด';
export const SEARCH = 'ชื่อ/SKU/LOT/#';
export const stockWord = (free, real, low = false) => (free ? 'มี' + free : FLAG.out) + (real === undefined ? '' : '/' + real + (low ? FLAG.low : ''));
export const report = (bills, satang) => `A${bills}บิล=${baht(satang)}`;
export const REPORT = /A\d+บิล=[\d.]+/;
export const REAL_LEAK = /(มี\d+|หมด)\/-?\d/;
const EVENTS = [...Object.values(LABEL).filter((l) => ![LABEL.place, LABEL.look, LABEL.login, LABEL.logout].includes(l)), ...Object.values(ROLES), ...Object.values(HOLD), ...Object.values(OPEN)];

export const baht = (satang) => (satang / 100).toFixed(2);
export const satang = (s) => Math.round(String(s).replace(/[^-\d.]/g, '') * 100);

export const line = (sku, qty, price = 1250) => ({ sku, qty: String(qty), price });
export const claim = (lines) => '=' + baht(lines.reduce((a, l) => a + l.price * (Number(l.qty) || 0), 0));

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
  const [first, costs, m, w, t, items, label, ...rest] = o.split('\n'), h = first.slice(id.length);
  if (!first.startsWith(id)) throw new Error('บรรทัดแรกไม่ขึ้นต้นด้วย _id');
  while (rest.at(-1) === '') rest.pop();
  return { _id, id, h, costs, m, w, t, items, label, o: label[0], a: rest };
};
export const encode = ({ id, h, costs, m, w, t, items, label, a }) => ({ _id: id, o: [id + h, costs, m, w, t, items, label, ...a].join('\n') });

const event = (_id, t, label, a, m = '') => ({ _id, id: 'seed' + _id, h: '', costs: '0.00', m, w: 'stock1', t: t.replace('T', ' '), items: '', label, o: label[0], a });
export const product = (id, t, sku, name, price = 1250, min = 5, open = true) => event(id, t, open ? OPEN.yes : OPEN.no, [sku, name, 'กล่อง', baht(price), String(min)]);
export const receipt = (id, t, lot, exp, qty, cost) => event(id, t, LABEL.receive, [lot, '', exp, baht(cost), String(qty)], ` ${id} ${qty}`);
export const hold = (id, t, lot, on, why) => event(id, t, on ? HOLD.on : HOLD.off, [lot, why]);

export const opOf = (e) => Object.keys(OP).find((k) => OP[k] === e.o);
export const args = (e) => ({ t: [...e.a, e.label], k: [e.a[0], e.label, e.a[1]], i: [e.a[0], e.label], o: [e.a[0], e.a[2], e.a[4], e.a[3]], c: [e.a[0], e.a[4], e.a[1]] })[e.o] || e.a;
export const moves = (e) => {
  const z = e.m.split(' '), costs = e.costs.split(' '), out = [];
  for (let i = 1; i < z.length; i += 3) out.push({ r: +z[i], q: +z[i + 1], l: z[i + 2], c: satang(costs[(i + 2) / 3]) });
  return out;
};
export const statedCost = (e) => satang(e.costs.split(' ')[0]);
export const lines = (e) => e.items.split(/(?<=\.\d\d);/).filter(Boolean).map((s) => { const [, qty, sku, name, unit, price] = s.match(/^(\d+) (\S+) (.*) (\S+) ([\d.]+)$/); return { sku, name, unit, price: satang(price), qty: +qty }; });
export const customer = (e) => ({ name: e.a[0], phone: e.a[1] });
export const statedTotal = (e) => satang(e.label.split('=')[1]);
export const secret = (e) => e.h;

const plain = (s) => s.replace(/<input[^>]*>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
export const message = (html) => html.match(/placeholder=±>([^<]*)/)?.[1].trim() ?? '';
export const parse = (html) => {
  if (!/action=\?\d+>/.test(html)) throw new Error('ไม่พบฟอร์มในหน้าเว็บ: ' + html.slice(0, 200));
  const has = (l) => html.includes(`value=${l}>`), part = html.split('<p>').slice(1);
  const r = has(ROLES.S) ? (has(LABEL.receive) ? 'A' : 'SETUP') : has(LABEL.receive) ? 'K' : has(LABEL.deliver) ? 'S' : 'G';
  const e = part.filter((s) => /^ {2}#\d+ /.test(s)).map((s) => {
    const text = plain(s), order = s.match(/; PLACED=[\d.]+(?: [al]([A-Z]+))?/);
    const label = order ? LABEL.place : text.split(' ').find((w) => EVENTS.includes(w));
    return { _id: +text.match(/^#(\d+)/)[1], label, o: label?.[0], status: order ? order[1] ?? 'PLACED' : undefined, text };
  });
  const goods = part.filter((s) => s.includes('type=number')).map((s) => ({ sku: s.match(/ name=([\w-]+)/)[1], text: plain(s) }));
  return { r, e, goods, raw: html };
};
export const cartOf = (html) => [...html.matchAll(/<input(?=[^>]* type=number)(?=[^>]* name=([\w-]+))(?=[^>]* value=(\d+))[^>]*>/g)].map((m) => [m[1], +m[2]]).filter((x) => x[1]);
export const status = (st, id) => st.e.find((e) => e._id === id)?.status;
const good = (st, sku) => st.goods.find((g) => g.sku === sku);
export const available = (st, sku = 'MED-01') => +(good(st, sku)?.text.match(/ มี(\d+)/)?.[1] ?? 0);
export const real = (st, sku = 'MED-01') => { const m = good(st, sku)?.text.match(/ (?:มี\d+|หมด)\/(-?\d+)/); return m ? +m[1] : undefined; };
export const balances = (st) => Object.fromEntries(st.e.filter((e) => e.label === LABEL.receive).map((e) => [e._id, +e.text.match(/ =(-?\d+) /)[1]]));
