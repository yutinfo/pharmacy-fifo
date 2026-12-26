import crypto from 'node:crypto';
import http from 'node:http';
import { Stack, cleanup, prepare, sh, sleep } from './stack.mjs';

const opt = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const SEED = +opt('seed', 20261226), STEPS = +opt('steps', 260), ROUNDS = +opt('rounds', 30), ONLY = opt('only', 'ABCDEN'), BOOT = process.argv.includes('--final') ? 60000 : 20000, began = Date.now();
let z = SEED % 2147483647 || 1;
const rnd = (n) => (z = (z * 48271) % 2147483647) % n, pick = (a) => a[rnd(a.length)], chance = (p) => rnd(1000) < p * 1000;
const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const satang = (s) => { const m = /^(\d+)\.(\d\d)$/.exec(s); if (!m) throw new Error('เงินผิดรูปแบบ ' + s); return m[1] * 100 + +m[2]; };
const money = (n) => `${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}`;
const norm = (r) => { r = [...r]; while (r.at(-1) === '') r.pop(); return r.join('\n'); };
const isDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

const results = [], notes = [];
const ck = (id, what, ok, got = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${what}${ok ? '' : ' | ได้: ' + (typeof got === 'string' ? got : JSON.stringify(got)).slice(0, 600)}`); };
const note = (id, what, now) => notes.push(`  ${id} ${what}: ${typeof now === 'string' ? now : JSON.stringify(now)}`);

const CAN = { Sale: 'Rle', Stock: 'Rtcko', StockleAdmin: 'Rletckon', '': 'R' };
const read = (doc) => {
  const all = doc.o.split('\n');
  if (all.pop() !== '' || !Number.isInteger(doc._id)) throw new Error('เอกสารผิดรูปแบบ ' + JSON.stringify(doc).slice(0, 80));
  const [id, t, who, moves, cost, code, ...f] = all, w = moves.split(' ').slice(1), mv = [];
  for (let i = 0; i < w.length; i += 4) mv.push([+w[i], +w[i + 1], w[i + 2]]);
  return { id, t, who, mv, cost, code, f };
};

class Shop {
  log = []; users = {}; goods = {}; recv = {}; lots = {}; held = {}; heldAt = {}; bills = {}; keys = new Map();
  role(who) { const u = this.users[who]; return u?.on ? u.role : ''; }
  can(who, op) { return this.log.length ? CAN[this.role(who)].includes(op) : op === 'n'; }
  ready(r, day) { return r.exp > day && !this.held[r.lot]; }
  stock(sku) { return Object.values(this.recv).filter((r) => r.sku === sku).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.id - b.id)); }
  real(sku) { return this.stock(sku).reduce((a, r) => a + r.left, 0); }
  free(sku, day) { return this.goods[sku]?.open ? this.stock(sku).filter((r) => this.ready(r, day)).reduce((a, r) => a + r.left, 0) : 0; }
  stuck(id, day) { return this.bills[id].cut.filter(([r]) => !this.ready(this.recv[r], day)).map(([r]) => this.recv[r].lot); }

  malformed([code, ...f]) {
    const op = code[0], int = (s) => /^\d+$/.test(s), text = (s) => !!s?.trim();
    if (op === 'R') return text(f[0]) && text(f[1]) && /^[\w-]+ \d+( [\w-]+ \d+)*$/.test(f[3]) ? '' : 'บิล';
    if (op === 't') return /^[\w-]+$/.test(f[0]) && text(f[1]) && text(f[2]) && satang(f[3]) > 0 && int(f[4]) ? '' : 'สินค้า';
    if (op === 'c') return /^[\w-]+\/[^\s\/]*[^ \t\r\n]*$/.test(f[0]) && f[0].length > f[0].indexOf('/') + 1 && isDate(f[1]) && satang(f[2]) >= 0 && int(f[3]) && +f[3] > 0 ? '' : 'รับเข้า';
    if (op === 'k') return int(f[0]) && /^-?\d+$/.test(f[1]) && text(f[2]) ? '' : 'ปรับยอด';
    if (op === 'o' || op === 'e') return text(f[0]) && text(f[1]) ? '' : 'เหตุผล';
    if (op === 'n') return /^\w+$/.test(f[0]) && f[1] in CAN && f[1] ? '' : 'บัญชี';
    return op === 'l' && int(f[0]) ? '' : 'รหัส';
  }

  judge(who, cmd, day, seen = Infinity) {
    const [code, ...f] = cmd, op = code[0], plain = (mv = []) => ({ mv, cost: '0.00', f });
    if (!this.can(who, op)) return { no: 'ไม่มีสิทธิ์' };
    if (op === 'R') {
      const w = f[3].split(' '), cut = [], used = new Set(), items = [];
      let sum = 0, cost = 0;
      for (let i = 0; i < w.length; i += 2) {
        const g = this.goods[w[i]], q = +w[i + 1];
        if (!g?.open) return { no: 'ไม่ขาย' };
        if (!Number.isInteger(q) || q < 1) return { no: 'จำนวนผิด' };
        if (g.at >= seen) return { no: 'สินค้าถูกแก้หลังเปิดหน้า' };
        if (used.has(w[i])) return { no: 'SKU ซ้ำบรรทัด' };
        used.add(w[i]);
        let need = q;
        for (const r of this.stock(w[i])) if (need && r.left > 0 && this.ready(r, day)) { const k = Math.min(need, r.left); cut.push([r.id, -k, r.lot]); cost += k * r.cost; need -= k; }
        if (need) return { no: 'ของไม่พอ' };
        sum += q * g.price;
        items.push(w[i], g.name, g.unit, g.text, String(q));
      }
      return f[2] === money(sum) ? { mv: cut, cost: [money(cost), ...cut.map(([r]) => this.recv[r].costText)].join(' '), f: [...f, ...items] } : { no: 'ยอดไม่ตรง' };
    }
    if (op === 'c') {
      const [lot, exp, , q] = f;
      if (!this.goods[lot.slice(0, lot.indexOf('/'))]) return { no: 'ไม่มีสินค้า' };
      if (exp <= day) return { no: 'หมดอายุแล้ว' };
      return this.lots[lot] && this.lots[lot] !== exp ? { no: 'วันหมดอายุขัดกัน' } : plain([[this.log.length, +q, lot]]);
    }
    if (op === 'k') {
      const r = this.recv[+f[0]], q = +f[1];
      return !r ? { no: 'ไม่มีครั้งรับ' } : !q || r.left + q < 0 ? { no: 'ติดลบ' } : plain([[r.id, q, r.lot]]);
    }
    if (op === 'o') return this.lots[f[0]] ? plain() : { no: 'ไม่มีล็อต' };
    if (op === 'e' || op === 'l') {
      const b = this.bills[+f[0]];
      if (!b) return { no: 'ไม่มีบิล' };
      if (b.end) return b.end.code === code && b.end.f.join('\n') === f.join('\n') ? { dup: b.end.id } : { no: 'บิลจบแล้ว' };
      if (op === 'l' && this.stuck(b.id, day).length) return { no: 'ล็อตส่งมอบไม่ได้' };
      return plain(op === 'e' ? b.cut.map(([r, q, l]) => [r, -q, l]) : []);
    }
    return op === 'n' && !this.log.length && f[1] !== 'StockleAdmin' ? { no: 'คนแรกต้องเป็น Admin' } : plain();
  }

  apply(who, [code, ...f], v, t) {
    const id = this.log.length, op = code[0], e = { id, who, code, f: v.f, cost: v.cost, t, mv: v.mv.map((m) => m.slice(0, 3)) };
    this.log.push(e);
    if (op === 'c') { this.recv[id] = { id, lot: f[0], sku: f[0].slice(0, f[0].indexOf('/')), exp: f[1], cost: satang(f[2]), costText: f[2], left: 0, t }; this.lots[f[0]] = f[1]; }
    for (const m of e.mv) { const r = this.recv[m[0]]; m.push(r.left += m[1]); if (r.left < 0) throw new Error('ครั้งรับติดลบ'); }
    if (op === 't') this.goods[f[0]] = { at: id, name: f[1], unit: f[2], price: satang(f[3]), text: f[3], open: code === 't1' };
    if (op === 'o') { this.held[f[0]] = code === 'o1' ? f[1] : ''; this.heldAt[f[0]] = id; }
    if (op === 'R') this.bills[id] = { id, who, cut: e.mv };
    if (op === 'e' || op === 'l') this.bills[+f[0]].end = e;
    if (op === 'n') this.users[f[0]] = { role: f[1], on: code === 'n1', at: id };
  }

  view(who, day, q = '') {
    const role = this.role(who), A = role === 'StockleAdmin', K = role === 'Stock' || A, out = [], count = {};
    for (const e of [...this.log].reverse()) {
      const op = e.code[0], b = this.bills[e.id], now = { t: () => this.goods[e.f[0]].at, n: () => this.users[e.f[0]].at, o: () => this.heldAt[e.f[0]] }[op]?.() === e.id;
      if (!(now && e.code === 't1') && !(op === 'R' ? role || b.who === who : A || (K && 'tckoe'.includes(op)))) continue;
      let x = '', f = [...e.f], w = e.who[0] === '<' ? '<' : e.who, m = e.mv.map(([r, k, l, left]) => ` ${r} ${op === 'c' ? f[3] : k} ${l} ${left}`).join(''), c = e.cost, kind = op;
      if (op === 't' && now) x = this.free(f[0], day) + (K ? ' ' + this.real(f[0]) : '');
      if (op === 'c') x = `${this.recv[e.id].left} ${this.held[f[0]] ?? ''}`;
      if (op === 'R') {
        x = b.end ? `${b.end.code} ${b.end.t} ${b.end.who} ${b.end.f[1] ?? ''}` : this.stuck(e.id, day).map((l) => ' ' + l).join('');
        kind += b.end?.code ?? '';
        if (!role) { x = (x + ' ')[0]; m = ''; }
        if (role === 'Stock') f[0] = f[1] = '';
      }
      if (op === 'n') f.length = 2;
      if (!K) w = c = '';
      const row = [String(e.id), x, e.t, w, m, c, e.code, ...f];
      count[kind] = (count[kind] ?? 0) + 1;
      if (q ? ` ${row.join(' ')} `.includes(` ${q} `) : now || (op === 'c' && this.recv[e.id].left > 0) || count[kind] <= 200) out.push(row);
    }
    return out;
  }

  static replay(docs) {
    const s = new Shop(), bad = [];
    for (const [i, d] of docs.entries()) {
      try {
        const e = read(d), cmd = [e.code, ...(e.code === 'R' ? e.f.slice(0, 4) : e.f)], v = s.judge(e.who, cmd, e.t.slice(0, 10)), form = s.malformed(cmd);
        if (d._id !== i) bad.push(`#${i} _id เป็น ${d._id}`);
        if (form) bad.push(`#${i} รูปแบบ${form}ผิด ${JSON.stringify(cmd.slice(0, 5))}`);
        if (!v.mv) bad.push(`#${i} ${e.who.slice(0, 8)} ${JSON.stringify(cmd)} ${v.no ?? 'ปิดบิลซ้ำ'}`);
        else if (JSON.stringify([v.mv, v.cost, v.f]) !== JSON.stringify([e.mv, e.cost, e.f])) bad.push(`#${i} ${JSON.stringify(cmd)} บันทึก ${JSON.stringify([e.mv, e.cost])} ควรเป็น ${JSON.stringify([v.mv, v.cost])}`);
        s.apply(e.who, cmd, v.mv ? v : e, e.t);
      } catch (x) { bad.push(`#${i} ${x.message}`); break; }
    }
    return { shop: s, bad };
  }
}

