// node tasks/squeeze/apply.mjs <ชื่อ>  : ใช้รายการแก้ใน tasks/squeeze/<ชื่อ>.json กับ i.html ทีละข้อ เขียนผลไว้ที่ tasks/squeeze/<ชื่อ>.html ไม่แตะ i.html
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const dir = import.meta.dirname, name = process.argv[2], size = (s) => Buffer.byteLength(s);
let s = fs.readFileSync(path.join(dir, '../../i.html'), 'utf8'); const from = size(s), list = JSON.parse(fs.readFileSync(`${dir}/${name}.json`, 'utf8')); let bad = 0;
list.forEach(({ old, new: to, why = '' }, i) => { const n = s.split(old).length - 1; if (n !== 1) { bad++; console.log(`ข้อ ${i + 1} พบ ${n} ครั้ง ต้องพบ 1 ครั้ง: ${old.slice(0, 80)}`); return; } const b = size(s); s = s.replace(old, () => to); console.log(`ข้อ ${i + 1} ${size(s) - b} ไบต์ ${why.slice(0, 90)}`); });
fs.writeFileSync(`${dir}/${name}.html`, s); const js = `${dir}/.${name}.js`; fs.writeFileSync(js, s.match(/<script>([\s\S]*?)(<\/script>|$)/)[1]);
try { execFileSync(process.execPath, ['--check', js], { stdio: 'pipe' }); console.log('ไวยากรณ์ JavaScript ผ่าน'); } catch (e) { bad++; console.log('ไวยากรณ์ผิด', String(e.stderr).slice(0, 600)); } finally { fs.rmSync(js); }
const css = s.match(/<style>([\s\S]*?)<\/style>/)[1]; let d = 0, q = ''; for (const c of css) { if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '{') d++; else if (c === '}') d--; if (d < 0) break; } if (d) { bad++; console.log('ปีกกา CSS ไม่ครบคู่'); }
console.log(`${from} → ${size(s)} ไบต์ (${size(s) - from}) · ข้อที่ใช้ไม่ได้ ${bad}`); process.exit(bad ? 1 : 0);
