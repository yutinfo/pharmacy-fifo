# 19b agy — สรุปการบีบ `<style>` ใน `tasks/squeeze2/agy.js`

- ขนาดหลัง `fin2.mjs` (1,500 รอบ): **24,585 → 24,373 ไบต์ (−212 ไบต์)** (CSS ดิบ 7,015 → 6,910 ไบต์, แก้เฉพาะสตริง `<style>` บรรทัดแรก โค้ด JS เหมือน `b.js` ทุกไบต์)
- ผลตัวเทียบ `same.mjs`: **208 สถานการณ์ เทียบ 2,062,518 ตัวอักษร ต่าง 0**
- ตรวจ computed style แบบ static บน DOM จริงทุกหน้า ทุกบทบาท ที่ 360, 390, 1024, 1440px (399,258 element-states) ไม่พบความต่างที่มีผลต่อการวาด

## รายการที่แก้

1. **ย่อ selector และลบส่วนซ้ำซ้อนโดยคง specificity และผลลัพธ์เดิม**
   - `form>:not(label),...,main>p,...,li>.v{grid-column:1/-1}` → `.p,...,p,...,.v{grid-column:1/-1}` (grid หลายคอลัมน์ในระบบมีเฉพาะ `#c,[name=t],dl,.h,li,.y>a,main:has(>aside)`)
   - `[hidden]{display:none!important}` + `:has(~.l) .a{display:none}` → `[hidden],:has(~.l) .a{display:none!important}`
   - ลบตัวแปร `--c` (`--c:#0f6b5f`, `var(--c,#111)`) ใช้ `article em{color:#111}`, `article:has(.s) em{color:#0f6b5f}`, `.v>:nth-child(3){em{color:#0f6b5f}...}` แทน
   - ย่อ `div.v>.a` → `.v>a`, `dialog dl` → `form>dl`, `nav [aria-current] i` → `[aria-current] i`, `.t ._:has(:checked)` → `._:has(:checked)`, `.t #qq` → `#qq` (`#tu #qq` มี `flex:1` จึงกิน free space หมดทำให้ `margin-left:auto` เป็น 0px), `li>.q,li>b+b` → `.q,b+b`, `footer,td,section tr` → `footer,td,tr` (ตารางใน `.c` เป็น `border-collapse:separate` จึงไม่วาดขอบบน `tr`), `td form{gap:6px}` ย้ายเข้า `section{form{gap:6px}}`
   - ย้าย `button.e,.a.e` เข้า `button,.a{&.e{font-weight:600;border-color:#eeb4b6}}`, ย่อ `.s.s>*` → `.s>*` ใน `font-weight:600` และ `text-align:center` (ย้ายหลัง `dd,.n,.r,[type=number]`)
   - ย้าย `header small{white-space:nowrap}` ไปไว้ที่ `body>header` เพื่อใช้ร่วมกับ `}body>header` และตัด `white-space:nowrap` ใน `@media(width<1000px) body>header:has(i) h2`
   - ยุบ `.c td:not(.m,.r)` สองบล็อกเข้า `.c{td:not(.m,.r){...}.n{...}}`, รวม `tr:before{content:"";flex:0 0 100%}`
   - ย้าย `body>header{...}` (ลึก 4 ชั้น) ไปท้ายสุดของ `@media(width<1000px)` เพื่อละ `}}}}` ท้ายสตริงได้ 4 ตัวแทน 2 ตัว

2. **ย่อ syntax มาตรฐาน CSS**
   - `font-variant-numeric:tabular-nums` → `font-variant:tabular-nums`
   - `color-mix(in srgb,currentColor 28%,#0000)` → `rgb(from currentColor r g b/.28)` (ค่า sRGB/alpha เท่ากันสำหรับสีทึบทั้งหมดในระบบ)
   - `footer{justify-content:end}` → `footer{place-content:end}`, `.t label{align-content:center}` → `place-content:center`
   - `a+small{...;padding-left:10px}` → `padding:0 0 0 10px` (จับคู่ `px;padding:`)
   - `@media(width>=1000px)` → `@media(width>999px)` (สอดคล้องกับ `w=innerWidth>999` ใน JS)
   - `@media(width>999px) nav`: `border:1px solid #0000;border-bottom:0` → `border-width:1px 1px 0;border-color:#0000` และ `border-color:#0f6b5f #dcdfe2;border-top-width:2px` → `border-color:#dcdfe2;border-top:2px solid #0f6b5f`

3. **จัดลำดับ declaration ให้ `fin2.mjs` ยุบก้อนซ้ำยาวขึ้น**
   - เรียง `;padding:0;border:0` (3 จุด), `{background:#fff;border-width:1px;border-radius:4px` (จับคู่ทั้ง Rule A, `.j/...`, และ `@media<1000 nav a`), `;font-size:14px;color:#111}`, `font-size:12.5px;color:#4a5056}`, `{padding:10px `, `{flex-wrap:wrap`, `color:#4a5056}`, `px solid #0f6b5f}`, `{background:#`, `px;padding:`, `px;line-height:`

## ข้อที่เสี่ยงที่สุด 3 ข้อ

1. **`rgb(from currentColor r g b/.28)` แทน `color-mix(in srgb,currentColor 28%,#0000)`** — ต้องใช้ Chrome 129+ สำหรับ relative color กับ `currentColor` (แม้ผลคำนวณ alpha 28% เท่ากันทุกสีทึบในระบบ)
2. **ย้าย `white-space:nowrap` จาก `header small` ขึ้นไปที่ `body>header`** — ทำให้ `h2` ใน `<header>` ของผู้ซื้อ/ผู้เยี่ยมชมไม่ตัดบรรทัดด้วย (ตรวจสอบแล้วข้อความสั้นกว่า 360px จึงไม่เคยตัดบรรทัดอยู่เดิม แต่หากข้อความหัวเว็บยาวขึ้นในอนาคตจะไม่ห่อบรรทัด)
3. **ย่อ `.t #qq` → `#qq` และ `.t label{place-content:center}` + `>:nth-child(3){em{color:#0f6b5f}border-left:3px solid #0f6b5f}`** — อาศัยข้อเท็จจริงว่า `#tu #qq` มี `flex:1` (`margin-left:auto` = 0px), `.t label` มี `width:auto`, และ Chrome 120+ รองรับ declaration หลัง nested rule (`CSSNestedDeclarations`)
