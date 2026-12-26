# สรุปการย่อไบต์ (รอบสาม: agy)

จาก **4,984 ไบต์** (CSS 510) → **4,828 ไบต์** (CSS 389) ลดได้รวม **156 ไบต์**

## จุดที่ใส่ในโค้ดแล้ว (ระดับ A: พฤติกรรมและหน้าตาเดิม)

| เดิม → ใหม่ | ลด (ไบต์) | ทำไมผลเท่าเดิม |
| --- | ---: | --- |
| `h`: แทน `"+W+"` และ `<td>` 12 จุดด้วย `\|` + `.replace("\|",X)` | -25 | `<table>` ใน HTML5 สร้าง `<tbody><tr>` อัตโนมัติเมื่อเจอ `<td>` และช่องว่างรอบ `<td>` ไม่มีผลต่อเลย์เอาต์; `h` ไม่มีข้อมูลผู้ใช้ |
| CSS+HTML: `[a],[value^=J]` + ` a` บนฟอร์มแรก แทน `form,[value^=J]` + `form+form{background:0}` | -22 | แอตทริบิวต์ `a` มีเฉพาะฟอร์มบน จึงไม่ต้องล้างพื้นหลังฟอร์มล่าง สีและสเปซิฟิกซิตีเท่าเดิม |
| CSS+HTML: `<table width=100% rules=none>` แทน `table{width:100%;border-collapse:collapse}` | -20 | `width=100%` เทียบเท่า `width:100%` และ `rules=none` เปิด `border-collapse:collapse` ใน HTML/Blink; เส้นคั่น `tr{border-top:1px solid#dee}` ระหว่างทุกแถวข้อมูลเหมือนเดิม (ซ่อนเฉพาะเส้นบนสุดเหนือหัวตาราง) |
| Java บรรทัด 47 & 53: รวม `K+=W+"<e>เกิน"+X+X+f` ด้วยแฟล็ก `t` | -18 | ตัวแปร `t` ไม่ได้ใช้หลังลูปเหตุการณ์ รีเซ็ต `t=0` ทุก SKU หากค่าตะกร้าไม่ผ่าน `H!=U&u.matches("\\d{0,6}")` ตั้ง `t=1` แล้วตรวจรวมที่ `if(b>j\|t>0)` |
| CSS: ตัด `px` ใน quirks mode unitless length (`font-size:20`, `padding:12 20`, `4 8`, `5 8`, `width:112`) | -16 | หน้าเว็บไม่มี doctype เป็น quirks mode; WHATWG Quirks Mode §3.2 รองรับค่าไร้หน่วยสำหรับ `font-size`, `padding`, `width` |
| CSS: ย้าย `flex-wrap:wrap` ไปไว้ใน `*` ตัดออกจาก `form` และ `@media tr` | -15 | `flex-wrap` มีผลเฉพาะ flex container (`form`, `title` ที่มีข้อความเดียว และ `tr` บนมือถือ) ไม่มีผลต่อ element อื่น |
| `h`: ย้าย `.replace("~",...)` ขึ้นก่อน แล้วย้าย `</button>` เข้าไปใน `replaceAll` ตัด `</button>` สองจุด | -9 | เมื่อ `~` กลายเป็น `<input...` ก่อน `[^;<]+` จะหยุดที่ `<` ของ `<input` และ `<table` เหมือนเดิม ปุ่มทุกตัวปิด `</button>` ชัดเจน |
| CSS: `title` ใช้ `flex:auto` แทน `margin-right:auto` | -8 | `flex:auto` (`1 1 auto`) ใช้ `flex-basis:auto` เหมือนเดิม จึงตัดบรรทัดที่ 360/390px เหมือนเดิมทุกพิกเซล แล้วขยายกินพื้นที่ว่างดัน input ไปชิดขวา |
| CSS: `[name]` แทน `input,button` | -6 | ใน `<body>` มีเฉพาะ `<input>` และ `<button>` ที่มีแอตทริบิวต์ `name` (`<meta name=viewport>` ซ่อนใน `<head>`) และไม่มี property ซ้อนกับกฎอื่น |
| CSS: ตัด `#` ใน quirks mode hashless hex color (`color:c22`, `color:083`, `color:fff`) | -3 | WHATWG Quirks Mode §3.1 รองรับสี 3 หลักไร้ `#` ใน longhand `color` (คง `#` ไว้ใน shorthand `background`/`border`) |
| CSS: รวม `form,title{display:flex}` แทน `title{display:block}` + `form{display:flex}` | -2 | `<title>` มี text node เดียว `display:flex` แสดงผลและสูงเท่า `display:block` |
| CSS: ตัดช่องว่างก่อน `#` (`1px solid#bcc`, `1px solid#dee`) | -2 | ตาม CSS Syntax Level 3 `#` ไม่ใช่ตัวอักษรใน ident จึงแยก token `solid` กับ `#bcc`/`#dee` อัตโนมัติ |
| CSS: ตัด `}}` ปิดท้ายก่อน `</style>` | -2 | CSS parser ปิดบล็อกที่เปิดค้างไว้อัตโนมัติเมื่อถึง EOF ก่อน `</style>` |
| Java: `W="<tr>"+X` แทน `W="<tr><td>"` | -2 | `"<tr> <td> "` ช่องว่างระหว่าง `<tr>` กับ `<td>` ถูกข้ามใน HTML5 |
| Java: ย้าย `U=""` ขึ้นบรรทัด 8 เพื่อใช้ `U` แทน `""` สองจุดใน `cachedSessionAttributeOrCompute` | -2 | ค่าเท่าเดิมและ `U` เป็น effectively final |
| Java: `nCStockSale>Admin` → `nCktocle>Admin` และ `~P[...][6].length()&8` แทน `&4` | -2 | `r` ของ Admin ยังมีตัวอักษรสิทธิ์ครบและ `r.charAt(3)=='o'` (111) เท่าเดิม; ความยาว `o>กัก`=5 (`~5&8=8`), `o>ปลดกัก`=8 (`~8&8=0`), `nCktocle>Admin`=14 (`~14&8=0`) แยกสถานะกัก/ไม่กักเท่าเดิม |
| Java บรรทัด 67: สลับลำดับ ternary เป็น `o<75?...:o<100?...:o==107?...:o==111&D==n` | -1 | แยกครบทั้ง 8 คำสั่งที่เข้าถึงบรรทัด 67 (`J,c,e,k,l,n,o,t`) โดย `D==n` ไม่โยน exception |
| Java บรรทัด 77: `"\n\n\n\n\n"` → `E.repeat(5)` | -1 | ได้สตริง `\n` 5 ตัวเหมือนเดิม |

