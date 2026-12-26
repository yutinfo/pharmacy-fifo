const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LIB = `
const norm = (s) => (s ?? '').replace(/\\s+/g, ' ').trim();
const seen = (e) => !!e && e.checkVisibility() && e.getClientRects().length > 0;
const all = (s, root = document) => [...root.querySelectorAll(s)];
const top = () => document.querySelector('dialog[open]') || document;
const nameOf = (e) => norm(e.getAttribute('aria-label') || e.textContent);
const labelOf = (e) => norm(e.getAttribute('aria-label') || [...(e.closest('label')?.childNodes || [])].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '));
const starts = (a, b) => a === b || a.startsWith(b + ' ') || a.startsWith(b + '\\u00a0');
const control = (q) => {
  if (q.field) return all('input,select,textarea', top()).filter((e) => e.type !== 'hidden' && (q.exact ? labelOf(e) === q.field : starts(labelOf(e), q.field)));
  if (q.summary) return all('summary', top()).filter((e) => norm(e.querySelector('h2')?.textContent).startsWith(q.summary));
  if (q.row !== undefined) return tables().filter((t) => t.heads.includes(q.head)).flatMap((t) => t.rows.filter((r) => r.cells[q.head] === q.row || starts(r.cells[q.head], q.row)).flatMap((r) => all('a', r.tr)));
  const list = all('button,a', top());
  if (q.tab) return all('nav a').filter((e) => starts(nameOf(e), q.tab));
  return list.filter((e) => (q.has ? nameOf(e).includes(q.has) : q.exact ? nameOf(e) === q.name : starts(nameOf(e), q.name)));
};
const tables = () => all('table').filter(seen).map((t) => {
  const heads = all('th', t).map((h) => norm(h.textContent));
  return { heads, rows: all('tbody tr', t).filter(seen).map((tr) => { const tds = all('td', tr); return { tr, tds: Object.fromEntries(heads.map((h, i) => [h, tds[i]])), cells: Object.fromEntries(heads.map((h, i) => [h, norm(tds[i]?.textContent)])) }; }) };
});
const table = (...need) => tables().find((t) => need.every((h) => t.heads.includes(h)));
const heading = (start) => all('h2').find((h) => seen(h) && norm(h.textContent).startsWith(start));
const after = (root, label) => { const dt = all('dt', root).find((d) => norm(d.textContent).startsWith(label)); return dt ? norm(dt.nextElementSibling.textContent) : ''; };
const value = (label) => { const l = all('b,small', document).find((e) => seen(e) && norm(e.textContent) === label); return l ? norm(l.parentElement.querySelector('em')?.textContent) : null; };
const cards = () => all('article').filter((a) => seen(a) && a.querySelector('code') && a.querySelector('h2'));
const lines = () => all('li').filter((li) => seen(li) && li.querySelector('code'));
`;

const run = (p, fn, ...args) => p.eval(`(...a) => { ${LIB}; return (${fn})(...a); }`, ...args);

async function idle(p) {
  await p.eval(() => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 30))));
  const end = Date.now() + 15000;
  for (let calm = 0; calm < 3; ) {
    if (Date.now() > end) throw new Error('หน้าจอยังรอคำตอบเกิน 15 วินาที');
    await sleep(25);
    calm = p.open.size ? 0 : calm + 1;
  }
}

const exists = (p, q) => run(p, (q) => control(q).some(seen), q);

async function point(p, q, at) {
  return run(p, (q, at) => {
    const e = control(q).find(seen);
    if (!e) return null;
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const r = e.getClientRects()[0];
    const x = at === 'left' ? r.left + 10 : r.left + Math.min(r.width / 2, 200), y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, disabled: !!e.disabled || !!e.closest('[inert]'), covered: hit && (e === hit || e.contains(hit) || hit.contains(e)) ? null : hit?.outerHTML.slice(0, 120) };
  }, q, at);
}

async function press(p, { x, y }, clickCount = 1) {
  for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
}

async function click(p, q, { at, times = 1 } = {}) {
  const t = await point(p, q, at);
  if (!t) throw new Error('ไม่พบบนหน้าจอ: ' + JSON.stringify(q));
  if (t.disabled) return false;
  if (t.covered) throw new Error('ถูกบังอยู่ กดไม่ได้: ' + JSON.stringify(q) + ' โดย ' + t.covered);
  for (let i = 1; i <= times; i++) await press(p, t, i);
  await idle(p);
  return true;
}