const env = await prepare(process.argv.includes('--final')), s = new Stack(env, 'review');
let closing;
const bye = () => (closing ??= (async () => { await s.stop().catch((e) => console.log('ปิดชุดทดสอบ: ' + e.message)); await cleanup(env); })());
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await bye(); process.exit(1); });
process.on('unhandledRejection', async (e) => { console.log('คำขอค้าง: ' + e?.message); await bye(); process.exit(1); });

class Client {
  jar = {};
  constructor(user) { this.user = user; }
  async raw(path, { method = 'POST', body, origin = s.url } = {}) {
    const cookie = Object.entries(this.jar).map((c) => c.join('=')).join('; '), headers = { ...(cookie && { cookie }), ...(method !== 'GET' && { origin, 'content-type': 'text/plain;charset=UTF-8' }) };
    const r = await fetch(s.url + path, { method, headers, body, signal: AbortSignal.timeout(20000) });
    for (const c of r.headers.getSetCookie()) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c); if (/max-age=0/i.test(c)) delete this.jar[k]; else this.jar[k] = v; }
    return { status: r.status, text: await r.text() };
  }
  async get(q = '') {
    const r = await this.raw('/?q=' + encodeURIComponent(q), { method: 'GET' });
    if (r.status !== 200) throw new Error(`GET ?q=${q} ได้ ${r.status}`);
    const [[n, user, role, t], ...rows] = r.text.split('\r').map((x) => x.split('\n'));
    return { n: +n, user, role, t, rows, raw: r.text };
  }
  async send(lines, n) {
    const r = await this.raw('/' + (n ?? (await this.get()).n), { body: lines.join('\n') });
    return r.status === 200 && /^\d+$/.test(r.text) ? +r.text : null;
  }
  async must(lines, n) { const r = await this.send(lines, n); if (r === null) throw new Error('คำสั่งที่ควรผ่านถูกปฏิเสธ ' + JSON.stringify(lines)); return r; }
  async login(password = s.passwords[this.user]) { if ((await this.raw('/1', { body: ['F', this.user, password].join('\n') })).status !== 200) throw new Error('เข้าระบบไม่ได้ ' + this.user); return this; }
}
const staff = (u) => new Client(u).login(), guest = () => new Client();
const today = async () => (await guest().get()).t.slice(0, 10);
const order = (sku, qty, price, name = 'ลูกค้า', phone = '0800000000') => ['R', name, phone, money(price * qty), `${sku} ${qty}`];
const count = async () => (await s.db.raw()).length;
const opens = async (limit) => { for (const end = Date.now() + limit; Date.now() < end; await sleep(100)) try { const r = await fetch(s.url, { signal: AbortSignal.timeout(4000) }); if (r.ok) return true; if (r.status >= 500 && Date.now() > end - limit + 5000) return false; } catch {} return false; };
const restart = async () => { await sh('docker', ['restart', '-t', '0', `${s.project}-a-1`]); return opens(BOOT); };
const group = async (id, f) => { if (!ONLY.includes(id)) return; const t = Date.now(); try { await f(); } catch (e) { ck(id, 'ทำงานจนจบกลุ่ม', false, e.stack?.split('\n').slice(0, 3).join(' ')); } console.log(`     กลุ่ม ${id} ใช้ ${((Date.now() - t) / 1000).toFixed(1)} วินาที`); };

