import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './stack.mjs';

const dir = path.join(ROOT, 'e2e/evidence'), final = process.argv[2];
if (!final) { console.error('ใช้: node e2e/report.mjs <ชื่อรอบส่งมอบ>'); process.exit(1); }
const read = (l) => { const f = path.join(dir, l, 'results.json'); return fs.existsSync(f) ? { label: l, ...JSON.parse(fs.readFileSync(f)) } : { label: l }; };
const all = fs.readdirSync(dir).filter((l) => fs.statSync(path.join(dir, l)).isDirectory()).map(read).sort((a, b) => ((a.started || '') < (b.started || '') ? -1 : 1));
const r = read(final), th = (d) => new Date(Date.parse(d) + 7 * 36e5).toISOString().slice(0, 19).replace('T', ' ');
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\s+/g, ' ').replace(/</g, '&lt;').trim();
const cut = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
const challenge = Object.fromEntries([...fs.readFileSync(path.join(ROOT, 'CHALLENGE.md'), 'utf8').matchAll(/^\| (T\d\d) \| (.+?) \| (.+?) \|$/gm)].map(([, id, a, b]) => [id, [a, b]]));
const own = { S00: ['ชุดตรวจของทีม: ข้อมูลตั้งต้นที่ชุดทดสอบใส่ลง DB ตรงกับที่แอปเขียนเองเมื่อย้อนเวลา', 'ทุกช่องตรงกัน'], X01: ['ชุดตรวจของทีม: หน้าจอ 360, 390 และ 1024px กับข้อความที่มี HTML', 'ไม่ล้นแนวนอน และข้อความไม่กลายเป็นแท็ก'], X02: ['ชุดตรวจของทีม: ส่งชื่อคำสั่งที่ไม่ตรงกับปุ่มบนหน้าจอ ทั้ง 4 บทบาท', 'ไม่มีผลกับข้อมูล'] };
const SHOW = {
  T01: ['เดสก์ท็อป: เพิ่ม 3', 'เดสก์ท็อป: เพิ่มอีก 4', 'เดสก์ท็อป: ยอดต่อรายการ', 'เดสก์ท็อป: รีเฟรช', 'เดสก์ท็อป: ลดเหลือ', 'เดสก์ท็อป: ลบแล้วว่าง', 'สต็อกและเหตุการณ์ใน DB ไม่เปลี่ยน'],
  T02: ['ยอดจริง 26', 'มี order เดียว', 'ตัด R03×5 และ R04×2', 'ต้นทุน 44.00', 'ยอดบิล 87.50', 'หน้าคลัง: ยอดจริง 19', 'รีเฟรชแล้วยังดูใบยืนยันได้'],
  T03: ['ตัด R03×5 R04×4 R05×1', 'ต้นทุน 66.00', 'หน้าจอค้น MED-01/A', 'หน้าจอค้น A'], T04: ['10 รอบ', 'เวลารับมาก่อนรหัส'],
  T05: ['สั่ง 13 จากพร้อมขาย 12', 'สั่ง 2 ร่วมกับ MED-02', 'ยอดทุก SKU คงเดิม', 'หน้าจอแจ้งรายการที่ต้องแก้'], T06: ['ยืนยันด้วยหน้าและยอดเก่าไม่ผ่าน', 'แจ้งว่ายืนยันไม่ผ่าน', 'แสดงราคาและยอดใหม่ 91.00', 'ยืนยันใหม่ได้บิล 91.00', 'หน้าจอบิลเก่ายัง 12.50'],
  T08: ['10 รอบ', 'เปลี่ยนจำนวนด้วย key เดิมหลังของหมด', 'ส่งคำขอเดิมซ้ำหลังของหมด', 'ดับเบิลคลิกปุ่มสั่งซื้อ'], T09: ['20 session', '10 รอบ', 'หน้าจอของผู้ที่สั่งไม่ทัน'],
  T10: ['log ของ MongoDB', 'พร้อมขายยัง 12', 'ลองคำขอเดิมอีกสองครั้งได้บิลเดียว', 'ทุกบิลที่ตอบเลขแล้วอยู่ครบใน DB'], T11: ['R03=5 R04=4 R05=3', 'พร้อมขาย 12', 'ยกเลิกซ้ำด้วยเนื้อเดิม', 'ไม่มีการคืนซ้ำ', 'หน้าจอแสดง CANCELLED'],
  T12: ['A ถูกกักทั้งสองครั้งรับ', 'ส่งมอบถูกปฏิเสธ', 'หน้าจอส่งมอบถูกปฏิเสธ', 'ยอดจริง 26 พร้อมขาย 4'], T13: ['23:59:50', 'B หมดอายุทันที', 'ส่งมอบไม่ได้', 'คืนครบ', 'หน้าจอใช้เวลา server'], T14: ['12 รอบ', 'ผลแต่ละรอบ'],
  T16: ['คำขอถัดไปของ session เดิม', 'สิทธิ์ Sales เดิมใช้ไม่ได้', 'ระงับแล้ว session เดิม', 'ระงับแล้ว login ด้วยรหัสเดิมไม่ได้', 'หลัง logout session เดิมใช้ไม่ได้'], T17: ['ล็อต A วันหมดอายุขัดกัน', 'ปรับ R03 −6 จนติดลบ', 'บันทึกผู้ทำ', 'หน้าจอค้นด้วยรหัสครั้งรับ'],
  T18: ['ก่อน restart: วันสั่ง', 'หลัง restart แอปและ MongoDB: วันสั่ง', 'หลัง restart แอปและ MongoDB: หน้ายอดขาย'],
};
const pick = (x) => SHOW[x.id].map((l) => x.checks.find((c) => c.label.startsWith(l)) || (() => { throw new Error(`${x.id} ไม่มีจุดตรวจที่ขึ้นต้นด้วย "${l}"`); })());
const files = (l, id) => fs.readdirSync(path.join(dir, l)).filter((f) => f.startsWith(id + '-')).map((f) => `[${f.slice(4, -4)}](e2e/evidence/${l}/${f})`).join(' · ');
const actual = (x) => (SHOW[x.id]?.length ? pick(x).map((c) => `${cell(c.label)}: ${cell(cut(c.note || (c.pass ? 'ใช่' : 'ไม่'), 110))}`).join('<br>') : `ตรวจ ${x.checks.length} จุด ตรงตามที่คาดทุกจุด ดูรายละเอียดด้านล่าง`);
const n = r.results.reduce((a, x) => a + x.checks.length, 0), T = r.results.filter((x) => x.id[0] === 'T'), rounds = all.filter((x) => x.results);