async function chars(p, s) {
  for (const ch of String(s)) {
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
  }
}

async function clear(p) {
  await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers: 2, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, commands: ['selectAll'] });
  await p.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
}

async function open(p, summary) {
  const closed = await run(p, (s) => control({ summary: s }).some((e) => seen(e) && !e.parentElement.open), summary);
  if (closed) await click(p, { summary });
}

const read = (p, field) => run(p, (f) => control({ field: f }).find(seen)?.value ?? null, field);

async function fill(p, field, v) {
  await click(p, { field });
  if ((await read(p, field)) !== '' || (await run(p, (f) => control({ field: f }).find(seen).type, field)) === 'number') await clear(p);
  if (String(v) === '') await p.key('Backspace', 8);
  else await chars(p, v);
}

async function date(p, field, iso) {
  const [y, m, d] = iso.split('-');
  for (const order of [[d, m, y], [m, d, y], [y, m, d]]) {
    await run(p, () => document.activeElement?.blur());
    await click(p, { field }, { at: 'left' });
    await chars(p, order.join(''));
    if ((await read(p, field)) === iso) return;
  }
  throw new Error(`พิมพ์วันที่ ${iso} ลงช่อง ${field} ไม่ได้ ได้ ${await read(p, field)}`);
}

async function choose(p, field, prefix, exact = false) {
  const q = { field, exact };
  const now = () => run(p, (q) => { const s = control(q).find(seen); return s.options[s.selectedIndex].textContent.trim(); }, q);
  if ((await now()).startsWith(prefix)) return;
  await run(p, (q) => { const s = control(q).find(seen); s.scrollIntoView({ block: 'center' }); s.focus(); }, q);
  for (let i = 0; i < prefix.length && !(await now()).startsWith(prefix); i++) {
    await chars(p, prefix[i]);
    await idle(p);
    if (!(await exists(p, q))) break;
  }
  if ((await exists(p, q)) && !(await now()).startsWith(prefix)) throw new Error(`เลือก ${prefix} ในช่อง ${field} ไม่ได้`);
}

const esc = async (p) => {
  if (await run(p, () => !!document.querySelector('dialog[open]'))) {
    await p.key('Escape', 27);
    await idle(p);
  }
};

const entry = async (p) => { const h = await p.send('Page.getNavigationHistory'); return h.entries[h.currentIndex].id; };

async function back(p, entryId) {
  if ((await entry(p)) === entryId) return;
  await p.send('Page.navigateToHistoryEntry', { entryId });
  await idle(p);
}

const onShop = (p) => run(p, () => cards().length > 0 || all('input').some((e) => seen(e) && e.placeholder.startsWith('ชื่อหรือ SKU')));
const onCart = (p) => run(p, () => !!heading('ตะกร้าสั่งจอง'));

async function goShop(p) {
  await esc(p);
  if (await onShop(p)) return;
  for (const q of [{ name: 'รายการสินค้า' }, { has: 'ร้านขายยา' }]) {
    if (await exists(p, q)) await click(p, q);
    if (await onShop(p)) return;
  }
  throw new Error('กลับหน้าร้านไม่ได้');
}

async function goCart(p) {
  await esc(p);
  if (await onCart(p)) return;
  await goShop(p);
  if (await onCart(p)) return;
  await click(p, { name: 'ตะกร้า' });
  if (!(await onCart(p))) throw new Error('เปิดตะกร้าไม่ได้');
}

export async function signIn(p, who, password) {
  await click(p, { name: 'เข้าสู่ระบบพนักงาน' });
  await fill(p, 'ชื่อผู้ใช้', who);
  await fill(p, 'รหัสผ่าน', password);
  await click(p, { name: 'เข้าสู่ระบบ', exact: true });
}

export async function signOut(p) {
  await click(p, { name: 'ออกจากระบบ' });
}

export async function loginError(p) {
  return run(p, () => all('[role=alert]').filter(seen).map((e) => norm(e.textContent)).join(' ') || null);
}

