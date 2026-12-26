import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { decode, moves } from './app.mjs';
import { Chrome } from './chrome.mjs';

const env = JSON.parse(fs.readFileSync(new URL('./.run/review.json', import.meta.url), 'utf8')), base = env.url, DAY = 86400;
const only = process.argv[2], started = Date.now();
const setClock = (sec) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(Math.trunc(sec))); const f = fs.openSync(env.clockOffsetFile, 'r+'); fs.writeSync(f, b, 0, 8, 0); fs.closeSync(f); };
const thai = (sec = 0) => new Date(Date.now() + 7 * 3600e3 + sec * 1000).toISOString().replace('T', ' ').slice(0, 19);
const day = (d) => thai(d * DAY).slice(0, 10);
const untilMidnight = (d) => Math.round((Date.parse(day(d) + 'T00:00:00+07:00') - Date.now()) / 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sh = spawn('docker', ['exec', '-i', env.dbContainer, 'mongosh', 'a', '--quiet', '--norc'], { stdio: ['pipe', 'pipe', 'ignore'] });
let buf = '', waiting = [], seq = 0;
sh.stdout.on('data', (d) => {
  buf += d;
  for (let m; waiting[0] && (m = buf.match(new RegExp(`<<${waiting[0].id}>>([\\s\\S]*?)<</${waiting[0].id}>>`))); buf = buf.slice(m.index + m[0].length)) waiting.shift().ok(JSON.parse(Buffer.from(m[1].replace(/\s/g, ''), 'base64').toString()));
});
const q = (js) => new Promise((ok, no) => {
  const id = 'q' + ++seq;
  waiting.push({ id, ok });
  setTimeout(() => no(new Error('ฐานข้อมูลไม่ตอบ')), 15000).unref();
  sh.stdin.write(`{let r;try{r=(()=>{${js}})()}catch(e){r={error:e.message}};print('<<'+'${id}>>'+Buffer.from(JSON.stringify(r??null)).toString('base64')+'<</'+'${id}>>')}\n`);
});
const events = async () => (await q('return db.a.find().toArray()')).map(decode);
const wipe = async () => {
  const all = await events(), seen = new Set(), keep = all.filter((e) => e.o === 'n' && env.passwords[e.a[0]] && !seen.has(e.a[0]) && seen.add(e.a[0])).map((e) => e.id);
  if (keep.length !== 4) throw new Error('บัญชีเริ่มต้นไม่ครบ 4 บัญชี พบ ' + keep.length);
  await q(`return db.a.deleteMany({_id:{$nin:${JSON.stringify(keep)}}}).deletedCount`);
};
const onHand = (ev) => { const s = {}; for (const e of ev) for (const m of moves(e)) s[m.r] = (s[m.r] ?? 0) + m.q; return s; };
const cuts = (e) => moves(e).map((m) => `${m.r} ${m.q}`).join(' ');

const attr = (s, n) => { const m = s.match(new RegExp(`(?:^|\\s)${n}=(?:'([^']*)'|"([^"]*)"|([^\\s>]*))`)); return m ? m[1] ?? m[2] ?? m[3] : undefined; };
const plain = (h) => h.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<(td|tr|br|button)\b[^>]*>/g, ' ').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
const LABELS = {};
class Sess {
  cookie = '';
  async send(method, path, { body, origin = base, cookie = this.cookie, type = 'application/x-www-form-urlencoded', keep = true } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (origin !== null) headers.origin = origin;
    if (body !== undefined) headers['content-type'] = type;
    const r = await fetch(base + path, { method, headers, body, redirect: 'manual' }), html = await r.text();
    for (const c of r.headers.getSetCookie()) if (keep) this.cookie = c.split(';')[0];
    const no = +(r.headers.get('location')?.match(/#(\d+)/)?.[1] ?? NaN);
    return { status: r.status, ok: r.status === 302, no, html, text: plain(html), setCookie: r.headers.getSetCookie() };
  }
  read(html) {
    this.html = html;
    this.text = plain(html);
    this.rows = html.slice(html.indexOf('<table')).split(/<tr\b/).slice(1).map((r) => plain('<tr' + r));
    this.forms = html.split('<form').slice(1).map((f) => ({
      action: attr(f, 'action').replace(/>.*/, ''),
      controls: [...f.matchAll(/<(button|input)((?:\s+[^\s=>]+(?:=(?:'[^']*'|"[^"]*"|[^\s>]*))?)*)\s*>((?:(?!<\/?button|<table|<input)[\s\S])*)/g)].map(([, tag, a, rest]) => ({ tag, name: attr(a, 'name'), value: attr(a, 'value') ?? '', type: attr(a, 'type') ?? 'text', text: tag === 'button' ? plain(rest) : '' })),
    }));
    return this;
  }
  async open() { const r = await this.send('GET', '/', { origin: null }); return this.read(r.html); }
  buttons() { return this.forms.flatMap((f) => f.controls.filter((c) => c.tag === 'button').map((c) => c.text)); }
  total() { return this.buttons().find((t) => t.startsWith('สั่งซื้อ'))?.split(' ')[1]; }
  body(label, fields = [], qty = {}) {
    const hit = (c) => c.tag === 'button' && (c.text === label || c.text.startsWith(label + ' ')), f = this.forms.find((x) => x.controls.some(hit));
    const form = f ?? this.forms[LABELS[label]?.form ?? 1], out = [], left = [...fields], q = { ...qty };
    if (!f) out.push(['.', LABELS[label]?.value ?? label]);
    for (const c of form.controls) {
      if (c.tag === 'button') { if (f && hit(c)) out.push([c.name, c.value]); }
      else if (c.type === 'number') { out.push([c.name, String(q[c.name] ?? c.value)]); delete q[c.name]; }
      else out.push([c.name, left.shift() ?? '']);
    }
    out.push(...left.map((v) => ['.', v]), ...Object.entries(q));
    return { action: form.action, body: new URLSearchParams(out).toString() };
  }
  press(label, fields, qty, { key, ...o } = {}) { const r = this.body(label, fields, qty); return this.send('POST', '/' + (key ?? r.action), { body: r.body, ...o }); }
  async run(label, fields, qty, o) { await this.open(); return this.press(label, fields, qty, o); }
  async look(text, label = 'ค้น/คิดยอด') { return this.read((await this.run(label, [text])).html); }
  async cart(qty) { return this.read((await this.run('ค้น/คิดยอด', [], qty)).html); }
  async buy(qty, name = 'ลูกค้าทดสอบ', tel = '0800000000') { await this.cart(qty); return this.press('สั่งซื้อ', [name, tel], qty); }
  async login(user, pw = env.passwords[user]) { const r = await this.run('เข้าระบบ', [user, pw]); if (!r.ok) throw new Error('เข้าระบบไม่ได้: ' + user); return this.open(); }
}

const done = [];
const ck = (id, what, ok, got = '') => { done.push([id, !!ok]); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${what}${ok ? '' : ' | ได้: ' + String(typeof got === 'string' ? got : JSON.stringify(got)).slice(0, 400)}`); };
const group = async (id, f) => { if (only && !id.startsWith(only)) return; try { await f(); } catch (e) { ck(id, 'รันจนจบ', false, e.stack?.split('\n').slice(0, 3).join(' ')); } finally { setClock(0); } };

const admin = new Sess(), sales = new Sess(), sales2 = new Sess(), stock = new Sess();
const need = async (s, ...a) => { const r = await s.run(...a); if (!r.ok) throw new Error('เตรียมข้อมูลไม่ได้: ' + a.join(' ') + ' ' + r.text.slice(0, 200)); return r.no; };
const product = (sku, name, unit, price, min, label = 'เปิดขาย') => need(stock, label, [sku, name, unit, price, String(min)]);
const receive = (lot, exp, cost, n) => need(stock, 'รับเข้า', [lot, '', exp, cost, String(n)]);
const seed = async () => {
  await wipe();
  const at = async (d, f) => { setClock(d * DAY); return f(); }, r = {};
  r.p = await at(-50, () => product('MED-01', 'ยาทดสอบ', 'กล่อง', '12.50', 5));
  r.r1 = await at(-50, () => receive('MED-01/X', day(0), '5.00', 8));
  r.r2 = await at(-40, () => receive('MED-01/Q', day(90), '5.50', 6));
  await at(-40, () => need(stock, 'กัก', ['MED-01/Q', 'รอผลตรวจ']));
  r.r3 = await at(-30, () => receive('MED-01/A', day(180), '6.00', 5));
  r.r4 = await at(-20, () => receive('MED-01/B', day(10), '7.00', 4));
  r.r5 = await at(-10, () => receive('MED-01/A', day(180), '8.00', 3));
  setClock(0);
  return r;
};
const free = async () => { await stock.open(); const m = stock.rows.find((r) => r.includes(' MED-01 ') && /(มี \d+|หมด) \/ -?\d+/.test(r))?.match(/(?:มี (\d+)|หมด) \/ (-?\d+)/); return m ? [+(m[1] ?? 0), +m[2]] : null; };
const short = (r, sku) => new RegExp(`<e>มี \\d+ <td>  <td> ${sku} `).test(r.html);
const sold = (ev) => ev.filter((e) => e.o === 'R');

try {
  for (const [s, u] of [[admin, 'admin'], [sales, 'sales1'], [sales2, 'sales2'], [stock, 'stock1']]) await s.login(u);
  admin.forms.forEach((f, form) => f.controls.forEach((c) => { if (c.tag === 'button') LABELS[c.text.startsWith('สั่งซื้อ') ? 'สั่งซื้อ' : c.text.startsWith('ยอดขาย') ? 'ยอดขาย' : c.text] = { value: c.value, form }; }));

  await group('A01', async () => {
    const r = await seed(), before = await free(), g = new Sess(), o = await g.buy({ 'MED-01': 7 }), ev = await events(), e = sold(ev)[0];
    ck('A01', 'ก่อนขาย พร้อมขาย 12 จริง 26', String(before) === '12,26', before);
    ck('A02', 'ซื้อ 7 ตัด R03×5 R04×2', o.ok && cuts(e) === `${r.r3} -5 ${r.r4} -2`, e && cuts(e));
    ck('A03', 'บิล 87.50 ต้นทุน 44.00 ทุนต่อครั้งรับ 6.00/7.00', e?.label.includes('87.50') && e.costs.split(' ').join() === '44.00,6.00,7.00', [e?.label, e?.costs]);
    ck('A04', 'หลังขาย พร้อมขาย 5 จริง 19 ขึ้นเตือนต่ำ', String(await free()) === '5,19' && stock.rows.some((x) => /5 \/ 19 ต่ำ/.test(x)), stock.rows[1]);
    const c1 = await sales.run('ยกเลิก CANCELLED', ['#' + o.no, 'ลูกค้าเปลี่ยนใจ']), c2 = await sales.run('ยกเลิก CANCELLED', ['#' + o.no, 'ลูกค้าเปลี่ยนใจ']), h = onHand(await events());
    ck('A05', 'ยกเลิกซ้ำสองครั้ง คืนครั้งรับเดิมครั้งเดียว', c1.ok && !c2.ok && h[r.r3] === 5 && h[r.r4] === 4 && h[r.r5] === 3 && String(await free()) === '12,26', [c1.status, c2.status, h]);
    ck('A06', 'ยกเลิกต้องมีเหตุผล', !(await sales.run('ยกเลิก CANCELLED', ['#' + (await new Sess().buy({ 'MED-01': 1 })).no, ''])).ok);
  });

  await group('A10', async () => {
    const r = await seed(), g = new Sess(), o = await g.buy({ 'MED-01': 10 }), e = sold(await events())[0];
    ck('A10', 'ซื้อ 10 ตัด 5/4/1 ต้นทุน 66.00', cuts(e) === `${r.r3} -5 ${r.r4} -4 ${r.r5} -1` && e.costs.startsWith('66.00'), [cuts(e), e.costs]);
    await sales.run('ยกเลิก CANCELLED', ['#' + o.no, 'ทดสอบ']);
    await stock.look('MED-01/A');
    const hit = stock.rows.filter((x) => x.includes('PLACED'));
    ck('A11', 'ค้นล็อต A พบบิลเดียว แยกสองครั้งรับ และเห็นสถานะยกเลิก', hit.length === 1 && hit[0].includes(`${r.r3} -5 MED-01/A`) && hit[0].includes(`${r.r5} -1 MED-01/A`) && hit[0].includes('CANCELLED'), hit);
  });

  await group('A12', async () => {
    await wipe();
    await product('TIE-1', 'รับพร้อมกัน', 'ชิ้น', '1.00', 1);
    let ids = [], times;
    for (let round = 0; round < 5; round++) {
      await sleep(1010 - (Date.now() % 1000));
      ids = [];
      for (let i = 0; i < 8; i++) ids.push(await receive('TIE-1/L' + (8 - i), day(300 - i * 20), '1.00', 1));
      times = new Set((await events()).filter((e) => ids.includes(e._id)).map((e) => e.t));
      if (times.size === 1) break;
      await wipe(); await product('TIE-1', 'รับพร้อมกัน', 'ชิ้น', '1.00', 1);
    }
    for (let i = 0; i < 8; i++) await new Sess().buy({ 'TIE-1': 1 });
    const got = sold(await events()).map((e) => moves(e)[0]?.r);
    ck('A12', `รับวินาทีเดียวกัน 8 ครั้ง (#${ids[0]}–#${ids[7]}) ตัดตามเลขครั้งรับ ไม่ใช่วันหมดอายุหรือเลขล็อต`, times.size === 1 && got.join() === ids.join(), [ids, got, [...times]]);
  });

  await group('A13', async () => {
    await seed();
    await product('LOW-1', 'ของน้อย', 'ชิ้น', '3.00', 1); await receive('LOW-1/A', day(90), '1.00', 1);
    const n = (await events()).length, g = new Sess(), a = await g.buy({ 'MED-01': 13 }), again = await g.open(), keep = again.forms[1].controls.find((c) => c.name === 'MED-01')?.value;
    const h = new Sess(), b = await h.buy({ 'MED-01': 2, 'LOW-1': 2 });
    ck('A13', 'สั่ง 13 จาก 12 ถูกปฏิเสธ ตะกร้ายังอยู่ ระบุ SKU', !a.ok && keep === '13' && short(a, 'MED-01'), [a.status, keep]);
    ck('A14', 'สองรายการแต่ขาดหนึ่ง ไม่เขียนอะไรเลย', !b.ok && short(b, 'LOW-1') && !short(b, 'MED-01') && (await events()).length === n, b.text.slice(0, 200));
  });

  await group('A15', async () => {
    let bad = [];
    for (let i = 0; i < 10; i++) {
      await seed();
      const g = new Sess(); await g.cart({ 'MED-01': 7 });
      const f = g.body('สั่งซื้อ', ['ลูกค้า', '08'], { 'MED-01': 7 }), go = () => g.send('POST', '/' + f.action, { body: f.body }), rs = await Promise.all(Array.from({ length: 5 }, go)), late = await go();
      const other = await g.press('สั่งซื้อ', ['ลูกค้า', '08'], { 'MED-01': 6 }), ev = await events(), nos = new Set([...rs, late].map((r) => r.no));
      await g.cart({ 'MED-01': 6 }); const f2 = g.body('สั่งซื้อ', ['ลูกค้า', '08'], { 'MED-01': 6 }), alt = await g.send('POST', '/' + f.action, { body: f2.body });
      if (nos.size !== 1 || sold(ev).length !== 1 || other.ok || alt.ok || String(await free()) !== '5,19') bad.push([i, [...nos], sold(ev).length, other.status, alt.status]);
    }
    ck('A15', 'ส่ง key เดิมพร้อมกัน 5 ครั้งและส่งซ้ำ ได้บิลเดียวเลขเดิม เปลี่ยนจำนวนถูกปฏิเสธ (10 รอบ)', !bad.length, bad);
  });

  await group('A16', async () => {
    let bad = [];
    for (let i = 0; i < 10; i++) {
      await seed();
      const gs = await Promise.all(Array.from({ length: 20 }, async () => { const g = new Sess(); await g.cart({ 'MED-01': 1 }); return g; }));
      const rs = await Promise.all(gs.map((g, j) => g.press('สั่งซื้อ', ['ลูกค้า' + j, '08' + j], { 'MED-01': 1 }))), ev = await events(), h = onHand(ev), f = await free();
      if (rs.filter((r) => r.ok).length !== 12 || rs.filter((r) => short(r, 'MED-01') && !r.ok).length !== 8 || sold(ev).length !== 12 || String(f) !== '0,14' || Object.values(h).some((x) => x < 0)) bad.push([i, rs.map((r) => r.status).join(), f]);
    }
    ck('A16', '20 คนแย่ง 12 ชิ้น สำเร็จ 12 ไม่พอ 8 ไม่ติดลบ (10 รอบ)', !bad.length, bad);
  });

  await group('A17', async () => {
    let bad = [], both = { l: 0, e: 0 };
    for (let i = 0; i < 10; i++) {
      await seed();
      const o = await new Sess().buy({ 'MED-01': 7 });
      await Promise.all([sales.open(), sales2.open()]);
      const jobs = [() => sales.press('ส่งมอบ COMPLETED', ['#' + o.no]), () => sales2.press('ยกเลิก CANCELLED', ['#' + o.no, 'ชนกัน'])];
      const rs = await Promise.all((i % 2 ? jobs.reverse() : jobs).map((f) => f())), ev = await events(), end = ev.filter((e) => 'el'.includes(e.o)), f = String(await free());
      if (end[0]) both[end[0].o]++;
      await admin.open(); const rep = admin.buttons().find((t) => t.startsWith('ยอดขาย'));
      if (rs.filter((r) => r.ok).length !== 1 || end.length !== 1 || f !== (end[0].o === 'l' ? '5,19' : '12,26') || rep !== (end[0].o === 'l' ? 'ยอดขาย 1 บิล 87.50' : 'ยอดขาย 0 บิล 0.00')) bad.push([i, rs.map((r) => r.status), f, rep]);
    }
    ck('A17', `ส่งมอบชนยกเลิก สำเร็จทางเดียว ยอดขายและสต็อกตรง (10 รอบ: ส่งมอบชนะ ${both.l} ยกเลิกชนะ ${both.e})`, !bad.length, bad);
  });

  await group('A18', async () => {
    const r = await seed(), o = await new Sess().buy({ 'MED-01': 7 });
    await need(stock, 'กัก', ['MED-01/A', 'เรียกคืน']);
    const d = await sales.run('ส่งมอบ COMPLETED', ['#' + o.no]), c = await sales.run('ยกเลิก CANCELLED', ['#' + o.no, 'ล็อตถูกกัก']);
    ck('A18', 'กัก A แล้วส่งมอบไม่ได้ ยกเลิกแล้วจริง 26 พร้อมขาย 4', !d.ok && c.ok && String(await free()) === '4,26', [d.status, c.status, await free()]);
    await need(stock, 'ปลดกัก', ['MED-01/A', 'ผ่านแล้ว']);
    ck('A19', 'ปลดกักแล้วพร้อมขายกลับเป็น 12', String(await free()) === '12,26', await free());
    ck('A20', 'กักโดยไม่มีเหตุผล หรือกักล็อตที่ไม่มี ถูกปฏิเสธ', !(await stock.run('กัก', ['MED-01/A', ''])).ok && !(await stock.run('กัก', ['MED-01/NONE', 'x'])).ok);
  });

  await group('A21', async () => {
    await seed();
    const o = await new Sess().buy({ 'MED-01': 7 }), o2 = await new Sess().buy({ 'MED-01': 1 }), edge = untilMidnight(10);
    setClock(edge - 30); const early = await sales.run('ส่งมอบ COMPLETED', ['#' + o2.no]);
    setClock(edge + 1); const late = await sales.run('ส่งมอบ COMPLETED', ['#' + o.no]), c = await sales.run('ยกเลิก CANCELLED', ['#' + o.no, 'หมดอายุ']), f = await free();
    ck('A21', 'ก่อนเที่ยงคืน D+10 ส่งมอบได้ พอ 00:00 ส่งมอบไม่ได้ ยกเลิกแล้วพร้อมขายเหลือเฉพาะ A 8', early.ok && !late.ok && c.ok && f?.[0] === 8, [early.status, late.status, c.status, f]);
    ck('A22', 'รับเข้าวันหมดอายุวันนี้ไม่ได้ พรุ่งนี้ได้', !(await stock.run('รับเข้า', ['MED-01/T0', '', thai(edge + 1).slice(0, 10), '1.00', '1'])).ok && (await stock.run('รับเข้า', ['MED-01/T1', '', thai(edge + 1 + DAY).slice(0, 10), '1.00', '1'])).ok);
  });

  await group('A23', async () => {
    const r = await seed();
    await new Sess().buy({ 'MED-01': 2 });
    const n = (await events()).length;
    ck('A23', 'ล็อตเดิมวันหมดอายุขัดกัน ถูกปฏิเสธ', !(await stock.run('รับเข้า', ['MED-01/A', '', day(181), '6.00', '1'])).ok);
    ck('A24', 'ปรับจนติดลบ (-4 จากคงเหลือ 3) หรือไม่มีเหตุผล ถูกปฏิเสธ', !(await stock.run('ปรับยอด', ['#' + r.r3, 'นับใหม่', '', '', '-4'])).ok && !(await stock.run('ปรับยอด', ['#' + r.r3, '', '', '', '-1'])).ok && (await events()).length === n);
    const a = await stock.run('ปรับยอด', ['#' + r.r3, 'ของแตก', '', '', '-3']), e = (await events()).at(-1);
    ck('A25', 'ปรับ -3 เหลือ 0 ได้ บันทึกผู้ทำ เหตุผล และครั้งรับ', a.ok && e.w === 'stock1' && e.a.includes('ของแตก') && cuts(e) === `${r.r3} -3` && onHand(await events())[r.r3] === 0, e);
    await stock.open();
    const h = onHand(await events()), shown = Object.keys(h).every((i) => new RegExp(`#${i} รับเข้า .* ${h[i]}( |$)`).test(stock.rows.find((x) => x.startsWith(`#${i} `)) ?? '')), f = await free();
    ck('A26', 'ผลรวมความเคลื่อนไหวใน DB ต่อครั้งรับ = ยอดบนหน้าคลัง และรวมทุกครั้งรับ = ยอดจริงของสินค้า', shown && Object.values(h).reduce((x, y) => x + y) === f[1], [h, f]);
  });

  await group('A27', async () => {
    await seed();
    const old = await new Sess().buy({ 'MED-01': 1 }), g = new Sess(); await g.cart({ 'MED-01': 7 });
    await product('MED-01', 'ชื่อใหม่', 'ขวด', '13.00', 5);
    const r = await g.press('สั่งซื้อ', ['ก', '08'], { 'MED-01': 7 }), n = sold(await events()).length;
    g.read(r.html); const r2 = await g.press('สั่งซื้อ', ['ก', '08'], { 'MED-01': 7 }), ev = sold(await events());
    ck('A27', 'ราคาเปลี่ยน ไม่ตัดของ แสดง 91.00 ยืนยันใหม่จึงขาย', !r.ok && n === 1 && g.total() === '91.00' && r2.ok && ev[1].label.includes('91.00'), [r.status, n, g.total(), r2.status]);
    ck('A28', 'บิลเก่าคงชื่อ หน่วย ราคาเดิม', /ยาทดสอบ กล่อง 12\.50/.test(ev[0].items) && ev[0].label.includes('12.50'), ev[0]?.items);
  });

  await group('A29', async () => {
    await wipe();
    for (const [s, p] of [['SW-A', '10.00'], ['SW-B', '20.00']]) { await product(s, 'สินค้า ' + s, 'ชิ้น', p, 1); await receive(s + '/1', day(90), '1.00', 9); }
    const g = new Sess(); await g.cart({ 'SW-A': 1, 'SW-B': 1 });
    await product('SW-A', 'สินค้า SW-A', 'ชิ้น', '20.00', 1); await product('SW-B', 'สินค้า SW-B', 'ชิ้น', '10.00', 1);
    const r = await g.press('สั่งซื้อ', ['ก', '08'], { 'SW-A': 1, 'SW-B': 1 });
    ck('A29', 'ราคาต่อหน่วยเปลี่ยนแต่ยอดรวมบังเอิญเท่าเดิม ต้องรอยืนยันใหม่และบอกชื่อทั้งสองรายการ', !r.ok && short(r, 'SW-A') && short(r, 'SW-B'), 'สร้างบิลทันที: ' + sold(await events())[0]?.items);
  });

  await group('A30', async () => {
    await seed();
    const n = (await events()).length, bad = [];
    for (const v of ['0', '-1', '1.5', '1e1', 'abc', '1000000', '٣', '+3']) { const g = new Sess(); await g.open(); const b = await g.buy({ 'MED-01': v }); if (b.ok) bad.push(v); }
    const g = new Sess(); await g.cart({ 'MED-01': 7 });
    const f = g.body('สั่งซื้อ', ['ก', '08'], { 'MED-01': 7 }); if ((await g.send('POST', '/' + f.action, { body: f.body.replace('87.50', '1.00') })).ok) bad.push('ยอดรวมปลอม');
    if ((await g.run('สั่งซื้อ', ['', '08'], { 'MED-01': 1 })).ok) bad.push('ไม่มีชื่อ');
    await product('MED-01', 'ยาทดสอบ', 'กล่อง', '12.50', 5, 'ปิดขาย');
    if ((await g.buy({ 'MED-01': 1 })).ok) bad.push('สินค้าปิดขาย');
    ck('A30', 'จำนวน 0 ลบ ทศนิยม ตัวอักษร ยอดปลอม และสินค้าปิดขาย ถูกปฏิเสธ', !bad.length && (await events()).length === n + 1, bad);
    ck('A31', 'ปิดขายแล้วพร้อมขาย 0 จริง 26 และหายจากหน้าร้าน', String(await free()) === '0,26' && !(await new Sess().open()).text.includes('MED-01'), await free());
  });

  await group('A32', async () => {
    await seed();
    const g = new Sess(); await g.cart({ 'MED-01': 7 });
    const f = g.body('สั่งซื้อ', ['ก', '08'], { 'MED-01': 7 }), n = (await events()).length;
    await q("return db.runCommand({collMod:'a',validator:{never:1},validationLevel:'strict',validationAction:'error'})");
    let r; try { r = await g.send('POST', '/' + f.action, { body: f.body }); } finally { await q("return db.runCommand({collMod:'a',validator:{}})"); }
    const mid = (await events()).length, r2 = await g.send('POST', '/' + f.action, { body: f.body }), r3 = await g.send('POST', '/' + f.action, { body: f.body });
    ck('A32', 'DB ปฏิเสธการเขียน ไม่มีข้อมูลค้าง ส่งคำขอเดิมใหม่ได้บิลเดียว', !r.ok && mid === n && r2.ok && r3.no === r2.no && sold(await events()).length === 1, [r.status, mid - n, r2.status, r3.status]);
  });

  await group('A33', async () => {
    await seed();
    const b = []; for (const n of [1, 2, 3]) b.push((await new Sess().buy({ 'MED-01': n })).no);
    setClock(DAY); await need(sales, 'ส่งมอบ COMPLETED', ['#' + b[0]]); await need(sales, 'ยกเลิก CANCELLED', ['#' + b[1], 'ไม่มารับ']);
    const rep = async (d) => (await admin.look(day(d), 'ยอดขาย')).buttons().find((t) => t.startsWith('ยอดขาย'));
    ck('A33', 'ยอดขายรายวัน วันสั่ง 0 บิล วันถัดไป 1 บิล 12.50', (await rep(0)) === 'ยอดขาย 0 บิล 0.00' && (await rep(1)) === 'ยอดขาย 1 บิล 12.50', [await rep(0), await rep(1)]);
    const again = [await sales.run('ยกเลิก CANCELLED', ['#' + b[0], 'x']), await sales.run('ส่งมอบ COMPLETED', ['#' + b[1]]), await sales.run('ส่งมอบ COMPLETED', ['#' + b[0]])];
    ck('A34', 'สถานะปลายทางเปลี่ยนอีกไม่ได้', again.every((x) => !x.ok), again.map((x) => x.status));
  });

  await group('B01', async () => {
    const r = await seed(), order = (await new Sess().buy({ 'MED-01': 1 }, 'ลับสุดยอด', '0899999999')).no;
    await need(admin, 'Sale', ['tmp-sus', 'temporary-1']);
    const sus = await new Sess().login('tmp-sus', 'temporary-1'); await need(admin, 'ระงับ', ['tmp-sus', 'temporary-1']);
    const who = { Guest: new Sess(), Sales: sales, Stock: stock, Admin: admin, 'ถูกระงับ': sus };
    const cmd = [
      ['เปิดขาย', ['MTX-1', 'ชื่อ', 'กล่อง', '1.00', '1'], 'Stock Admin'], ['ปิดขาย', ['MTX-1', 'ชื่อ', 'กล่อง', '1.00', '1'], 'Stock Admin'],
      ['รับเข้า', ['MED-01/M', '', day(60), '1.00', '1'], 'Stock Admin'], ['ปรับยอด', ['#' + r.r5, 'ทดสอบสิทธิ์', '', '', '1'], 'Stock Admin'],
      ['กัก', ['MED-01/B', 'ทดสอบสิทธิ์'], 'Stock Admin'], ['ปลดกัก', ['MED-01/B', 'ทดสอบสิทธิ์'], 'Stock Admin'],
      ['ยกเลิก CANCELLED', null, 'Sales Admin'], ['ส่งมอบ COMPLETED', null, 'Sales Admin'],
      ['Sale', ['tmp-x', 'temporary-1'], 'Admin'], ['Stock', ['tmp-x', 'temporary-1'], 'Admin'], ['Admin', ['tmp-x', 'temporary-1'], 'Admin'], ['ระงับ', ['tmp-x', 'temporary-1'], 'Admin'],
    ], bad = [];
    for (const [role, s] of Object.entries(who)) for (const [label, f, allow] of cmd) {
      const no = f ? null : (await new Sess().buy({ 'MED-01': 1 })).no, n = (await events()).length;
      const res = await s.run(label, f ?? (label[0] === 'ย' ? ['#' + no, 'ทดสอบสิทธิ์'] : ['#' + no])), wrote = (await events()).length - n, want = allow.split(' ').includes(role);
      if (wrote !== +want || res.ok !== want || s.buttons().some((t) => t === label) !== want) bad.push(`${role} ${label} เขียน ${wrote} สถานะ ${res.status}`);
      if (!f) await admin.run('ยกเลิก CANCELLED', ['#' + no, 'ล้าง']);
    }
    ck('B01', `ตารางสิทธิ์ ${Object.keys(who).length} บทบาท × ${cmd.length} คำสั่ง ตรวจที่ server และปุ่มที่เห็นตรงกัน`, !bad.length, bad);
    await sales.run('ยกเลิก CANCELLED', ['#' + order, 'คุณลับสุดยอด โทรมายกเลิก']);
    const g = await new Sess().open(), g2 = new Sess(); await g2.look('#' + order);
    const leak = (s, re) => s.html.match(re)?.[0];
    const secret = /ลับสุดยอด|0899999999|MED-01\/|stock1|sales1|รับเข้า|#\d+ /;
    ck('B02', 'ลูกค้าคนอื่นไม่เห็นบิล ล็อต ต้นทุน พนักงาน แม้ค้นเลขบิล', !leak(g, secret) && !leak(g2, secret) && !leak(sus.read((await sus.send('GET', '/', { origin: null })).html), secret), [leak(g, secret), leak(g2, secret), leak(sus, secret)]);
    await stock.look('MED-01/A'); const st = stock.html; await stock.open();
    ck('B03', 'คลังเห็นเลขบิลจากล็อต แต่ไม่เห็นชื่อ เบอร์ หรือเหตุผลยกเลิกที่มีชื่อลูกค้า', st.includes(`#${order} `) && !/ลับสุดยอด|0899999999/.test(st + stock.html), stock.html.match(/ลับสุดยอด|0899999999/)?.[0]);
    await sales.look('#' + order);
    ck('B04', 'ฝ่ายขายเห็นชื่อ เบอร์ ล็อต แต่ไม่เห็นต้นทุนหรือรายการคลัง', /ลับสุดยอด/.test(sales.html) && /MED-01\/A/.test(sales.html) && !/>รับเข้า|6\.00/.test((await sales.open()).html), sales.rows.slice(0, 4));
    const dump = JSON.stringify(await q('return db.a.find().toArray()'));
    await admin.open();
    ck('B05', 'รหัสผ่านไม่อยู่ใน DB หรือหน้าเว็บ', !Object.values(env.passwords).concat('temporary-1').some((p) => dump.includes(p) || admin.html.includes(p)));
  });

  await group('B10', async () => {
    await seed();
    await need(admin, 'Sale', ['tmp-r', 'temporary-1']);
    const t = await new Sess().login('tmp-r', 'temporary-1'), saw = t.buttons().includes('ส่งมอบ COMPLETED');
    await need(admin, 'Stock', ['tmp-r', 'temporary-1']); await t.open();
    const st = t.buttons(); await need(admin, 'ระงับ', ['tmp-r', 'temporary-1']); await t.open();
    const sus = t.buttons(), log = (await events()).filter((e) => e.o === 'n' && e.a[0] === 'tmp-r');
    ck('B10', 'เปลี่ยนบทบาทและระงับมีผลคำขอถัดไป พร้อม audit ผู้ทำ', saw && !st.includes('ส่งมอบ COMPLETED') && st.includes('รับเข้า') && !sus.some((x) => /รับเข้า|ส่งมอบ|ออก/.test(x)) && log.length === 3 && log.every((e) => e.w === 'admin'), [st, sus, log.length]);
    const s = await new Sess().login('sales1'), oldCookie = s.cookie, g = new Sess(); await g.open(); const pre = g.cookie; await g.login('sales1');
    await s.press('ออก', []); const back = plain((await s.send('GET', '/', { origin: null, cookie: oldCookie, keep: false })).html);
    ck('B11', 'Logout แล้ว cookie เดิมใช้ไม่ได้ และเลข session เปลี่ยนตอน login', !/ส่งมอบ/.test(back) && pre !== g.cookie, back.slice(0, 120));
    ck('B12', 'cookie มี HttpOnly และ SameSite', /HttpOnly/i.test((await new Sess().send('GET', '/', { origin: null })).setCookie[0]) && /SameSite=(Lax|Strict)/i.test((await new Sess().send('GET', '/', { origin: null })).setCookie[0]));
    const n = (await events()).length, bad = [];
    for (const origin of [null, 'null', 'http://evil.example', base.replace(/\d+$/, '1'), base + '.evil.example', base.replace('http:', 'https:')]) { const r = await admin.run('Admin', ['tmp-csrf', 'temporary-1'], {}, { origin }); if (r.ok) bad.push(origin); const o = await admin.press('ออก', [], {}, { origin }); if (o.ok) bad.push('logout ' + origin); }
    ck('B13', 'CSRF: ไม่มี Origin / null / โดเมนอื่น / พอร์ตอื่น / https ไม่เขียนข้อมูล', !bad.length && (await events()).length === n && (await admin.open()).buttons().includes('ระงับ'), bad);
  });

  await group('B14', async () => {
    await seed();
    const n = (await events()).length, bad = [], ends = ['\n', '\r', '\r\n', '\u0085', '\u2028', '\u2029'];
    for (const nl of ends) for (const [who, label, f] of [[stock, 'ปรับยอด', ['#5' + nl + 'x' + nl + 'y', 'เหตุผล', '', '', '1']], [admin, 'Sale', ['tmp-n' + nl + 'nCktocle>Admin', 'temporary-1']]]) {
      const before = (await events()).length; await who.run(label, f); const added = (await events()).slice(before);
      if (added.some((e) => /[\r\n\u0085\u2028\u2029]/.test(e.a[0]) || moves(e).some((m) => m.q > 1))) bad.push([label, JSON.stringify(nl), added.map((e) => e.a)]);
    }
    const g = new Sess(); await g.cart({ 'MED-01': 1 });
    const f = g.body('สั่งซื้อ', ['ก', '08'], { 'MED-01': 1 }), before = (await events()).length;
    const raw = await g.send('POST', '/' + f.action, { body: f.body + '&x=\nL\n2020-01-01 00:00:00\nadmin\n 5 1000\n\nnCktocle>Admin\nhacker\n\n\n\n\n' });
    ck('B14', 'ขึ้นบรรทัดใหม่ในช่องกรอกหรือในตัวคำขอดิบ ปลอมเหตุการณ์ไม่ได้', !bad.length && !raw.ok && (await events()).length === before, [bad, raw.status]);
  });

  await group('B15', async () => {
    await seed();
    const own = await sales.buy({ 'MED-01': 1 }), line = (await q(`return db.a.find().toArray()[${own.no}].o`)).split('\n')[0];
    const victim = (await new Sess().buy({ 'MED-01': 1 }, 'เหยื่อ', '0811')).no, g = new Sess(); await g.cart({ 'MED-01': 1 });
    await sales.look('#' + victim); const act = sales.forms[1].action.replace(/\d+/, (x) => +x + 1);
    const probe = sales.body('ส่งมอบ COMPLETED', ['#' + victim]), prefix = line.split(' ')[0].replace(/\d+$/, act) + (line.includes(' ') ? ' ' : '');
    const evil = g.body('สั่งซื้อ', ['ลูกค้า'], { 'MED-01': 1 }).body.replace(/&\.=(?=&|$)/g, '') + '&zz=' + prefix + probe.body, r = await g.send('POST', '/' + g.forms[1].action, { body: evil });
    await sales.look('#' + victim); const press = await sales.press('ส่งมอบ COMPLETED', ['#' + victim]), saved = (await events()).some((e) => e.o === 'l');
    ck('B15', 'บิลที่ Guest ประกอบเองกลืนคำสั่งส่งมอบของพนักงานไม่ได้', saved, `คำสั่งพนักงานตอบ ${press.status} ไป /#${press.no} (บิลของ Guest #${r.no}) แต่ไม่มีเหตุการณ์ส่งมอบใน DB บิล #${victim} ยัง PLACED`);
  });

  await group('B16', async () => {
    await seed();
    const a = await stock.run('เปิดขาย', ['MED-01/Z9', '', day(100), '3.33', '40']), g = await new Sess().open();
    ck('B16', 'กรอกฟอร์มรับเข้าแล้วกดเปิดขายผิดปุ่ม ต้องไม่เกิดสินค้าไร้ชื่อที่โชว์ล็อตและต้นทุนหน้าร้าน', !a.ok && !g.text.includes('MED-01/Z9'), g.rows.find((x) => x.includes('Z9')));
    const b = await stock.run('รับเข้า', ['MED-01', '-01', day(100).slice(0, 7), '5.00', '10']);
    ck('B17', 'รับเข้าโดยไม่มีเลขล็อตและวันหมดอายุไม่ครบ ต้องถูกปฏิเสธ', !b.ok, (await events()).at(-1).a);
  });

  await group('C01', async () => {
    const r = await seed(), evil = `ยา'"><img src=x onerror=alert(1)>;~<b>`;
    await product('XSS-1', evil, evil, '9.00', 1); await receive(`XSS-1/L'";~<i>`, day(90), '1.00', 5);
    await need(stock, 'กัก', [`XSS-1/L'";~<i>`, evil]); await need(stock, 'ปลดกัก', [`XSS-1/L'";~<i>`, evil]);
    await need(admin, 'Sale', [`u'";~<s>`, 'temporary-1']);
    const o = await new Sess().buy({ 'XSS-1': 1 }, evil, evil);
    const c = await Chrome.launch();
    try {
      const p = await c.page(base + '/', { width: 1440, height: 900 }), bad = [];
      const look = async (who) => { const x = await p.eval(() => ({ tags: [...document.querySelectorAll('td img,td b,td i,td s')].length, on: [...document.querySelectorAll('*')].filter((e) => [...e.attributes].some((a) => /^on/i.test(a.name))).length })); if (x.tags || x.on || p.alerts.length || p.errors.length) bad.push([who, x, p.alerts, p.errors]); };
      await look('Guest'); const name = await p.eval(() => [...document.querySelectorAll('tr')].find((x) => x.textContent.includes('XSS-1'))?.textContent ?? '');
      for (const u of ['sales1', 'stock1', 'admin']) { await p.login(u, env.passwords[u]); await look(u); }
      await p.login(`u'";~<s>`, 'temporary-1'); await look('บัญชีชื่อแปลก');
      ck('C01', 'XSS: ชื่อสินค้า หน่วย ล็อต เหตุผล บัญชี ลูกค้าที่มี \' " ; ~ < แสดงเป็นข้อความ', o.ok && !bad.length && name.includes(evil), [o.status, bad, name]);
      await p.close();
      await wipe(); await seed();
      for (const [s, nm, u, pr, m, n] of [['PARA-500', 'พาราเซตามอล 500 มก. บรรเทาปวดลดไข้', 'แผง 10 เม็ด', '15.00', 20, 120], ['VITC-1000', 'วิตามินซี 1000 มก. ชนิดเม็ดฟู่ รสส้ม', 'หลอด', '189.00', 5, 18]]) { await product(s, nm, u, pr, m); await receive(s + '/L2612', day(400), '8.25', n); }
      await new Sess().buy({ 'MED-01': 10, 'PARA-500': 2 }, 'สมหญิง ใจดี', '081-234-5678');
      const wide = [];
      for (const u of ['', 'sales1', 'stock1', 'admin']) for (const w of [390, 1024, 1440]) {
        const pg = await c.page(base + '/', { width: w, height: 800 });
        if (u) await pg.login(u, env.passwords[u]);
        const over = await pg.eval(() => ({ page: document.documentElement.scrollWidth - innerWidth, inner: Math.max(...[...document.querySelectorAll('form,table')].map((e) => e.scrollWidth - e.clientWidth)), cut: [...document.querySelectorAll('td')].filter((d) => d.textContent.trim() && d.getBoundingClientRect().left >= innerWidth).length }));
        if (over.page > 0 || over.inner > 1 || over.cut) wide.push(`${u || 'Guest'} ${w}px ล้น ${Math.max(over.page, over.inner)}px ช่องที่มองไม่เห็น ${over.cut}`);
        if (process.env.SHOTS) await pg.shot(`${process.env.SHOTS}/review-${u || 'guest'}-${w}.jpg`);
        await pg.close();
      }
      ck('C02', 'ไม่ล้นแนวนอนที่ 390/1024/1440 ทุกบทบาท (นับกล่องที่เลื่อนข้างในด้วย)', !wide.length, wide);
      const g = await c.page(base + '/', { width: 390, height: 844 });
      await g.setQuantity('MED-01', 1); await g.setQuantity('MED-01', 2); await g.reload();
      const kept = await g.quantity('MED-01'), tot = await g.total(); await g.setQuantity('MED-01', 0);
      const F = `(n)=>document.querySelectorAll("form")[1].querySelectorAll("input[name='.']")[n]`;
      await g.setQuantity('PARA-500', 2); const L = (await g.labels()).find((x) => /สั่งซื้อ/.test(x)); await g.type(F, 'มานะ', 0); await g.type(F, '0822222222', 1); await g.click(L);
      const conf = await g.rows('PLACED'), empty = await g.total(), url = await g.eval(() => location.hash);
      ck('C03', 'มือถือ: แก้จำนวน รีเฟรชแล้วตะกร้ายังอยู่ ลบ สั่งซื้อ เห็นใบยืนยัน ตะกร้าว่าง', kept === 2 && tot === '25.00' && conf.length === 1 && /30\.00 .*มานะ 0822222222 .*2 PARA-500/.test(conf[0]) && empty === '0.00', [kept, tot, conf, empty]);
      const s = await c.page(base + '/', { width: 1024, height: 768 }); await s.login('sales1', env.passwords.sales1);
      await s.type(F, url, 0); await s.click((await s.labels()).find((x) => /ค้น/.test(x))); const seen = await s.rows(url);
      await s.type(F, url, 0); await s.click((await s.labels()).find((x) => /ส่งมอบ/.test(x))); const after = await s.rows(url, 'COMPLETED');
      ck('C04', 'ฝ่ายขาย 1024px: ค้นเลขบิล เห็นล็อต กดส่งมอบ สถานะเปลี่ยน', seen.length === 1 && /PARA-500\/L2612/.test(seen[0]) && after.length >= 1, [seen, after]);
      await g.close(); await s.close();
    } finally { await c.close(); }
  });
} catch (e) {
  ck('RUN', 'สคริปต์รันจนจบ', false, e.stack);
} finally {
  setClock(0);
  try { await wipe(); } catch {}
  sh.kill();
}
const fail = done.filter((x) => !x[1]);
console.log(`\nรวม ${done.length} ข้อ ผ่าน ${done.length - fail.length} ไม่ผ่าน ${fail.length}${fail.length ? ' (' + fail.map((x) => x[0]).join(' ') + ')' : ''} ใช้ ${((Date.now() - started) / 1000).toFixed(1)} วินาที`);
process.exit(fail.length ? 1 : 0);
