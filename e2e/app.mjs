export const FIRST = 4;
export const ROLES = { A: 'AAdminStockSales', S: 'ASales', K: 'AStock', X: 'A--' };
export const OP = { place: 'P', deliver: 'l', cancel: 'a', product: 't', receive: 'o', adjust: 'c', hold: 'k', staff: 'A' };
export const LABEL = { place: 'PLACEDรวม', login: 'Lเข้า', logout: 'Mออก', receive: 'oรับ', adjust: 'cปรับ', deliver: 'lCOMPLETED', cancel: 'aCANCELLED', staff: 'ASales', product: 'tขาย', hold: 'kกัก' };
export const HOLD = { on: 'kกัก', off: 'kปกติ' };
export const OPEN = { yes: 'tขาย', no: 'tงด' };
export const FLAG = { held: 'กัก', expired: 'หมดอายุ', soon: 'ใกล้หมดอายุ', low: 'ต่ำ', out: 'หมด' };
export const WORD = { free: 'พร้อม', real: 'มี' };
export const FAIL = 'ผิด';
export const SEARCH = 'ค้น';
const ALL = [...Object.values(LABEL).filter((l) => l !== LABEL.place), ...Object.values(ROLES), ...Object.values(HOLD), ...Object.values(OPEN)];

export const baht = (satang) => (satang / 100).toFixed(2);
export const satang = (s) => Math.round(String(s).replace(/[^-\d.]/g, '') * 100);

export const line = (sku, qty, price = 1250) => ({ sku, qty: String(qty), price });
export const claim = (lines) => '=' + baht(lines.reduce((a, l) => a + l.price * (Number(l.qty) || 0), 0));

export const request = (op, args) => {
  const a = args.map((x) => x);
  const sent = (...x) => x.filter((v) => v !== undefined);
  if (op === 'logout') return { o: LABEL.logout, a: ['', ''] };
  if (op === 'staff') return { o: a[2], a: [a[0], a[1]] };
  if (op === 'product') return { o: a[5], a: a.slice(0, 5) };
  if (op === 'hold') return { o: a[1], a: sent(a[0], a[2]) };
  if (op === 'receive') return { o: LABEL.receive, a: sent(a[0], a[1], a[3], a[2]) };
  if (op === 'adjust') return { o: LABEL.adjust, a: sent(a[0], a[2], a[1]) };
  if (op === 'place') {
    const lines = a.filter((x) => typeof x === 'object'), text = a.filter((x) => typeof x === 'string');
    return { o: LABEL.place + claim(lines), a: text, items: lines.map((l) => [l.sku, l.qty]) };
  }
  return { o: LABEL[op], a };
};
export const encodeForm = ({ o, a = [], items = [], extra = [] }) => new URLSearchParams([...items, ...extra, ...(o === undefined ? [] : [['o', o]]), ...a.map((v) => ['a', v])]).toString();

export const decode = ({ _id, a }) => {
  const [key, h, t, items, m, w, label, ...rest] = a.split('\n');
  return { _id, key, h, t, items, m, w, label, o: label[0], a: rest };
};
export const encode = ({ _id, key, h, t, items, m, w, label, a }) => ({ _id, a: [key, h, t, items, m, w, label, ...a].join('\n') });

const event = (_id, t, label, a, m = '@0.00') => ({ _id, key: 's' + _id, h: '', t: t.replace('T', ' ') + 'Z', items: '', m, w: 'stock1', label, o: label[0], a });
export const product = (id, t, sku, name, price = 1250, min = 5, open = true) => event(id, t, open ? OPEN.yes : OPEN.no, [sku, name, 'กล่อง', baht(price), String(min)]);
export const receipt = (id, t, lot, exp, qty, cost) => event(id, t, LABEL.receive, [lot, exp, baht(cost), String(qty)], `@${baht(-qty * cost)} ${id} ${lot} ${qty} @${baht(cost)}`);
export const hold = (id, t, lot, on, why) => event(id, t, on ? HOLD.on : HOLD.off, [lot, why]);

export const opOf = (e) => Object.keys(OP).find((k) => OP[k] === e.o);
export const args = (e) => ({ t: [...e.a, e.label], k: [e.a[0], e.label, e.a[1]], A: [e.a[0], e.label], o: [e.a[0], e.a[1], e.a[3], e.a[2]], c: [e.a[0], e.a[2], e.a[1]] })[e.o] || e.a;
export const moves = (e) => {
  const z = e.m.split(' '), out = [];
  for (let i = 1; i + 3 < z.length; i += 4) out.push({ r: +z[i], l: z[i + 1], q: +z[i + 2], c: satang(z[i + 3]) });
  return out;
};
export const statedCost = (e) => satang(e.m.split(' ')[0]);
export const lines = (e) => e.items.split('; ').filter(Boolean).map((s) => { const [, qty, rest] = s.match(/^(\d+) (.*)$/s), z = rest.split(', '); return { sku: z[0], name: z.slice(1, -2).join(', '), unit: z.at(-2), price: satang(z.at(-1)), qty: +qty }; });
export const customer = (e) => ({ name: e.a[0], phone: e.a[1] });
export const statedTotal = (e) => satang(e.label.split('=')[1]);
export const secret = (e) => e.h;

const plain = (s) => s.replace(/<input[^>]*>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
export const message = (html) => html.match(/placeholder=โทร>([^<]*)</)?.[1].trim() ?? '';
export const parse = (html) => {
  const t = html.match(/action='\?([^']+)'/)?.[1];
  if (!t) throw new Error('ไม่พบฟอร์มในหน้าเว็บ: ' + html.slice(0, 200));
  const has = (l) => html.includes(`value=${l}>`), part = html.split('<p>').slice(1);
  const r = has(ROLES.S) ? (has(LABEL.receive) ? 'A' : 'SETUP') : has(LABEL.receive) ? 'K' : has(LABEL.deliver) ? 'S' : 'G';
  const e = part.filter((s) => /^ #\d+ {2}/.test(s)).map((s) => {
    const text = plain(s), words = text.split(' ').slice(3), own = words[0]?.startsWith(LABEL.place + '=') ? words.slice(1) : words;
    const label = own.map((w) => (w.startsWith(LABEL.place + '=') ? LABEL.place : ALL.find((l) => l === w))).find(Boolean);
    return { _id: +text.match(/^#(\d+)/)[1], label, o: label?.[0], text };
  });
  const goods = part.filter((s) => /^\w[\w-]+, /.test(s)).map((s) => ({ sku: s.split(', ')[0], text: plain(s), canAdd: /type=number/.test(s) }));
  return { r, t, e, goods, raw: html };
};
const row = (st, id) => st.e.find((e) => e._id === id);
export const status = (st, id) => row(st, id)?.label?.match(/[A-Z]{4,}/)?.[0];
const good = (st, sku) => st.goods.find((g) => g.sku === sku);
export const available = (st, sku = 'MED-01') => +(good(st, sku)?.text.match(/ พร้อม (\d+)/)?.[1] ?? 0);
export const real = (st, sku = 'MED-01') => { const m = good(st, sku)?.text.match(/ มี (-?\d+)/); return m ? +m[1] : undefined; };
export const balances = (st) => Object.fromEntries(st.e.filter((e) => e.label === LABEL.receive).map((e) => [e._id, +e.text.match(/ มี (-?\d+)/)[1]]));