const TABS = { bills: ['บิลสั่งซื้อ'], stock: ['สินค้า', 'ล็อต FIFO'], sales: ['ยอดขายรายวัน'], staff: ['พนักงาน'], history: ['บันทึกตรวจสอบ', 'ประวัติ'] };

async function backOffice(p) {
  if (!(await run(p, () => all('nav a').some((a) => seen(a) && /บิลสั่งซื้อ|สินค้า$|ล็อต/.test(nameOf(a).replace(/ \d+$/, ''))))) && (await exists(p, { name: 'ระบบหลังบ้าน' }))) await click(p, { name: 'ระบบหลังบ้าน' });
}

export async function pages(p) {
  await esc(p);
  await backOffice(p);
  const got = await run(p, () => all('a').filter(seen).map(nameOf));
  const has = (label) => got.some((n) => n === label || n.startsWith(label + ' '));
  const out = Object.entries(TABS).filter(([, labels]) => labels.some(has)).map(([k]) => k);
  if (got.some((n) => n.includes('ร้านขายยา'))) out.unshift('shop');
  if (has('เข้าสู่ระบบพนักงาน')) out.push('login');
  return out;
}

async function tab(p, label) {
  await esc(p);
  await backOffice(p);
  await click(p, { tab: label });
}

export async function openPage(p, name) {
  if (name === 'shop') return goShop(p);
  await esc(p);
  await backOffice(p);
  for (const label of [...TABS[name], ...(name === 'bills' ? ['ประวัติ'] : [])]) if (await exists(p, { tab: label })) return tab(p, label);
  throw new Error('ไม่มีเมนูของหน้า ' + name);
}

export async function searchProducts(p, q) {
  await goShop(p);
  await fill(p, 'ค้นหา', q);
  await idle(p);
}

async function cartLines(p) {
  const from = await entry(p), shop = await onShop(p);
  if (!(await onCart(p))) await goCart(p);
  const out = await run(p, () => lines().map((li) => {
    const code = li.querySelector('code'), m = norm(code.parentElement.textContent).match(/· ([\d,.]+) บาท \/ (.+)$/), [name, sum] = all(':scope > b', li).map((b) => norm(b.textContent));
    const text = norm(li.textContent), limit = text.match(/มีพร้อมขายแค่ (\d+)/);
    return { sku: norm(code.textContent), name, unit: m?.[2], price: m?.[1], sum, qty: Number(li.querySelector('input').value), free: limit ? Number(limit[1]) : null, over: all('button', li).some((b) => nameOf(b).startsWith('ปรับเป็น')), changed: text.includes('ราคาเปลี่ยน'), closed: text.includes('ปิดขายแล้ว') };
  }));
  const sum = await run(p, () => value('ยอดรวมสุทธิ'));
  if (!shop) await back(p, from);
  else if (!(await onShop(p))) await goShop(p);
  return { list: out, total: sum ?? '0.00' };
}

export async function products(p) {
  await goShop(p);
  const list = await run(p, () => cards().map((a) => {
    const text = norm(a.innerText), price = a.querySelector('em'), m = text.match(/(?:พร้อมขาย|เหลือน้อย ·) (\d+) /), out = text.includes('สินค้าหมด');
    return { sku: norm(a.querySelector('code').textContent), name: norm(a.querySelector('h2').textContent), unit: norm(price.parentElement.textContent).split('/ ')[1], price: norm(price.textContent), free: out ? 0 : m ? Number(m[1]) : null, out, qty: Number(a.querySelector('input')?.value ?? 0) };
  }));
  const sums = list.some((x) => x.qty) ? Object.fromEntries((await cartLines(p)).list.map((x) => [x.sku, x.sum])) : {};
  return list.map((x) => ({ ...x, sum: x.qty ? sums[x.sku] : '0.00' }));
}

async function quantityField(p, sku) {
  const field = 'จำนวน ' + sku;
  if (await exists(p, { field })) return field;
  await goShop(p);
  if (await exists(p, { field })) return field;
  const t = await run(p, (sku) => {
    const a = cards().find((a) => norm(a.querySelector('code').textContent) === sku);
    return a ? norm(a.querySelector('h2').textContent) : null;
  }, sku);
  return { add: t };
}

