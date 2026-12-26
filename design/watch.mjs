import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const here = import.meta.dirname, busy = new Set(), end = Date.now() + (+process.argv[2] || 7200) * 1000;
const sheet = `import sys,glob,os
from PIL import Image
d=sys.argv[1]
for w in sorted({f.rsplit('-',1)[1][:-4] for f in glob.glob(d+'/*-*.png') if not os.path.basename(f).startswith('sheet')}):
    a=[Image.open(f).convert('RGB') for f in sorted(glob.glob(d+'/*-'+w+'.png')) if not os.path.basename(f).startswith('sheet')]
    n=3 if int(w)>800 else 6; W=640 if int(w)>800 else 300; H=int(W*(.72 if int(w)>800 else 2.2)); a=[i.resize((W,max(1,int(i.height*W/i.width)))).crop((0,0,W,H)) for i in a]
    o=Image.new('RGB',(n*(W+12),((len(a)+n-1)//n)*(H+12)),(120,120,120))
    for k,i in enumerate(a): o.paste(i,((k%n)*(W+12),(k//n)*(H+12)))
    o.save(d+'/sheet-'+w+'.png')
`;
setInterval(() => {
  if (Date.now() > end) process.exit(0);
  for (const who of fs.readdirSync(here)) {
    const d = path.join(here, who), req = d + '/shots.req'; if (busy.has(who) || !fs.existsSync(req)) continue;
    const [routes, sizes] = fs.readFileSync(req, 'utf8').split('\n'); fs.rmSync(req); busy.add(who);
    const done = (t) => { fs.writeFileSync(d + '/shots.tmp', t); fs.renameSync(d + '/shots.tmp', d + '/shots.done'); busy.delete(who); console.log(new Date().toISOString(), who, routes, sizes); };
    if (!/^[\w,-]{1,300}$/.test(routes) || !/^(\d{3,4}x\d{3,4},?){1,8}$/.test(sizes)) { done('รูปแบบคำขอไม่ถูก'); continue; }
    execFile('node', [here + '/shots.mjs', d + '/index.html', d + '/shots', routes, sizes], { timeout: 90000 }, (e, out, err) => execFile('python3', ['-I', '-c', sheet, d + '/shots'], () => done(out + (e ? '\n' + err : '') + `\nภาพอยู่ใน design/${who}/shots/ ภาพรวมทุกหน้าอยู่ที่ sheet-<ความกว้าง>.png`)));
  }
}, 300);