## จุดระดับ B (ไม่ใส่ในโค้ด เพราะพฤติกรรมหรือหน้าตาเปลี่ยน)

| แนวคิด / โค้ดใหม่ | ลดราว (ไบต์) | ผลที่เปลี่ยน |
| --- | ---: | --- |
| `<table width=100% rules=rows>` แล้วตัด `tr{border-top:1px solid#dee}` | ~28 | สีเส้นตารางเข้มขึ้นเป็นสีเทาของ UA และบนมือถือ `tr{display:flex}` จะมีเส้นบนและล่างซ้อนกัน |
| `title` ใช้ `flex:1` แทน `flex:auto` | 3 | `flex-basis:0%` ทำให้บนจอแคบ 360–390px หัวข้อ `✚ ร้านยา` อาจถูกบีบขึ้นสองบรรทัดเพื่อดึงปุ่มขึ้นมาบรรทัดแรก |
| `@media(width<9in)` แทน `@media(width<900px)` | 2 | จุดเปลี่ยนเป็นเลย์เอาต์มือถือเลื่อนจาก 900px เป็น 864px |
| `<table ... cellpadding=5>` แทน `td{padding:5 8}` | 1 | ระยะห่างแนวนอนในเซลล์ตารางแคบลงจาก 8px เหลือ 5px |
| `String B(long x){return"%.2f".formatted(x/1e2);}` แทน `BigDecimal.valueOf(x,2)` | 1 | ขึ้นกับ default Locale ของ JVM (อาจได้ `,` แทน `.` ในบางเครื่อง) |