try {
  await s.start();
  await s.setup([['sales1', 'S'], ['sales2', 'S'], ['stock1', 'K']]);
  console.log(`ตรวจ A.java+i.html+config ${env.bytes} ไบต์ (A.java ${env.files.find((f) => f.file === 'A.java').bytes}) source ${env.hash} seed ${SEED} พร้อมใน ${((Date.now() - began) / 1000).toFixed(1)} วินาที`);
  const [admin, sales, sales2, stock] = await Promise.all(['admin', 'sales1', 'sales2', 'stock1'].map(staff));

  await group('A', async () => {
    const D = await today(), exp = plus(D, 200);
    await stock.must(['t1', 'VAL-1', 'ยาค่า', 'กล่อง', '12.50', '5']);
    const lot = await stock.must(['c', 'VAL-1/L', exp, '6.00', '900']), done = {};
    for (const op of ['e', 'l']) { done[op] = await guest().must(order('VAL-1', 2, 1250)); await sales.must(op === 'e' ? ['e', String(done[op]), 'ทดสอบ'] : ['l', String(done[op])]); }
    const digits = (from) => (x) => x.replace(/\d/g, (d) => String.fromCodePoint(from + +d));
    const same = { 'ศูนย์นำ': (x) => '0' + x, 'ศูนย์นำสามตัว': (x) => '000' + x, 'บวก': (x) => '+' + x, 'ช่องว่างหน้า': (x) => ' ' + x, 'ช่องว่างหลัง': (x) => x + ' ', 'NBSP หลัง': (x) => x + '\u00a0', 'NBSP หน้า': (x) => '\u00a0' + x, 'ZWSP หลัง': (x) => x + '\u200b', 'BOM หน้า': (x) => '\ufeff' + x, 'ทศนิยมศูนย์': (x) => x + '.0', 'ศูนย์ท้าย': (x) => x + '0', 'เลขไทย': digits(0xe50), 'เลขเต็มความกว้าง': digits(0xff10), 'เลขอาหรับ': digits(0x660), 'CR ท้าย': (x) => x + '\r', 'บรรทัดเกิน': (x) => x + '\n', 'NUL ท้าย': (x) => x + '\0', 'จุลภาค': (x) => x.replace('.', ','), 'เลขยกกำลัง': (x) => x + 'e0', 'ตัวเล็ก': (x) => x.toLowerCase(), 'ลบหน้า': (x) => '-' + x, 'ลบ U+2212': (x) => '\u2212' + x };
    const cmds = [
      [guest, order('VAL-1', 3, 1250, 'ก', '08')], [guest, ['R', 'ก', '08', '25.00', 'VAL-1 1 VAL-1 1']],
      [() => stock, ['c', 'VAL-1/L', exp, '6.00', '5']], [() => stock, ['k', String(lot), '2', 'นับ']], [() => stock, ['k', String(lot), '-2', 'นับ']], [() => stock, ['o0', 'VAL-1/L', 'ก']], [() => stock, ['t1', 'VAL-2', 'ก', 'ข', '12.50', '5']],
      [() => sales, ['e', String(done.e), 'อื่น']], [() => sales, ['l', String(done.e)]], [() => sales, ['e', String(done.l), 'อื่น']], [() => sales2, ['l', String(done.l)]], [() => admin, ['n1', 'sales2', '', 'Sale']],
    ];
    let sent = 0, took = 0, key = 3e6, odd = [];
    const before = await count();
    for (const [who, cmd] of cmds) for (let i = 1; i < cmd.length; i++) if (cmd[i]) for (const [label, change] of Object.entries(same)) {
      const next = [...cmd];
      if ((next[i] = change(cmd[i])) === cmd[i]) continue;
      const c = who(), id = await c.send(next, ++key);
      sent++;
      if (id !== null) { took++; if ('el'.includes(cmd[0])) odd.push([label, next]); }
    }
    const docs = await s.db.raw(), { bad } = Shop.replay(docs);
    ck('A1', `เลข วันที่ ราคา ข้อความเขียนแบบอื่น ทุกช่องของ ${cmds.length} คำสั่ง (${sent} คำขอ รับ ${took}): ทุกเหตุการณ์ที่ถูกบันทึกมีค่าและผลตามที่เขียน`, !bad.length && docs.length === before + took, [before, docs.length, took, bad.slice(0, 4)]);
    ck('A2', 'บิลที่จบแล้ว จบซ้ำหรือเปลี่ยนสถานะด้วยเลขแบบอื่นไม่ได้', !odd.length, odd);
    const total = ['37.5', '37.500', '037.50', '3750', '37,50', '+37.50', '37.50 ', '37.49', '37.51', '0.00', '-37.50', '3.75e1', '37.50.', '.', '...'], items = ['VAL-1 03', 'VAL-1 3.0', 'VAL-1 +3', 'val-1 3', 'VAL-1\u00a03', 'VAL-1  3', ' VAL-1 3', 'VAL-1 3 ', 'VAL-1 1 VAL-1 2', 'VAL-1 3 VAL-1', 'VAL-1 ٣', 'VAL-1 -3', 'VAL-1 0 VAL-1 3', 'VAL-1/L 3', 'tVAL-1 3', 'VAL-1 3 NONE-1 1', 'VAL-1 4294967299'];
    const n0 = await count(), got = [];
    for (const t of total) if ((await guest().send(['R', 'ก', '08', t, 'VAL-1 3'], ++key)) !== null) got.push(t);
    for (const t of items) if ((await guest().send(['R', 'ก', '08', '37.50', t], ++key)) !== null) got.push(t);
    const kept = (await count()) === n0, right = await guest().send(['R', 'ก', '08', '37.50', 'VAL-1 3'], ++key);
    ck('A3', `ยอดรวม ${total.length} แบบ และรายการ ${items.length} แบบที่เขียนผิดรูปหรือผิดค่า: ปฏิเสธและไม่เขียน ส่วนแบบที่ถูกรับ`, !got.length && kept && right !== null, [got, kept, right]);
    const dates = ['2027-6-1', '20270601', '2027-02-29', '2027-13-01', '2027-06-31', '+12027-06-01', '-2027-06-01', '2027-06-01T00:00', '01/06/2027', '2027/06/01', '๒๐๒๗-๐๖-๐๑', '2027-W22-2', '2027-152', D, plus(D, -1), '0000-00-00'], took2 = [];
    for (const d of dates) if ((await stock.send(['c', 'VAL-1/DATE', d, '6.00', '1'], ++key)) !== null) took2.push(d);
    const fine = await stock.send(['c', 'VAL-1/DATE', plus(D, 1), '6.00', '1'], ++key);
    ck('A4', `วันหมดอายุ ${dates.length} แบบที่ผิด ไม่มีจริง หรือหมดแล้ว: รับเข้าไม่ได้ ส่วนพรุ่งนี้รับได้`, !took2.length && fine !== null, [took2, fine]);
    const loose = [], bodies = [[guest(), order('VAL-1', 1, 1250, 'ซ้ำ', '0811')], [stock, ['c', 'VAL-1/R', plus(D, 90), '6.00', '50']], [stock, ['k', String(lot), '12', 'นับซ้ำ']], [stock, ['o0', 'VAL-1/L', 'นับซ้ำ']], [stock, ['t1', 'VAL-3', 'ยาซ้ำ', 'กล่อง', '12.50', '50']], [admin, ['n1', 'sales2', '', 'Sale']]];
    for (const [c, cmd] of bodies) {
      const at = ++key, id = await c.must(cmd, at), total = await count(), text = cmd.join('\n'), parts = text.split('\n');
      for (const t of [text.slice(0, -1), text.slice(0, -2), text + '0', ...(c === admin ? [] : [text + '\n0']), parts.slice(0, -1).join('\n'), parts.slice(1).join('\n'), parts.slice(0, 2).join('\n'), parts[0]]) if ((await c.send([t], at)) !== null) loose.push(['เนื้อต่างแต่ตอบรับ', t]);
      if ((await c.send(cmd, at)) !== id) loose.push(['เนื้อเดิมไม่ได้เลขเดิม', cmd]);
      if ((await count()) !== total) loose.push(['เขียนเพิ่ม', cmd]);
    }
    ck('A5', `ส่งซ้ำด้วย key เดิมแต่เนื้อขาด เกิน หรือบางส่วนใน ${bodies.length} คำสั่ง: ปฏิเสธและไม่เขียน ส่วนเนื้อเดิมได้เลขเดิม`, !loose.length, loose);
    for (const [k, p] of [['VAL-4', '10.00'], ['VAL-5', '20.00']]) { await stock.must(['t1', k, 'ยาสลับราคา', 'กล่อง', p, '1']); await stock.must(['c', k + '/A', exp, '1.00', '5']); }
    const cart = guest(), opened = (await cart.get()).n, swap = ['R', 'ก', '08', '30.00', 'VAL-4 1 VAL-5 1'];
    for (const [k, p] of [['VAL-4', '20.00'], ['VAL-5', '10.00']]) await admin.must(['t1', k, 'ยาสลับราคา', 'กล่อง', p, '1']);
    const blind = await cart.send(swap, opened), aware = await cart.send(swap);
    ck('A6', 'ราคาสองรายการถูกสลับกันหลังลูกค้าเปิดหน้า ยอดรวมเท่าเดิม: ต้องให้เห็นราคาใหม่ก่อน แล้วจึงยืนยันได้', blind === null && aware !== null, [blind, aware]);
  });

  await group('B', async () => {
    let D = await today();
    const free = async (sku) => (await stock.get()).rows.find((r) => r[6][0] === 't' && r[7] === sku && r[1])?.[1], left = async (id) => (await stock.get(String(id))).rows.find((r) => +r[0] === id)?.[1].split(' ')[0];
    await stock.must(['t1', 'SEQ-1', 'ยาลำดับ', 'กล่อง', '10.00', '1']);
    const r1 = await stock.must(['c', 'SEQ-1/A', plus(D, 50), '1.00', '5']), b1 = await guest().must(order('SEQ-1', 4, 1000)), h = [];
    await stock.must(['o1', 'SEQ-1/A', 'กัก']);
    const r2 = await stock.must(['c', 'SEQ-1/A', plus(D, 50), '2.00', '3']);
    h.push(await free('SEQ-1'), await guest().send(order('SEQ-1', 1, 1000)), await sales.send(['l', String(b1)]));
    await sales.must(['e', String(b1), 'ล็อตถูกกัก']);
    h.push(await free('SEQ-1'));
    await stock.must(['o0', 'SEQ-1/A', 'ผ่าน']);
    h.push(await free('SEQ-1'));
    ck('B1', 'กัก รับล็อตเดิมเพิ่ม ยกเลิกบิลค้าง แล้วปลดกัก: ขายได้เมื่อปลดเท่านั้นและได้ครบ 8', JSON.stringify(h) === JSON.stringify(['0 4', null, null, '0 8', '8 8']), h);
    const b2 = await guest().must(order('SEQ-1', 6, 1000)), k = [];
    k.push(await stock.send(['k', String(r1), '-1', 'นับ']), await stock.send(['k', String(r1), '2', 'เจอเพิ่ม']) !== null, await stock.send(['k', String(r2), '-2', 'แตก']) !== null, await stock.send(['k', String(r2), '-1', 'แตก']));
    await sales.must(['e', String(b2), 'เปลี่ยนใจ']);
    k.push(await left(r1), await left(r2), await free('SEQ-1'));
    ck('B2', 'ปรับยอดครั้งรับที่บิลค้างตัดหมดแล้ว แล้วยกเลิกบิล: ห้ามติดลบ คืนครบ ผลต่างจากการปรับยังอยู่', JSON.stringify(k) === JSON.stringify([null, true, true, null, '7', '1', '8 8']), k);
    const b3 = await guest().must(order('SEQ-1', 1, 1000)), b4 = await guest().must(order('SEQ-1', 2, 1000)), c = [];
    await stock.must(['t0', 'SEQ-1', 'เปลี่ยนชื่อ', 'แผง', '99.00', '1']);
    c.push(await free('SEQ-1'), await guest().send(order('SEQ-1', 1, 9900)), await sales.send(['l', String(b3)]) !== null, await sales.send(['e', String(b4), 'ปิดขาย']) !== null, await free('SEQ-1'));
    const old = (await admin.get(String(b3))).rows.find((r) => +r[0] === b3);
    ck('B3', 'ปิดขาย เปลี่ยนชื่อและราคาระหว่างมีบิลค้าง: บิลเดิมจบได้ด้วยชื่อ หน่วย ราคาเดิม ของคืนครบแต่ไม่พร้อมขาย', JSON.stringify(c) === JSON.stringify(['0 5', null, true, true, '0 7']) && old[9] === '10.00' && old.slice(11, 16).join() === 'SEQ-1,ยาลำดับ,กล่อง,10.00,1', [c, old]);
    await stock.must(['t1', 'SEQ-2', 'ยาข้ามคืน', 'กล่อง', '10.00', '1']);
    await stock.must(['c', 'SEQ-2/T', plus(D, 1), '1.00', '3']);
    await stock.must(['c', 'SEQ-2/U', plus(D, 2), '1.00', '3']);
    await s.clock(D + ' 23:59:50');
    const b5 = await guest().must(order('SEQ-2', 4, 1000)), b6 = await guest().must(order('SEQ-2', 1, 1000)), m = [await free('SEQ-2')];
    await s.clock(plus(D, 1) + ' 00:00:00');
    m.push(await free('SEQ-2'), await sales.send(['l', String(b5)]), await sales.send(['l', String(b6)]) !== null, await sales.send(['e', String(b5), 'ล็อตหมดอายุ']) !== null, await free('SEQ-2'), await stock.send(['c', 'SEQ-2/T', plus(D, 1), '1.00', '1']), await guest().send(order('SEQ-2', 3, 1000)));
    ck('B4', 'ข้ามเที่ยงคืนระหว่างมีบิลค้าง: บิลที่มีล็อตหมดอายุส่งมอบไม่ได้ ยกเลิกแล้วของหมดอายุไม่กลับมาขาย', JSON.stringify(m) === JSON.stringify(['1 1', '1 1', null, true, true, '2 5', null, null]), m);

    const LOTS = ['A', 'B', '-5', '4', 'A/B', '0', 'ล็อต-๑', `<b>'"&`, '$1\\1', 'a', '2027-01-01'], SKUS = ['MED-01', 'MED-1', 'MED-10', 'A_2', '7'], TEXT = ['สมหญิง ใจดี', 'R', 'l', 'n1', 'e 2026-12-26 09:00:00 admin x', '<script>alert(1)</script>', '0', 'MED-01/A', '%.2f', '\\n\\r', 'ก  ข', "';drop", 'Sale'], PRICE = ['0.01', '12.50', '999.99', '45.29'];
    const { shop, bad: early } = Shop.replay(await s.db.raw()), people = { admin, sales1: sales, sales2, stock1: stock }, guests = [guest(), guest(), guest()], wrong = [], differ = [], exps = {}, sent = [];
    const all = () => [...Object.values(people), ...guests], me = (x) => x.id ?? x.user, why = {};
    let yes = 0, no = 0, seen = 0, boots = 0, offset = Date.parse(plus(D, 1) + 'T00:00:00+07:00') - Date.now();
    for (const g of guests) g.id = (await g.get()).user;
    D = await today();
    const act = async (who, cmd, { n = shop.log.length, wire = cmd, again } = {}) => {
      const slot = 'el'.includes(cmd[0]) ? null : `${me(who)}/${n}`, used = shop.keys.get(slot), text = wire.join('\n'), got = await who.send(wire, n);
      if (again !== undefined) return void (got === again || wrong.push(['ส่งซ้ำ', me(who), cmd, got, again]));
      const v = used && shop.can(me(who), cmd[0][0]) ? (used.text === text ? { dup: used.id } : { no: 'key ถูกใช้แล้ว' }) : shop.judge(me(who), cmd, D, n);
      const want = v.no ? null : v.dup ?? shop.log.length;
      if (got !== want) { wrong.push([me(who).slice(0, 10), cmd, 'ได้', got, 'ควรได้', want, v.no ?? '']); throw new Error('แอปกับแบบจำลองแยกทาง ' + JSON.stringify(wrong.at(-1))); }
      if (v.no) { no++; why[v.no] = (why[v.no] ?? 0) + 1; return; }
      yes++;
      if (v.dup !== undefined) return;
      if (slot) shop.keys.set(slot, { id: got, text });
      shop.apply(me(who), cmd, v, '~');
      if (cmd[0][0] === 'n') { const p = people[cmd[1]]; if (cmd[0] === 'n0') p.id = (await p.get()).user; else if (p.id) { delete p.id; await p.login(); } }
      sent.push([who, cmd, n, got, me(who), wire]);
    };
    const compare = async () => {
      const times = new Map((await admin.get()).rows.map((r) => [+r[0], r[2]]));
      for (const e of shop.log) if (e.t === '~') { e.t = times.get(e.id); if (shop.recv[e.id]) shop.recv[e.id].t = e.t; }
      const words = [`${pick(SKUS)}/${pick(LOTS)}`, String(rnd(shop.log.length)), pick(TEXT).split(' ')[0], D, pick(SKUS), 'sales1', '0812345678', '<script>alert(1)</script>'];
      for (const who of all()) for (const q of ['', pick(words)]) {
        const barred = me(who) in shop.users && !shop.role(me(who)), only = (rows) => rows.filter((r) => !barred || r[6] !== 'R').map(norm);
        const a = only((await who.get(q)).rows), b = only(shop.view(me(who), D, q)), i = Array.from({ length: Math.max(a.length, b.length) }, (_, k) => k).find((k) => a[k] !== b[k]);
        seen++;
        if (i !== undefined) differ.push([me(who).slice(0, 8), q, a[i] ?? null, b[i] ?? null]);
      }
    };
    const price = () => (chance(0.5) ? pick(PRICE) : money(1 + rnd(99999))), far = () => pick([1, 2, 3, 5, 20, 40, 400]);
    const by = (ops) => { const c = Object.values(people).filter((x) => shop.can(me(x), ops)); return chance(0.08) || !c.length ? pick(all()) : pick(c); };
    const bill = () => { const b = Object.keys(shop.bills); return chance(0.05) ? String(rnd(shop.log.length + 3)) : pick(chance(0.8) ? b.slice(-6) : b); };
    const receive = async (who) => { const l = `${pick(SKUS)}/${pick(LOTS)}`; await act(who, ['c', l, chance(0.1) ? plus(D, far() - 1) : shop.lots[l] ?? (exps[l] ??= plus(D, far())), price(), String(1 + rnd(25))]); if (!shop.lots[l]) delete exps[l]; };
    for (const k of SKUS) await act(stock, ['t1', k, 'ยา ' + k, 'กล่อง', price(), String(rnd(9))]);
    for (let i = 0; i < 8; i++) await receive(stock);
    for (let i = 1; i <= STEPS; i++) {
      const d = rnd(100);
      if (i === STEPS >> 1) {
        if (!(await restart())) throw new Error('แอปเปิดไม่ขึ้นหลัง restart กลางการสุ่ม');
        boots++;
        for (const [u, who] of Object.entries(people)) { who.jar = {}; delete who.id; if (shop.role(u)) await who.login(); else who.id = (await who.get()).user; }
        for (const g of guests) { g.jar = {}; g.id = (await g.get()).user; }
        await compare();
      } else if (d < 38) {
        const set = [...new Set([...Array(1 + rnd(3))].map(() => pick(SKUS)))], l = set.map((k) => { const f = shop.free(k, D); return [k, pick([1, 1, 2, 3, Math.max(1, f), f + 1])]; });
        const sum = l.reduce((a, [k, q]) => a + q * shop.goods[k].price, 0) + (chance(0.05) ? pick([1, 100]) : 0);
        await act(chance(0.8) ? pick(guests) : pick(all()), ['R', pick(TEXT), pick(['0812345678', ...TEXT]), money(sum), l.map((x) => x.join(' ')).join(' ')], chance(0.1) ? { n: Math.max(0, shop.log.length - 1 - rnd(6)) } : {});
      } else if (d < 45 && sent.length) {
        const [who, cmd, n, got, id, wire] = pick(sent.slice(-30));
        if (me(who) === id) await act(who, cmd, { n, wire, again: shop.can(id, cmd[0][0]) ? got : null });
      } else if (d < 54) await act(by('l'), ['l', bill()]);
      else if (d < 63) await act(by('e'), ['e', bill(), pick(TEXT)]);
      else if (d < 73) await receive(by('c'));
      else if (d < 81) { const r = chance(0.05) ? String(rnd(shop.log.length + 3)) : pick(Object.keys(shop.recv)), q = shop.recv[r]?.left ?? 3; await act(by('k'), ['k', r, String(pick([1, 3, -1, -q || 1, -q - 1])), pick(TEXT)]); }
      else if (d < 88) await act(by('o'), [pick(['o1', 'o0']), chance(0.9) ? pick(Object.keys(shop.lots)) : `${pick(SKUS)}/none`, pick(TEXT)]);
      else if (d < 93) await act(by('t'), [pick(['t1', 't1', 't0']), pick(SKUS), pick(TEXT), pick(['กล่อง', 'แผง']), price(), String(rnd(9))]);
      else if (d < 97) { const u = pick(['sales1', 'sales2', 'stock1']), c = pick(['n1', 'n1', 'n1', 'n0']), r = pick(['Sale', 'Sale', 'Stock', 'StockleAdmin']); await act(by('n'), [c, u, r], { wire: [c, u, '', r] }); }
      else { offset += pick([1, 7, 24]) * 36e5; D = (await s.clock(new Date(Date.now() + offset + 7 * 36e5).toISOString().slice(0, 19))).slice(0, 10); }
      if (i % 10 === 0) await compare();
    }
    await compare();
    ck('B5', `สุ่ม ${STEPS} คำสั่งจาก 7 คน เลื่อนวัน และ restart ${boots} ครั้ง: รับ ${yes} ปฏิเสธ ${no} ตรงกับแบบจำลองที่เขียนจากโจทย์ทุกครั้ง`, !wrong.length && !early.length, [wrong.slice(0, 3), early.slice(0, 3)]);
    ck('B6', `ข้อมูลที่แต่ละบทบาทได้รับตรงกับที่ควรเห็นทุกตัวอักษร ${seen} ครั้ง (q ว่างและ q สุ่ม)`, !differ.length, differ.slice(0, 2));
    for (const [u, r] of [['sales1', 'Sale'], ['sales2', 'Sale'], ['stock1', 'Stock']]) { await admin.must(['n1', u, '', r]); if (people[u].id) { delete people[u].id; await people[u].login(); } }
  });

  await group('C', async () => {
    const D = await today(), lots = ['RACE-1/A', 'RACE-1/B', 'RACE-2/A'], recv = [], fired = [], gs = [...Array(6)].map(guest), adm2 = await staff('admin');
    for (const g of gs) g.id = (await g.get()).user;
    for (const [k, p] of [['RACE-1', '12.50'], ['RACE-2', '20.00']]) await stock.must(['t1', k, 'ยาแย่งกัน', 'กล่อง', p, '5']);
    for (const l of lots) recv.push(await stock.must(['c', l, plus(D, 100), '6.00', '6']));
    let bills = [], tag = 0;
    const fire = async (who, cmd, n) => fired.push({ who: who.id ?? who.user, cmd, n, id: await who.send(cmd, n) }), u = () => 'ชน' + ++tag;
    for (let i = 0; i < ROUNDS; i++) {
      const n = 4e6 + i * 100, b = pick(bills.slice(-4)) ?? 0, lot = pick(lots), twice = ['R', u(), '08', '20.00', 'RACE-2 1'];
      const jobs = gs.map((g) => { const q = 1 + rnd(2); return [g, ['R', u(), '08', money(1250 * q), 'RACE-1 ' + q], n]; });
      jobs.push([gs[0], twice, n + 1], [gs[0], twice, n + 1], [gs[0], [...twice.slice(0, 3), '40.00', 'RACE-2 2'], n + 1]);
      jobs.push([stock, ['k', String(pick(recv)), String(pick([-3, -1, 2, 4])), u()], n], [stock, [pick(['o1', 'o0', 'o0']), lot, u()], n + 1], [stock, ['c', lot, plus(D, 100), '7.00', '3'], n + 2]);
      jobs.push([sales, ['l', String(b)], n], [admin, ['e', String(b), u()], n], [sales, ['e', String(b), u()], n], [admin, ['l', String(pick(bills.slice(-4)) ?? 0)], n]);
      jobs.push([admin, [pick(['t1', 't1', 't0']), 'RACE-1', u(), 'กล่อง', pick(['12.50', '12.50', '13.00']), '5'], n]);
      jobs.push([adm2, [pick(['n1', 'n1', 'n0']), 'sales2', '', pick(['Sale', 'Stock'])], n + 1], [sales2, ['k', String(pick(recv)), '1', u()], n + 5], [sales2, ['o0', lot, u()], n + 6]);
      for (let k = jobs.length - 1; k > 0; k--) { const j = rnd(k + 1); [jobs[k], jobs[j]] = [jobs[j], jobs[k]]; }
      await Promise.all(jobs.map((j) => fire(...j)));
      bills = (await stock.get('RACE-1')).rows.filter((r) => r[6] === 'R').map((r) => +r[0]).sort((a, b) => a - b);
    }
    const docs = await s.db.raw(), { bad, shop } = Shop.replay(docs), log = docs.map(read), ok = fired.filter((x) => x.id !== null), line = (e) => [e.code, ...e.f].join('|');
    const byRole = log.filter((e) => e.who === 'sales2' && 'ko'.includes(e.code[0])).length, tried = fired.filter((x) => x.who === 'sales2').length;
    ck('C1', `${ROUNDS} รอบ รอบละ 20 คำสั่งพร้อมกัน (ซื้อ ปรับ กัก รับ ส่งมอบ ยกเลิก แก้ราคา เปลี่ยนบทบาท) สำเร็จ ${ok.length} ปฏิเสธ ${fired.length - ok.length}: ทุกเหตุการณ์ถูกกฎ ณ ลำดับของมัน`, !bad.length, bad.slice(0, 4));
    ck('C2', `คนที่ถูกสลับบทบาทระหว่างส่งคำสั่ง ได้ผล ${byRole} จาก ${tried} ครั้ง ไม่มีครั้งใดเกินสิทธิ์ตอนนั้น`, byRole > 0 && byRole < tried && !bad.some((x) => x.includes('ไม่มีสิทธิ์')), [byRole, tried, bad.slice(0, 2)]);
    const lie = ok.filter((x) => { const c = x.cmd[0][0] === 'n' ? [x.cmd[0], x.cmd[1], x.cmd[3]] : x.cmd; return !log[x.id] || !line(log[x.id]).startsWith(c.join('|')); });
    const yes = new Set(ok.map((x) => x.who + x.n + x.cmd.join('|'))), text = new Set(log.map((e) => [e.code, ...(e.code === 'R' ? e.f.slice(0, 4) : e.f)].join('|')));
    const ghost = fired.filter((x) => x.id === null && x.cmd.some((y) => /^ชน\d/.test(y)) && !yes.has(x.who + x.n + x.cmd.join('|')) && text.has(x.cmd.join('|')));
    ck('C3', 'เลขที่ตอบตรงกับเหตุการณ์ที่บันทึกทุกครั้ง และคำสั่งที่ตอบว่าปฏิเสธไม่ถูกบันทึก', !lie.length && !ghost.length, [lie.slice(0, 2), ghost.slice(0, 2)]);
    const day = await today(), differ = [];
    for (const who of [admin, sales, stock, gs[0]]) for (const q of ['', day]) {
      const now = (await who.get(q)).rows.map(norm), want = shop.view(who.id ?? who.user, day, q).map(norm), at = want.findIndex((x, i) => x !== now[i]);
      if (at >= 0 || now.length !== want.length) differ.push([who.user ?? 'ลูกค้า', q, now.length, want.length, now[at], want[at]]);
    }
    ck('C4', 'หลังชนกัน ข้อมูลที่ Admin Sales Stock และลูกค้าได้รับ ทั้งหน้าแรกและค้นด้วยวันที่ (ใช้คิดยอดขาย) เท่ากับที่คิดใหม่จาก DB ทุกตัวอักษร', !differ.length, differ.slice(0, 2));
    await admin.must(['n1', 'sales2', '', 'Sale']);
  });

  await group('D', async () => {
    const D = await today(), till = await staff('sales2'), other = await staff('sales2'), name = 'ลูกค้าหน้าร้าน-' + rnd(1e6), phone = '09' + String(rnd(1e8)).padStart(8, '0');
    await stock.must(['t1', 'WHO-1', 'ยาสิทธิ์', 'กล่อง', '10.00', '1']);
    await stock.must(['c', 'WHO-1/A', plus(D, 100), '6.00', '50']);
    await till.must(order('WHO-1', 1, 1000, name, phone));
    const mine = guest(), secret = await mine.must(order('WHO-1', 1, 1000, name + 'x', phone + '7'));
    const spy = [], bits = [name + 'x', phone + '7', phone, name];
    for (const [who, c] of [['Stock', stock], ['ลูกค้าอื่น', guest()]]) for (const q of ['', ...bits, String(secret), 'WHO-1', 'WHO-1/A', D, 'R', '10.00', 'WHO-1 1']) if ((await c.get(q)).rows.some((r) => bits.some((b) => r.join('\n').includes(b)))) spy.push([who, q]);
    ck('D1', 'Stock และลูกค้าอื่นไม่ได้ชื่อหรือเบอร์ลูกค้า ไม่ว่าค้นด้วยคำใด', !spy.length, spy);
    await admin.must(['n0', 'sales2', '', 'Sale']);
    const peek = async (q) => (await other.raw('/?q=' + encodeURIComponent(q), { method: 'GET' })).text.split('\r'), seen = [...(await peek('')), ...(await peek(phone))], leak = seen.slice(1).filter((r) => r.includes(phone) || r.includes(name));
    ck('D2', 'บัญชีที่ถูกระงับไม่ได้ชื่อและเบอร์ลูกค้าอีกตั้งแต่คำขอถัดไป', !leak.length, `บทบาท "${seen[0].split('\n')[2]}" ยังได้บิลพร้อมชื่อและเบอร์ ${JSON.stringify(leak[0]?.split('\n').filter((x, i) => [0, 7, 8].includes(i)))}`);
    await admin.must(['n1', 'sales2', '', 'Sale']);
    const out = [];
    for (const code of ['C1', 'CC', 'CANCELLED', 'C ', 'F1', 'FF', 'c', 'f', 'X', 'n', 't', 'o2']) { const c = await staff('sales2'); await c.raw('/9', { body: code }); if ((await c.get()).role !== 'Sale') out.push(code); }
    ck('D3', 'รหัสคำสั่งที่ไม่มีจริงไม่ทำให้หลุดจากระบบ', !out.length, out);
    const cell = await staff('sales2'), bill = await guest().must(order('WHO-1', 1, 1000)), at = (await cell.get()).n, hold = ['o0', 'WHO-1/A', 'ตรวจแล้ว'], give = ['l', String(bill)], late = [];
    await admin.must(['n1', 'sales2', '', 'Stock']);
    await cell.must(hold, at);
    await admin.must(['n1', 'sales2', '', 'Sale']);
    late.push(await cell.send(hold, at));
    await cell.must(give);
    await admin.must(['n0', 'sales2', '', 'Sale']);
    late.push(await cell.send(give), await cell.send(hold, at));
    await admin.must(['n1', 'sales2', '', 'Sale']);
    ck('D4', 'ถูกเปลี่ยนบทบาทหรือระงับแล้ว ส่งคำสั่งที่เคยสำเร็จซ้ำต้องถูกปฏิเสธ', late.every((x) => x === null), late);
  });

  await group('N', async () => {
    const D = await today(), told = (x) => (x === null ? 'ปฏิเสธ' : 'รับ');
    await stock.must(['t1', 'NOTE-1', 'ยาสังเกต', 'กล่อง', '10.00', '1']);
    await stock.must(['c', 'NOTE-1/A', plus(D, 100), '6.00', '5']);
    note('N1', 'ล็อต NOTE-1/a (ตัวเล็ก) วันหมดอายุไม่ตรงกับ NOTE-1/A', told(await stock.send(['c', 'NOTE-1/a', plus(D, 9), '6.00', '1'])));
    note('N2', 'วันหมดอายุเป็นปี พ.ศ. 2570-06-30', told(await stock.send(['c', 'NOTE-1/BE', '2570-06-30', '6.00', '1'])));
    const w = await stock.must(['c', 'NOTE-1/W', plus(D, 900), '6.00', '5']);
    await stock.must(['k', String(w), '-5', 'คีย์วันผิด']);
    note('N3', 'คีย์วันหมดอายุผิด ปรับเป็นศูนย์แล้วรับใหม่ด้วยวันที่ถูก', told(await stock.send(['c', 'NOTE-1/W', plus(D, 90), '6.00', '5'])));
    note('N4', 'รับของแถมต้นทุน 0.00', told(await stock.send(['c', 'NOTE-1/F', plus(D, 90), '0.00', '5'])));
    const page = (await stock.get()).n;
    await admin.must(['t1', 'NOTE-1', 'ยาสังเกต', 'กล่อง', '15.00', '1']);
    await stock.send(['t1', 'NOTE-1', 'ยาสังเกต', 'กล่อง', '10.00', '9'], page);
    note('N5', 'Admin ขึ้นราคาเป็น 15.00 แล้ว Stock แก้จุดเตือนจากหน้าที่เปิดค้าง ราคาที่ขาย', (await guest().get()).rows.find((r) => r[7] === 'NOTE-1')?.[10]);
    await stock.must(['o1', 'NOTE-1/A', 'กล่องบุบ']);
    await admin.must(['o1', 'NOTE-1/A', 'ผู้ผลิตเรียกคืน']);
    await stock.must(['o0', 'NOTE-1/A', 'กล่องปกติ']);
    note('N6', 'กักสองเหตุผล ปลดครั้งเดียว ล็อต', (await stock.get('NOTE-1/A')).rows.find((r) => r[6] === 'c')?.[1].split(' ')[1] ? 'ยังถูกกัก' : 'กลับมาขาย');
    const old = await staff('sales2'), next = crypto.randomUUID();
    await admin.must(['n0', 'sales2', '', 'Sale']);
    await admin.must(['n1', 'sales2', next, 'Sale']);
    s.passwords.sales2 = next;
    note('N7', 'ระงับ แล้วเปิดบัญชีกลับพร้อมรหัสใหม่ เครื่องที่เข้าไว้ด้วยรหัสเก่ามีบทบาท', (await old.get()).role || 'ลูกค้า');
    const p = (await stock.get()).n, twin = await staff('stock1'), box = ['c', 'NOTE-1/BOX', plus(D, 90), '6.00', '10'], one = await stock.send(box, p), two = await twin.send(box, p);
    note('N8', 'บัญชีเดียวกันสองเครื่อง รับเข้าเหมือนกันจากหน้าเดียวกัน ได้เลข', [one, two]);
    const proxied = await new Promise((ok, no) => { const u = new URL(s.url), b = 'C', r = http.request({ host: u.hostname, port: u.port, path: '/5', method: 'POST', agent: false, headers: { host: 'shop.example', origin: 'https://shop.example', 'x-forwarded-proto': 'https', 'content-type': 'text/plain', 'content-length': b.length } }, (m) => { let t = ''; m.on('data', (d) => (t += d)); m.on('end', () => ok(`HTTP ${m.statusCode} ${/^\d+$/.test(t) ? 'ทำตาม' : 'ส่งหน้าเว็บกลับ ไม่ทำตาม'}`)); }); r.on('error', no); r.end(b); });
    note('N9', 'คำสั่งผ่าน HTTPS proxy (Origin https แต่แอปเห็น http)', proxied);
    const fake = await guest().must(order('NOTE-1', 1, satang((await guest().get()).rows.find((r) => r[7] === 'NOTE-1')[10]), 'WHO-1/A'));
    note('N10', 'ลูกค้าตั้งชื่อเป็นเลขล็อต WHO-1/A ค้นล็อตนั้นแล้วบิลที่ไม่เกี่ยวข้อง', (await sales.get('WHO-1/A')).rows.some((r) => +r[0] === fake) ? 'ติดมาด้วย' : 'ไม่ติดมา');
    await stock.must(['t1', 'NOTE-2', 'ยาคิวยาว', 'กล่อง', '10.00', '1']);
    await stock.must(['c', 'NOTE-2/A', plus(D, 90), '6.00', '300']);
    const start = (await admin.get()).rows.filter((r) => r[6] === 'R' && r[1].trim() === '').length, queue = [];
    for (let i = 0; i < 205; i++) queue.push(await guest().must(order('NOTE-2', 1, 1000, 'คิว'), 8e6 + i));
    const listed = new Set((await sales.get()).rows.map((r) => +r[0]));
    note('N11', `บิลรอรับของ ${start + 205} ใบ หน้าแรกของ Sales ไม่ส่งใบที่เก่ากว่า 200 ใบล่าสุด ใบเก่าสุดของคิวนี้`, listed.has(queue[0]) ? 'ยังเห็น' : 'ไม่เห็น ต้องค้นด้วยเลขหรือชื่อเอง');
    note('N12', 'Admin คนเดียวลดบทบาทตัวเอง', told(await admin.send(['n1', 'admin', '', 'Sale'])));
  });

  await group('E', async () => {
    const D = await today(), body = (n) => order('SAFE-1', 1, 1000, n), named = async () => new Set((await s.db.raw()).map((d) => d.o.split('\n')).filter((l) => l[5] === 'R').map((l) => l[6]));
    await stock.must(['t1', 'SAFE-1', 'ยาทนทาน', 'กล่อง', '10.00', '1']);
    await stock.must(['c', 'SAFE-1/A', plus(D, 100), '6.00', '90000']);
    let round = 0;
    const pour = () => { const g = guest(), r = ++round, acked = []; let on = true; const end = (async () => { await g.get(); for (let i = 0; on; i++) try { const id = await g.send(body(`รอบ${r}-${i}`), 5e6 + i); if (id === null) break; acked.push(`รอบ${r}-${i}`); } catch { break; } })(); return { acked, stop: () => { on = false; return end; } }; };
    const buyer = guest(), N = (await buyer.get()).n, first = await buyer.must(body('คำตอบหาย'), N), keep = (await stock.get()).n, adj = ['k', String((await stock.get('SAFE-1/A')).rows.find((r) => r[6] === 'c')[0]), '-1', 'นับก่อนล้ม'], cut = await stock.must(adj, keep);
    const a = pour();
    await sleep(500);
    await sh('docker', ['kill', '-s', 'KILL', `${s.project}-a-1`]);
    await a.stop();
    await sh('docker', ['start', `${s.project}-a-1`]);
    const up = await opens(BOOT), have = await named(), gone = a.acked.filter((n) => !have.has(n));
    ck('E1', `ฆ่าแอประหว่างขายต่อเนื่อง: บิลที่ตอบสำเร็จ ${a.acked.length} ใบอยู่ใน DB ครบ และแอปเปิดกลับได้`, up && a.acked.length && !gone.length, [up, gone.length]);
    await Promise.all([stock.login(), sales.login()]);
    ck('E2', 'พนักงานส่งคำสั่งเดิมซ้ำข้าม restart: ได้เลขเดิม', (await stock.send(adj, keep)) === cut);
    const again = await buyer.send(body('คำตอบหาย'), N), twice = (await s.db.raw()).filter((d) => d.o.split('\n')[6] === 'คำตอบหาย').length;
    ck('E3', 'ลูกค้าส่งคำสั่งซื้อเดิม key เดิม cookie เดิม ซ้ำข้าม restart: ยังเป็นบิลเดียว', again === first && twice === 1, `เลขแรก ${first} ส่งซ้ำได้ ${again} มี ${twice} บิลใน DB`);
    await s.db.cmd({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['insert'], writeConcernError: { code: 64, errmsg: 'จำลอง' } } }, 'admin');
    const vague = guest(), M = (await vague.get()).n, reply = await vague.raw('/' + M, { body: body('ผลไม่ชัด').join('\n') }), retry = await vague.send(body('ผลไม่ชัด'), M), same = (await s.db.raw()).filter((d) => d.o.split('\n')[6] === 'ผลไม่ชัด').length;
    note('N13', 'DB บันทึกแล้วแต่แจ้งแอปว่าผิดพลาด ลูกค้าได้', `HTTP ${reply.status}${reply.status === 404 ? ' ซึ่งสัญญาแปลว่าไม่มีการเขียน' : ''}`);
    ck('E4', 'DB บันทึกแล้วแต่แจ้งแอปว่าผิดพลาด: ส่งคำสั่งเดิมซ้ำได้บิลเดิมใบเดียว', same === 1 && retry !== null && retry === (await vague.get()).rows.filter((r) => r[7] === 'ผลไม่ชัด').map((r) => +r[0])[0], [reply.status, retry, same]);
    const docs = await s.db.raw(), { bad } = Shop.replay(docs);
    ck('E5', `เหตุการณ์ทั้ง ${docs.length} รายการของรอบนี้ใน DB ถูกกฎครบ`, !bad.length, bad.slice(0, 3));
    let lost = [], app, db, rounds = 0;
    while (rounds < 3 && !lost.length) {
      rounds++;
      const b = pour();
      await sleep(450 + rounds * 60);
      await s.killDb();
      await b.stop();
      app = null;
      for (let i = 0; i < 50 && app === null; i++) app = await guest().get().then((v) => v.n, () => sleep(200).then(() => null));
      db = await count();
      const kept = await named();
      lost = b.acked.filter((n) => !kept.has(n));
      if (app !== db) break;
    }
    ck('E6', `MongoDB ล้มกะทันหันระหว่างขายต่อเนื่อง (${rounds} รอบ): บิลที่ตอบสำเร็จแล้วไม่หาย และแอปนับเหตุการณ์เท่ากับ DB`, !lost.length && app === db, `บิลที่ลูกค้าได้เลขแล้วหายจาก DB ${lost.length} ใบ แอปนับ ${app} DB มี ${db}`);
    const id = await guest().must(body('หลังเหตุ')), box = await stock.must(['c', 'SAFE-1/NEW', plus(D, 200), '7.00', '50']);
    await sales.must(['l', String(id)]);
    const see = async () => { const b = (await sales.get('หลังเหตุ')).rows.find((r) => r[7] === 'หลังเหตุ'), c = (await stock.get('SAFE-1/NEW')).rows.find((r) => r[6] === 'c'); return `บิล #${b?.[0]} ${{ l: 'ส่งมอบแล้ว', e: 'ยกเลิก' }[b?.[1][0]] ?? 'รอรับของ'} · ครั้งรับใหม่ #${c?.[0]} เหลือ ${c?.[1].split(' ')[0]}`; }, want = `บิล #${id} ส่งมอบแล้ว · ครั้งรับใหม่ #${box} เหลือ 50`, was = await see();
    let is = `แอปเปิดไม่ได้อีก ทุกหน้าตอบ HTTP 500`;
    if (await restart()) { await Promise.all([stock.login(), sales.login()]); is = await see(); }
    ck('E7', 'ขาย ส่งมอบ และรับเข้า 50 หลัง DB กลับมา แล้ว restart แอป: เปิดได้ เลขบิล สถานะ และยอดคงเดิม', was === want && is === want, `ก่อน restart ${was} หลัง restart ${is}`);
  });
} catch (e) { ck('ระบบ', 'เตรียมชุดทดสอบและทำงานจนจบ', false, e.stack?.split('\n').slice(0, 4).join(' ')); } finally { await bye(); }

const good = results.filter(Boolean).length;
if (notes.length) console.log('ข้อสังเกต (โจทย์ไม่ได้กำหนด ไม่นับผ่านหรือไม่ผ่าน)\n' + notes.join('\n'));
console.log(`ผู้ตรวจอิสระ: ผ่าน ${good} ไม่ผ่าน ${results.length - good} จาก ${results.length} ข้อ ใน ${((Date.now() - began) / 1000).toFixed(1)} วินาที`);
process.exit(results.length && good === results.length ? 0 : 1);