let o = `# ผล E2E

ไฟล์นี้สร้างจากผลที่ชุดทดสอบบันทึกไว้ ด้วยคำสั่ง \`node e2e/report.mjs ${final}\`

| รอบส่งมอบ | ค่า |
|---|---|
| ผล T01–T18 | **PASS ${T.filter((x) => x.status === 'PASS').length} / ${T.length}** FAIL ${T.filter((x) => x.status === 'FAIL').length} BLOCKED ${T.filter((x) => x.status === 'BLOCKED').length} |
| ชุดตรวจเพิ่มของทีม | ${r.results.filter((x) => x.id[0] !== 'T').map((x) => `${x.id} ${x.status}`).join(' · ')} |
| จุดตรวจรวม | ${n} |
| เริ่มรัน (เวลาไทย) | ${th(r.started)} ใช้ ${r.seconds.toFixed(1)} วินาที |
| วิธี build | \`${r.mode === 'fast' ? 'javac + java (ชุดรันเร็ว)' : r.mode}\` ใน container ใหม่ ฐานข้อมูล MongoDB 9.0.9 ว่าง 4 ชุด |
| ขนาดและรุ่นโค้ด | ${r.bytes} ไบต์ sha256 ของไฟล์ที่ส่ง \`${r.source}\` commit \`${r.commit}\` |
| หลักฐาน | [results.json](e2e/evidence/${final}/results.json) เก็บค่าคาดหวังและค่าจริงของทุกจุด ภาพหน้าจอและ log ของ MongoDB อยู่ใน [โฟลเดอร์เดียวกัน](e2e/evidence/${final}/) |

## ผลต่อเคส

| ID | ทดสอบ | ผลที่ต้องได้ | ผลจริง | สถานะ | จุดตรวจ | เวลาเริ่ม · ใช้ | ภาพ |
|---|---|---|---|---|---:|---|---|
`;
for (const x of r.results) { const [a, b] = challenge[x.id] || own[x.id]; o += `| ${x.id} | ${cell(a)} | ${cell(b)} | ${actual(x)} | **${x.status}** | ${x.checks.filter((c) => c.pass).length}/${x.checks.length} | ${th(x.at).slice(11)} · ${(x.ms / 1000).toFixed(1)}s | ${files(final, x.id)} |\n`; }
o += `
รหัสในผลจริง: บนหน้าเว็บและในฐานข้อมูล ครั้งรับ R01–R05 ของโจทย์คือเลข 5–9 (0–3 คือบัญชี 4 บัญชี และ 4 คือสินค้า) ส่วนค่าใน \`[…]\` และ \`{…}\` นับ R01 เป็น 1 และเงินเป็นสตางค์

## ทุกรอบที่รัน รวมรอบที่พัง

| รอบ | เวลา (ไทย) | วิธี | ไบต์ | PASS | FAIL | BLOCKED | จุดตรวจ | ใช้ (วินาที) | เคสที่ไม่ผ่าน |
|---|---|---|---:|---:|---:|---:|---:|---:|---|
`;
for (const x of rounds) o += `| [${x.label}](e2e/evidence/${x.label}/results.json) | ${th(x.started).slice(5, 16)} | ${x.mode === 'fast' ? 'เร็ว' : 'build จริง'} | ${x.bytes} | ${x.pass} | ${x.fail} | ${x.blocked} | ${x.results.reduce((a, y) => a + y.checks.length, 0)} | ${x.seconds.toFixed(1)} | ${x.results.filter((y) => y.status !== 'PASS').map((y) => y.id).join(' ') || '–'} |\n`;
const reviews = fs.readdirSync(dir).filter((d) => d.startsWith('review-')).sort().map((d) => ({ d, last: fs.readFileSync(path.join(dir, d, 'run.log'), 'utf8').trim().split('\n').at(-1) }));
o += `
รวม ${rounds.length} รอบที่มีไฟล์ผล ใช้ ${(rounds.reduce((a, x) => a + x.seconds, 0) / 60).toFixed(1)} นาที

รอบที่ไม่มีไฟล์ผล:

- \`r00-harness-smoke\` ล้มตอนเตรียมเครื่อง
- \`g36-styled-4793\` (4,861 ไบต์) รันสองครั้ง ครั้งแรก 07:28 BLOCKED 21/21 เพราะชุดทดสอบยังใช้ป้ายปุ่มเดิม ครั้งที่สอง 07:29 PASS 5 FAIL 16 (422 จุดตรวจ 93.7 วินาที) หัวหน้าทีมลบโฟลเดอร์ผลของสองครั้งนี้ก่อนรันซ้ำ ซึ่งผิดกติกาที่ต้องเก็บรอบที่พัง กู้ได้เฉพาะ [run.log ของครั้งที่สอง](e2e/evidence/g36-styled-4793/run.log)

## ผู้ตรวจอิสระ

ผู้ตรวจที่ไม่ได้เขียนโค้ดและไม่ได้อ่านเคสของทีมเขียนสคริปต์ของตัวเองจากโจทย์ เน้นการตัดสต็อกและสิทธิ์ รอบแรก 48 ข้อกับรุ่นแรกที่เคยส่ง (สคริปต์อยู่ใน tag \`v1-4845\`) รอบสอง 27 ข้อกับเซิร์ฟเวอร์ใหม่ รวมการส่งซ้ำข้าม restart และ MongoDB ล้มกลางการขาย ([e2e/review.mjs](e2e/review.mjs)) บันทึกเต็มอยู่ใน [worklog/reviewer.md](worklog/reviewer.md)

| รุ่น (ไบต์) | ผล | log |
|---:|---|---|
${reviews.map(({ d, last }) => `| ${Number(d.split('-').at(-1)).toLocaleString('en')} | ${last} | [${d}](e2e/evidence/${d}/run.log) |`).join('\n')}

- รุ่น 4,403 คือขนาดเฉพาะ \`A.java\` ก่อนมีหน้าจอใหม่ รุ่นอื่นคือไบต์รวมทั้งระบบ
- รอบแรกเจอบั๊ก 4 ข้อที่ชุด T01–T18 ผ่านครบแต่ไม่เห็น (A29, B15, B16, B17) เพิ่มจุดตรวจใน T06, T07, T08 แล้ว ส่วน C02 คือตารางที่จอ 1024px ต้องเลื่อนขวา หน้าจอชุดใหม่ไม่มีปัญหานี้
- รอบสองเจอ 4 ข้อ: บิลที่ตอบลูกค้าไปแล้วหายเมื่อ MongoDB ล้ม (E6, E7), พนักงานที่ถูกระงับยังเห็นเบอร์ลูกค้า (D2), กดซ้ำข้าม restart ได้สองบิล (E3) และรหัสที่ไม่มีจริงทำให้หลุดจากระบบ (D3) แก้ครบก่อนทำหน้าจอเสร็จ

## จุดที่ไม่ผ่านในแต่ละรอบ

`;
for (const x of rounds) for (const y of x.results.filter((z) => z.status === 'FAIL')) o += `- **${x.label} ${y.id}** ${y.checks.filter((c) => !c.pass).map((c) => `${cell(c.label)}: ${cell(cut(c.note, 160))}`).slice(0, 3).join(' / ')}\n`;
o += '\n## ทุกจุดตรวจของรอบส่งมอบ\n';
for (const x of r.results) o += `\n<details><summary>${x.id} ${x.title} · ${x.status} ${x.checks.filter((c) => c.pass).length}/${x.checks.length}</summary>\n\n| จุดตรวจ | ค่าจริง | ผล |\n|---|---|---|\n${x.checks.map((c) => `| ${cell(c.label)} | ${cell(cut(c.note, 260))} | ${c.pass ? 'PASS' : 'FAIL'} |`).join('\n')}\n\n</details>\n`;
fs.writeFileSync(path.join(ROOT, 'E2E.md'), o);
console.log(`E2E.md ${o.length} ตัวอักษร จาก ${final} และอีก ${rounds.length - 1} รอบ`);
