import json,datetime as D
now=D.datetime(2026,12,26,14,20); day=lambda n:(now+D.timedelta(days=n)).strftime('%Y-%m-%d'); T=lambda n,h,m=0:(now+D.timedelta(days=n)).strftime('%Y-%m-%d ')+f'{h:02}:{m:02}'
b=lambda s:f'{s/100:.2f}'
P=[('MED-01','พาราเซตามอล 500 มก.','กล่อง',1250,5,1),('MED-02','วิตามินซี 1000 มก.','ขวด',18000,10,1),('MED-03','ผงเกลือแร่ รสส้ม','ซอง',600,20,1),('MED-04','เจลล้างมือ 50 มล.','หลอด',3900,10,1),('MED-05','พลาสเตอร์ปิดแผล 20 ชิ้น','กล่อง',3500,8,1),('MED-06','น้ำเกลือล้างแผล 1000 มล.','ขวด',4500,6,1),('MED-07','ยาดมสมุนไพร','หลอด',2200,12,1),('MED-08','หน้ากากอนามัย 50 ชิ้น','กล่อง',8900,10,1),('MED-09','ครีมกันแดด SPF50 50 มล.','หลอด',25900,4,1),('MED-10','ยาหม่องน้ำ 24 มล.','ขวด',6500,6,1),('MED-11','ปรอทวัดไข้ดิจิทัล','เครื่อง',14900,3,1),('MED-12','สำลีก้าน 200 ก้าน','ถุง',1800,10,1),('MED-13','แอลกอฮอล์ 70% 450 มล.','ขวด',5500,10,1),('MED-14','ผ้าก๊อซปลอดเชื้อ 3×3 นิ้ว','ซอง',800,30,1),('MED-15','เจลประคบร้อนเย็น','ชิ้น',12000,2,0),('MED-16','ครีมบำรุงสำหรับผิวแพ้ง่าย สูตรไม่มีน้ำหอม 200 มล.','หลอด',32000,3,1)]
R=[('MED-01','X',-50,0,8,500),('MED-01','Q',-40,90,6,550),('MED-01','A',-30,180,5,600),('MED-01','B',-20,10,4,700),('MED-01','A',-10,180,3,800),('MED-02','C1',-25,300,20,11000),('MED-02','C2',-3,420,12,11200),('MED-03','S1',-28,25,30,350),('MED-03','S2',-5,200,60,360),('MED-05','P9',-22,700,24,1900),('MED-06','N4',-19,400,10,2600),('MED-07','H7',-18,500,14,1100),('MED-08','M2',-16,900,40,5200),('MED-09','U1',-15,28,3,16000),('MED-10','B5',-14,600,18,3800),('MED-11','T1',-13,1500,6,8800),('MED-12','K3',-12,800,25,900),('MED-13','L8',-11,365,9,3100),('MED-14','G6',-9,700,80,420),('MED-15','I2',-8,900,5,7600),('MED-16','F1',-2,540,7,21000)]
prod={p[0]:p for p in P}; rec=[]; ev=[]
for i,(s,l,d,e,q,c) in enumerate(R,1): rec.append(dict(id=f'R{i}',sku=s,lot=l,at=T(d,9,i),exp=day(e),got=q,left=q,cost=b(c),c=c,by='stock1' if i%3 else 'stock2')); ev.append(dict(at=T(d,9,i),type='รับเข้า',who='stock1' if i%3 else 'stock2',r=f'R{i}',lot=f'{s}/{l}',q=q,reason=''))
held={'MED-01/Q':(T(-6,10,5),'stock1','รอผลตรวจคุณภาพ')}
def ok(r): return r['left']>0 and r['exp']>day(0) and f"{r['sku']}/{r['lot']}" not in held
O=[(31,-2,10,12,'สมหญิง ตัวอย่าง','0800000001',[('MED-05',2),('MED-14',10)],'COMPLETED',(-2,16,40,'sales1','')),(32,-1,9,30,'ประยุทธ์ ตัวอย่าง','0800000002',[('MED-02',1)],'COMPLETED',(-1,12,5,'sales2','')),(33,-1,15,48,'มานี ตัวอย่าง','0800000003',[('MED-08',3)],'CANCELLED',(-1,17,20,'sales1','ลูกค้าเปลี่ยนใจ')),(35,0,9,15,'ปิติ ตัวอย่าง','0800000004',[('MED-07',4),('MED-12',2)],'COMPLETED',(0,11,2,'sales1','')),(36,0,10,40,'ชูใจ ตัวอย่าง','0800000005',[('MED-13',3),('MED-03',20)],'COMPLETED',(0,13,25,'sales2','')),(38,0,12,55,'วีระ ตัวอย่าง','0800000006',[('MED-06',2),('MED-10',1),('MED-11',1)],'PLACED',None),(39,0,13,30,'สมหญิง ตัวอย่าง','0800000001',[('MED-02',2)],'PLACED',None),(40,0,14,5,'สมชาย ตัวอย่าง','0800000007',[('MED-01',7)],'PLACED',None)]
orders=[]
for no,d,h,m,n,f,ls,st,end in O:
    cuts=[]
    for s,q in ls:
        for r in rec:
            if r['sku']==s and q and ok(r) and r['at']<T(d,h,m):
                k=min(q,r['left']); r['left']-=k; q-=k; cuts.append((r,k)); ev.append(dict(at=T(d,h,m),type='ขาย',who=f'#{no}',r=r['id'],lot=f"{s}/{r['lot']}",q=-k,reason=''))
        assert q==0,(no,s,q)
    o=dict(no=no,at=T(d,h,m),name=n,phone=f,lines=[dict(sku=s,name=prod[s][1],unit=prod[s][2],qty=q,price=b(prod[s][3]),sum=b(q*prod[s][3])) for s,q in ls],total=b(sum(q*prod[s][3] for s,q in ls)),cost=b(sum(k*r['c'] for r,k in cuts)),cuts=[dict(r=r['id'],lot=f"{r['sku']}/{r['lot']}",qty=k,cost=b(r['c'])) for r,k in cuts],state=st)
    if end: o['end']=dict(at=T(*end[:3]),by=end[3],reason=end[4])
    if st=='CANCELLED':
        for r,k in cuts: r['left']+=k; ev.append(dict(at=o['end']['at'],type='ยกเลิกบิล',who=f'#{no}',r=r['id'],lot=f"{r['sku']}/{r['lot']}",q=k,reason=end[4]))
    orders.append(o)