export async function setQuantity(p, sku, n) {
  let field = await quantityField(p, sku);
  if (typeof field !== 'string') {
    if (String(n) === '0' || n === '' || !field.add) return;
    const added = (await exists(p, { name: 'เพิ่ม ' + field.add, exact: true })) && (await click(p, { name: 'เพิ่ม ' + field.add, exact: true }));
    if (!added || String(n) === '1') return;
    field = 'จำนวน ' + sku;
    if (!(await exists(p, { field }))) await goCart(p);
  }
  await fill(p, field, n);
  await p.key('Enter', 13);
  await idle(p);
}

export async function stepQuantity(p, sku, n) {
  const q = { name: (n > 0 ? 'เพิ่ม ' : 'ลด ') + sku, exact: true };
  if (!(await exists(p, q))) await goShop(p);
  for (let i = 0; i < Math.abs(n); i++) await click(p, q);
}

export async function cart(p) {
  return (await cartLines(p)).list.map(({ sku, qty, price, sum }) => ({ sku, qty, price, sum })).sort((a, b) => (a.sku < b.sku ? -1 : 1));
}

export async function total(p) {
  return (await cartLines(p)).total;
}

export async function placeOrder(p, name, phone, { times = 1 } = {}) {
  await goCart(p);
  if (!(await exists(p, { name: 'ยืนยันสั่งซื้อ' }))) return false;
  await fill(p, 'ชื่อผู้สั่งซื้อ', name);
  await fill(p, 'เบอร์โทรศัพท์', phone);
  return click(p, { name: 'ยืนยันสั่งซื้อ' }, { times });
}

export async function failure(p) {
  await idle(p);
  const messages = await run(p, () => [...all('[role=alert]').filter(seen), ...all('p').filter((e) => seen(e) && !e.matches('[role=alert]') && /ไม่ได้|ถูกกัก|หมดอายุ/.test(e.textContent))].map((e) => norm(e.textContent)));
  let items = [], atLimit = [];
  if ((await onShop(p)) || (await onCart(p))) {
    const { list } = await cartLines(p);
    const pick = ({ sku, name, unit, price, free }) => ({ sku, name, unit, price, free });
    const bad = list.filter((x) => x.over || x.changed || x.closed);
    if (bad.some((x) => x.free === null)) {
      const stock = Object.fromEntries((await products(p)).map((x) => [x.sku, x.free]));
      for (const x of bad) x.free ??= stock[x.sku];
    }
    items = bad.map(pick).sort((a, b) => (a.sku < b.sku ? -1 : 1));
    atLimit = list.filter((x) => !bad.includes(x) && x.free !== null).map(pick);
  }
  return messages.length || items.length || atLimit.length ? { items, atLimit, messages } : null;
}

export async function receiptShown(p) {
  await idle(p);
  return run(p, () => {
    const h = heading('ใบยืนยันคำสั่งซื้อ');
    if (!h) return { id: null, status: null, total: null, items: [], highlighted: false, inView: false };
    const box = h.closest('details'), id = Number(h.querySelector('code').textContent.slice(1)), text = norm(box.querySelector('summary').textContent);
    const r = h.getBoundingClientRect(), banners = all('p').filter((e) => seen(e) && e.textContent.includes('สั่งซื้อสำเร็จ'));
    return {
      id,
      status: /ส่งมอบแล้ว/.test(text) ? 'COMPLETED' : /ยกเลิกแล้ว/.test(text) ? 'CANCELLED' : 'PLACED',
      total: value('ยอดที่ต้องชำระ'),
      items: table('สินค้า', 'จำนวน').rows.map((x) => ({ sku: norm(x.tds['สินค้า'].querySelector('code').textContent), name: norm(x.tds['สินค้า'].querySelector('b').textContent), qty: parseInt(x.cells['จำนวน']) })),
      highlighted: banners.length === 1 && banners[0].textContent.includes('#' + id),
      inView: r.top >= 0 && r.bottom <= innerHeight,
    };
  });
}

const searchBox = (p) => exists(p, { field: 'ค้นหา' });

export async function searchRecords(p, q) {
  await esc(p);
  if (await run(p, () => !!table('SKU', 'จุดเตือน'))) await tab(p, 'ล็อต FIFO');
  if (!(await searchBox(p))) throw new Error('หน้านี้ไม่มีช่องค้นหา');
  await fill(p, 'ค้นหา', q);
  await p.key('Enter', 13);
  await idle(p);
}