r=rec[17]; r['left']-=1; ev.append(dict(at=T(-1,16,10),type='ปรับยอด',who='stock2',r=r['id'],lot='MED-13/L8',q=-1,reason='ขวดแตกระหว่างจัดเรียง'))
held['MED-02/C1']=(T(0,14,10),'stock1','ผู้ผลิตเรียกคืนล็อต'); orders[6]['blocked']='ล็อต MED-02/C1 ถูกกัก ส่งมอบไม่ได้ ให้ยกเลิกแล้วสั่งใหม่'
for k,(t,w,x) in held.items(): ev.append(dict(at=t,type='กัก',who=w,r='',lot=k,q=0,reason=x))
soon=day(30)
for r in rec:
    k=f"{r['sku']}/{r['lot']}"; r['state']='held' if k in held else 'expired' if r['exp']<=day(0) else 'soon' if r['exp']<=soon and r['left'] else 'empty' if not r['left'] else 'ok'
    if k in held: r['why']=held[k][2]
prods=[]
for s,n,u,p,m,on in P:
    real=sum(r['left'] for r in rec if r['sku']==s); sell=sum(r['left'] for r in rec if r['sku']==s and ok(r)) if on else 0
    prods.append(dict(sku=s,name=n,unit=u,price=b(p),min=m,on=bool(on),real=real,sell=sell,low=bool(on) and sell<=m))
ev.sort(key=lambda e:e['at']); bal={}
for e in ev:
    if e['r']: bal[e['r']]=bal.get(e['r'],0)+e['q']; e['bal']=bal[e['r']]
assert all(bal[r['id']]==r['left'] for r in rec)
sales=[]
for d in range(-6,1):
    x=[o for o in orders if o['state']=='COMPLETED' and o['end']['at'][:10]==day(d)]; sales.append(dict(day=day(d),bills=len(x),total=b(sum(round(float(o['total'])*100) for o in x))))
audit=[(T(0,14,10),'stock1','กักล็อต','MED-02/C1','ผู้ผลิตเรียกคืนล็อต'),(T(0,13,25),'sales2','ส่งมอบบิล','#36',''),(T(0,11,2),'sales1','ส่งมอบบิล','#35',''),(T(0,8,50),'admin','ระงับบัญชี','sales3','ลาออก'),(T(-1,17,20),'sales1','ยกเลิกบิล','#33','ลูกค้าเปลี่ยนใจ'),(T(-1,16,10),'stock2','ปรับยอด','R18 MED-13/L8 −1','ขวดแตกระหว่างจัดเรียง'),(T(-1,12,5),'sales2','ส่งมอบบิล','#32',''),(T(-3,9,40),'admin','เปลี่ยนบทบาท','stock2','Sales เป็น Stock'),(T(-4,11,0),'stock1','เปลี่ยนราคา','MED-08','95.00 เป็น 89.00'),(T(-6,10,5),'stock1','กักล็อต','MED-01/Q','รอผลตรวจคุณภาพ')]
for r in rec: del r['c']
data=dict(now=T(0,14,20),products=prods,receipts=rec,orders=orders[::-1],moves=ev[::-1],sales=sales,staff=[dict(user='admin',role='Admin',on=True,last=T(0,14,18)),dict(user='sales1',role='Sales',on=True,last=T(0,14,2)),dict(user='sales2',role='Sales',on=True,last=T(0,13,25)),dict(user='sales3',role='Sales',on=False,last=T(-9,17,0)),dict(user='stock1',role='Stock',on=True,last=T(0,14,10)),dict(user='stock2',role='Stock',on=True,last=T(-1,16,10))],audit=[dict(at=a,by=w,what=x,ref=y,note=z) for a,w,x,y,z in audit])
open('data.js','w').write('const DATA='+json.dumps(data,ensure_ascii=False,indent=1)+';\n')
print('products',[(p['sku'],p['real'],p['sell'],p['low']) for p in prods]); print('orders',[(o['no'],o['total'],o['cost'],o['state'],[(c['r'],c['qty']) for c in o['cuts']]) for o in orders]); print('sales',sales[-3:]); print('states',{s:[r['id'] for r in rec if r['state']==s] for s in ('ok','soon','held','expired','empty')})