const status = (t) => (/ส่งมอบแล้ว/.test(t) ? 'COMPLETED' : /ยกเลิกแล้ว/.test(t) ? 'CANCELLED' : 'PLACED');

const detail = (p) => run(p, () => {
  const h = heading('บิล #');
  if (!h) return null;
  const box = h.closest('details'), t = table('ครั้งรับ', 'ล็อต', 'จำนวน'), end = after(box, 'ยกเลิกแล้ว') || after(box, 'ส่งมอบแล้ว');
  const cost = after(box, 'ต้นทุนรวม');
  return {
    id: Number(h.querySelector('code').textContent.slice(1)),
    customer: after(box, 'ชื่อลูกค้า'),
    cost: cost ? cost.replace(' บาท', '') : null,
    cuts: t.rows.map((r) => ({ receipt: Number(r.cells['ครั้งรับ'].slice(1)), lot: r.cells['ล็อต'], qty: Number(r.cells['จำนวน'].slice(1)) })),
    unitCosts: t.heads.includes('ต้นทุน/หน่วย') ? t.rows.map((r) => r.cells['ต้นทุน/หน่วย']) : [],
    by: end ? end.split(' · ')[1] : null,
    reason: after(box, 'เหตุผล') || null,
  };
});

const sold = (p) => run(p, () => table('ประเภท', 'ครั้งรับ').rows.filter((r) => r.cells['ประเภท'] === 'ขาย').map((r) => ({ id: Number(r.cells['ผู้ทำ / เลขบิล'].match(/#(\d+)/)[1]), status: r.cells['ผู้ทำ / เลขบิล'], receipt: Number(r.cells['ครั้งรับ'].slice(1)), lot: r.cells['ล็อต'], qty: -Number(r.cells['จำนวน ±']) })));

async function traced(p) {
  const query = await read(p, 'ค้นหา'), found = await sold(p), out = [];
  for (const id of [...new Set(found.map((r) => r.id))]) {
    await searchRecords(p, '#' + id);
    const mine = (await sold(p)).filter((r) => r.id === id);
    out.push({ id, status: status(mine[0].status), total: null, cost: null, unitCosts: [], customer: null, cuts: mine.map(({ receipt, lot, qty }) => ({ receipt, lot, qty })).sort((a, b) => a.receipt - b.receipt), by: null, reason: null });
  }
  if (out.length) await searchRecords(p, query);
  return out;
}

export async function bills(p) {
  await idle(p);
  const receipt = await run(p, () => {
    const h = heading('ใบยืนยันคำสั่งซื้อ');
    if (!h) return null;
    const id = (e) => Number(e.textContent.match(/#(\d+)/)[1]);
    return [{ id: id(h) }, ...all('a').filter((a) => seen(a) && /^#\d+ /.test(norm(a.textContent))).map((a) => ({ id: id(a) }))];
  });
  if (receipt) return receipt;
  if (await run(p, () => !!table('ประเภท', 'ครั้งรับ'))) return traced(p);
  const listed = () => run(p, () => table('เลขบิล', 'สถานะ', 'ลูกค้า')?.rows.map((r) => ({ id: Number(r.cells['เลขบิล'].slice(1)), status: r.cells['สถานะ'], total: r.cells['ยอดรวม'] })) ?? null);
  const rows = await listed();
  if (!rows) return [];
  const query = await read(p, 'ค้นหา'), out = [];
  for (const row of rows) {
    let d = await detail(p);
    if (d?.id !== row.id) {
      const q = { row: '#' + row.id, head: 'เลขบิล' };
      if (!(await exists(p, q))) await searchRecords(p, query);
      await click(p, q);
      d = await detail(p);
    }
    if (d?.id !== row.id) throw new Error('กดบิล #' + row.id + ' แล้วรายละเอียดไม่เปลี่ยน');
    out.push({ ...d, status: status(row.status), total: row.total });
  }
  return out;
}

export async function receipts(p) {
  if (await run(p, () => !!table('SKU', 'จุดเตือน'))) await tab(p, 'ล็อต FIFO');
  await idle(p);
  return run(p, () => table('รหัส', 'คงเหลือ').rows.map((r) => {
    const s = r.cells['สถานะ'];
    return { id: Number(r.cells['รหัส'].slice(1)), lot: r.cells['ล็อต'].replace(/ ?#\d+$/, ''), received: Number(r.cells['รับ']), left: Number(r.cells['คงเหลือ']), expired: s.replaceAll('ใกล้หมดอายุ', '').includes('หมดอายุ'), soon: s.includes('ใกล้หมดอายุ'), held: s.includes('ถูกกัก'), by: r.cells['ผู้รับ'] };
  }));
}

export async function history(p) {
  await idle(p);
  return run(p, () => {
    const audit = table('ผู้ทำ', 'การกระทำ'), t = audit || table('ประเภท', 'ครั้งรับ');
    return t.rows.map((r) => ({
      id: audit ? Number(r.tr.querySelector('a').hash.split('=')[1]) : null,
      by: r.cells[audit ? 'ผู้ทำ' : 'ผู้ทำ / เลขบิล'],
      text: t.heads.map((h) => r.cells[h]).join(' | '),
    }));
  });
}

export async function stockOf(p, sku) {
  if (!(await run(p, () => !!table('SKU', 'จุดเตือน')))) await tab(p, 'สินค้า');
  return run(p, (sku) => {
    const r = table('SKU', 'จุดเตือน').rows.find((x) => x.cells.SKU === sku);
    return r ? { free: Number(r.cells['พร้อมขาย']), real: Number(r.cells['ยอดจริง']), low: /ใกล้หมด(?!อายุ)/.test(r.cells['สถานะ']) } : null;
  }, sku);
}

async function send(p, name, opt) {
  if (!(await exists(p, { name, ...opt }))) return false;
  return click(p, { name, ...opt });
}

async function pickBill(p, id) {
  await tab(p, 'บิลสั่งซื้อ');
  await searchRecords(p, String(id));
  const d = await detail(p);
  if (d?.id !== Number(String(id).replace('#', ''))) throw new Error('ค้นแล้วไม่เปิดบิล ' + id);
}

async function pickLot(p, key, value) {
  await tab(p, 'ล็อต FIFO');
  const q = { row: value, head: key };
  if (!(await exists(p, q))) await searchRecords(p, value);
  await click(p, q);
}

const FORMS = {
  async product(p, x) {
    await tab(p, 'สินค้า');
    const q = { row: x.sku, head: 'SKU' };
    if (await exists(p, q)) {
      await click(p, q);
      await open(p, 'แก้ไขสินค้า');
    } else {
      if (await exists(p, { name: '+ เพิ่มสินค้า' })) await click(p, { name: '+ เพิ่มสินค้า' });
      await open(p, 'เพิ่มสินค้า');
      await fill(p, 'รหัส SKU', x.sku);
    }
    await fill(p, 'หน่วยนับ', x.unit);
    await fill(p, 'ชื่อสินค้า', x.name);
    await fill(p, 'ราคาขาย (บาท)', x.price);
    await fill(p, 'จุดเตือนใกล้หมด', x.min);
    if ((await run(p, () => control({ field: 'เปิดขายที่หน้าร้าน' }).find(seen).checked)) !== x.open) await click(p, { field: 'เปิดขายที่หน้าร้าน' });
    return (await send(p, 'บันทึกการแก้ไข')) || send(p, 'เพิ่มสินค้า', { exact: true });
  },
  async receive(p, x) {
    await tab(p, 'ล็อต FIFO');
    await open(p, 'รับเข้าสต็อก');
    const [sku, lot] = x.lot.split('/');
    await choose(p, 'สินค้า (SKU)', sku + ' ');
    await fill(p, 'เลขล็อต', lot);
    await date(p, 'วันหมดอายุ', x.expiry);
    await fill(p, 'ต้นทุน/หน่วย (บาท)', x.cost);
    await fill(p, 'จำนวนที่รับ', x.qty);
    return send(p, 'บันทึกรับเข้า');
  },
  async adjust(p, x) {
    await pickLot(p, 'รหัส', 'R' + x.id);
    await click(p, { name: 'ปรับยอด', exact: true });
    await fill(p, 'จำนวนปรับ', x.qty);
    await fill(p, 'เหตุผล', x.reason);
    return send(p, 'ยืนยันปรับยอดคงเหลือ');
  },
  async hold(p, x) {
    await pickLot(p, 'ล็อต', x.lot);
    const label = x.on ? 'กักล็อต' : 'ปลดกัก';
    if (!(await exists(p, { name: label, exact: true }))) return false;
    await click(p, { name: label, exact: true });
    await fill(p, 'เหตุผล', x.reason);
    return send(p, x.on ? 'ยืนยันกักล็อต' : 'ยืนยันปลดกักล็อต');
  },
  async cancel(p, x) {
    await pickBill(p, x.id);
    if (!(await exists(p, { name: 'ยกเลิกบิล', exact: true }))) return false;
    await click(p, { name: 'ยกเลิกบิล', exact: true });
    await fill(p, 'เหตุผล', x.reason);
    return send(p, 'ยืนยันยกเลิกบิล');
  },
  async deliver(p, x) {
    await pickBill(p, x.id);
    return send(p, 'รับเงินและส่งมอบ');
  },
  async staff(p, x) {
    await tab(p, 'พนักงาน');
    const role = { Sale: 'Sales', Stock: 'Stock', StockleAdmin: 'Admin' }[x.role];
    const row = () => run(p, (u) => { const r = table('ชื่อผู้ใช้', 'บทบาท').rows.find((r) => r.cells['ชื่อผู้ใช้'].split(' ')[0] === u); return r ? { role: r.cells['บทบาท'], active: r.cells['สถานะ'] === 'ใช้งาน', locked: r.tr.querySelector('select').disabled || !!r.tr.querySelector('[inert]') || !r.tr.querySelector('button') } : null; }, x.user);
    let now = await row();
    if (!now) {
      await open(p, 'เพิ่มบัญชีพนักงาน');
      await fill(p, 'ชื่อผู้ใช้', x.user);
      await fill(p, 'รหัสผ่าน', x.password);
      await choose(p, 'บทบาท', role, true);
      return send(p, 'สร้างบัญชี');
    }
    if (now.locked) return false;
    if (role && now.role !== role) {
      await choose(p, 'บทบาท ' + x.user, role);
      now = await row();
    }
    if (now.active !== x.active) {
      const at = await run(p, (u, label) => {
        const b = table('ชื่อผู้ใช้', 'บทบาท').rows.find((r) => r.cells['ชื่อผู้ใช้'].split(' ')[0] === u).tr.querySelectorAll('button');
        const e = [...b].find((e) => nameOf(e) === label);
        e.scrollIntoView({ block: 'center' });
        const r = e.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }, x.user, x.active ? 'เปิดใช้งาน' : 'ระงับบัญชี');
      await press(p, at);
      await idle(p);
    }
    return true;
  },
};

export async function submit(p, form, values) {
  await esc(p);
  const sent = await FORMS[form](p, values);
  await idle(p);
  return sent;
}

export async function salesReport(p, day) {
  if (!day) throw new Error('หน้ายอดขายเลือกได้ทีละวัน ไม่มีมุมมองทุกวัน');
  if (!(await exists(p, { field: 'วันที่' }))) await tab(p, 'ยอดขายรายวัน');
  for (let i = 0; i < 60; i++) {
    const now = await read(p, 'วันที่');
    if (now === day) break;
    await click(p, { name: now > day ? 'วันก่อน' : 'วันถัดไป', exact: true });
  }
  if ((await read(p, 'วันที่')) !== day) throw new Error('เลือกวันที่ ' + day + ' ไม่ได้');
  return run(p, () => {
    const bills = Number(value2('บิลที่ส่งมอบ')), total = value2('ยอดขายรวม'), rows = table('เลขบิล', 'ยอดขาย').rows.length;
    function value2(label) { const l = all('small').find((e) => seen(e) && norm(e.textContent) === label); return norm(l.parentElement.querySelector('em').textContent); }
    return rows === bills ? { bills, total } : { bills, total, rows };
  });
}

export async function text(p) {
  await idle(p);
  return run(p, () => document.body.innerText + '\n' + all('input,textarea').filter(seen).map((e) => e.value).join('\n'));
}
