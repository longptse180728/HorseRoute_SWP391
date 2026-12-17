// Mục 4: báo giá chỉ lập sau khi kế hoạch được duyệt, lấy km và xe từ kế hoạch, khách chỉ thấy giá trọn gói, hết hạn thì nhả xe.
require('reflect-metadata');require('ts-node').register({project:require('path').resolve(__dirname,'../tsconfig.json'),transpileOnly:true});
const assert=require('node:assert/strict'),mysql=require('mysql2/promise'),{DataSource}=require('typeorm'),options=require('./mysql-options.cjs');
const {ManagerService}=require('../src/features/manager/manager.service'),{OrdersService}=require('../src/features/orders/orders.service'),{PricingService}=require('../src/features/pricing/pricing.service');
const plan=require('./approved-plan.cjs'),name='wdp_flow4_test_'+require('crypto').randomBytes(8).toString('hex');
(async()=>{let admin,db,created=false;try{
 admin=await mysql.createConnection(options);assert.match(name,/^wdp_flow4_test_[0-9a-f]{16}$/);await admin.query('CREATE DATABASE `'+name+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');created=true;
 db=new DataSource({type:'mysql',host:options.host,port:options.port,username:options.user,password:options.password,ssl:options.ssl,database:name,timezone:'Z',supportBigNumbers:true,bigNumberStrings:true});await db.initialize();await require('./load-schema.cjs')(db);
 const q=(sql,p)=>db.query(sql,p),one=async(sql,p)=>(await q(sql,p))[0];
 const runner=db.createQueryRunner();await runner.connect();try{await new (require('../src/database/migrations/1800000012000-PaymentSimulation').PaymentSimulation1800000012000)().up(runner);await new (require('../src/database/migrations/1800000099500-RouteQuotes').RouteQuotes1800000099500)().up(runner);}finally{await runner.release();}
 await q("INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES(1,'m@t.local','!','Quản lý','MANAGER','ACTIVE'),(2,'c@t.local','!','Khách','CUSTOMER','ACTIVE'),(3,'d@t.local','!','Điều phối','COORDINATOR','ACTIVE')");
 for(const id of [1,2,3,4,5]){await q("INSERT INTO orders(id,order_code,customer_id,status,origin_country,destination_country,origin_address,destination_address,reviewed_at) VALUES(?,?,2,'APPROVED','VN','VN','A','B',UTC_TIMESTAMP())",[id,'Q-'+id]);await q("INSERT INTO horses(order_id,owner_id,name,passport_no) VALUES(?,2,'Ngựa',?),(?,2,'Ngựa',?)",[id,'A-'+id,id,'B-'+id]);}
 const s=new ManagerService(db),orders=new OrdersService(db),m={id:'1',role:'MANAGER'},customer={id:'2',role:'CUSTOMER'},status=code=>e=>e.getStatus()===code;
 const {config}=await new PricingService(db).current();assert.ok(config.tolls);assert.equal(config.fees.fuelPer100Km,0,'bảng giá mới không còn dòng nhiên liệu');
 const toll=[{kind:'EXPRESSWAY',country:'VN',name:'Cao tốc A',km:300,amount:1200000},{kind:'OTHER',country:'VN',name:'Phà',amount:50000}];
 const input={distanceKm:1,vehicleClass:'LIGHT',horseCount:2,durationDays:1,insurance:'OTHER',feed:'PREMIUM',extraStall:false,international:false,water:'EVERY_2_HOURS',waterRounds:3,tolls:toll};
 const body={input,adjustment:0,reason:'',vatPercent:8},make=(id,x=body)=>s.create(m,String(id),x);

 // 1. Chặn khi chưa có tuyến, chưa duyệt, hoặc thiếu người.
 await assert.rejects(()=>make(1),status(409));assert.match((await s.basis(m,'1')).reason,/chưa lập lộ trình/);
 const t1=await plan(db,1,{distanceKm:640,fleet:['LIGHT','MEDIUM'],plannedBy:3,status:'DRAFT',days:2,scan:[{kind:'EXPRESSWAY',country:'VN',name:'Cao tốc A',km:300}]});
 await assert.rejects(()=>make(1),status(409));await q("UPDATE trips SET plan_status='PENDING_APPROVAL' WHERE id=?",[t1]);await assert.rejects(()=>make(1),status(409));assert.match((await s.basis(m,'1')).reason,/chờ bạn duyệt/);
 await q("UPDATE trips SET plan_status='APPROVED' WHERE id=?",[t1]);
 const escort=await one("SELECT id FROM trip_assignments WHERE trip_id=? AND role='ESCORT' ORDER BY id DESC LIMIT 1",[t1]);
 await q("UPDATE trip_assignments SET role='DRIVER' WHERE id=?",[escort.id]);await assert.rejects(()=>make(1),e=>status(409)(e)&&/phân công đủ/.test(e.message));await q("UPDATE trip_assignments SET role='ESCORT' WHERE id=?",[escort.id]);

 // 1b. Kế hoạch đã duyệt nhưng hồ sơ chưa thẩm định xong thì chưa lập được báo giá.
 for(const [state,text] of [['IN_REVIEW',/chưa duyệt xong hồ sơ/],['NEED_INFO',/chờ khách bổ sung/],['REJECTED',/bị từ chối thẩm định/]]){
  await q('UPDATE specialist_assessments SET status=? WHERE order_id=1',[state]);await assert.rejects(()=>make(1),e=>status(409)(e)&&text.test(e.message));
  const waiting=await s.basis(m,'1');assert.equal(waiting.ready,false);assert.match(waiting.reason,text);}
 assert.equal((await s.queue(m)).find(o=>String(o.id)==='1').assessment_status,'REJECTED');
 await q("UPDATE specialist_assessments SET status='APPROVED' WHERE order_id=1");

 // 2. Km, hạng xe, số ngày lấy từ kế hoạch; số gửi lên bị bỏ qua. Phí gợi ý tính cho cả hai xe.
 const basis=await s.basis(m,'1');assert.equal(basis.ready,true);assert.equal(basis.distanceKm,640);assert.deepEqual(basis.fleet,['LIGHT','MEDIUM']);assert.equal(basis.vehicleClass,'MEDIUM');assert.equal(basis.durationDays,2);assert.equal(basis.tollScanned,true);
 assert.equal(basis.tolls[0].amount,300*(config.tolls.vnExpresswayPerKm.light+config.tolls.vnExpresswayPerKm.medium));
 const {tolls:_t,...noToll}=input;await assert.rejects(()=>make(1,{...body,input:noToll}),status(400));
 const first=await make(1),saved=(await s.quotes(m,'1')).quotes[0];assert.equal(saved.input.distanceKm,640);assert.deepEqual(saved.input.fleet,['LIGHT','MEDIUM']);assert.equal(saved.items.filter(i=>i.code==='TRANSPORT').length,2);assert.equal(saved.items.find(i=>i.code==='TOLL').amount,1250000);
 assert.equal(Number(saved.items.reduce((sum,i)=>sum+i.amount,0)),Number(saved.subtotal));

 // 2b. Hồ sơ bị mở lại sau khi lập dự toán thì không gửi được giá cho khách.
 await q("UPDATE specialist_assessments SET status='IN_REVIEW' WHERE order_id=1");await assert.rejects(()=>s.review(m,first.id,{revision:1,decision:'APPROVED',note:''}),status(409));await q("UPDATE specialist_assessments SET status='APPROVED' WHERE order_id=1");

 // 3. Đổi tuyến sau khi lập dự toán thì không duyệt được giá cũ.
 await q("UPDATE trips SET route_plan=JSON_SET(route_plan,'$.selectedRoute.distanceM',700000) WHERE id=?",[t1]);await assert.rejects(()=>s.review(m,first.id,{revision:1,decision:'APPROVED',note:''}),status(409));
 await q("UPDATE trips SET route_plan=JSON_SET(route_plan,'$.selectedRoute.distanceM',640000) WHERE id=?",[t1]);await s.review(m,first.id,{revision:1,decision:'APPROVED',note:''});

 // 4. Khách chỉ thấy một dòng trọn gói, phí cầu đường và tên dịch vụ; không lộ giá từng hạng mục.
 const shown=await orders.quote(customer,'1'),inside=saved.items.filter(i=>i.code!=='INSURANCE').reduce((sum,i)=>sum+i.amount,0);
 assert.deepEqual(shown.items.map(i=>i.code),['PACKAGE','INSURANCE']);assert.equal(shown.items[0].amount,inside);assert.equal(shown.items.reduce((sum,i)=>sum+i.amount,0),Number(shown.subtotal));
 assert.equal(shown.toll.amount,1250000);assert.deepEqual(shown.toll.lines.map(l=>l.name),['Cao tốc A','Phà']);assert.ok(shown.toll.lines.every(l=>!('amount' in l)));assert.equal(shown.included.length,2);assert.equal('input' in shown,false);

 // 5. Hết hạn: chỉ báo giá chưa trả đồng nào bị đóng, xe và người được nhả, đơn khác không đổi.
 const t2=await plan(db,2,{plannedBy:3}),t3=await plan(db,3,{plannedBy:3}),t4=await plan(db,4,{plannedBy:3}),t5=await plan(db,5,{plannedBy:3});
 for(const id of [2,3,4,5]){const c=await make(id);await s.review(m,c.id,{revision:1,decision:'APPROVED',note:''});}
 const quoteId=async id=>(await one("SELECT id FROM order_quotes WHERE order_id=? AND status='APPROVED'",[id])).id;
 await q("UPDATE order_quotes SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 HOUR WHERE order_id IN (2,3,4)");
 await q("INSERT INTO order_receipts(order_id,quote_id,amount,reference,received_at,recorded_by) VALUES(3,?,1000,'COC',UTC_TIMESTAMP(),1)",[await quoteId(3)]);
 await q("INSERT INTO payment_sessions(session_code,order_id,quote_id,customer_id,payment_type,payment_method,amount) VALUES('S4',4,?,2,'DEPOSIT','CARD',1)",[await quoteId(4)]);
 const [a,b]=await Promise.all([s.expireQuotes(),s.expireQuotes()]);assert.equal(a+b,1,'chạy chồng chỉ nhả một lần');
 const trip=id=>one('SELECT plan_status,(SELECT COUNT(*) FROM trip_vehicles v WHERE v.trip_id=t.id) vehicles,(SELECT COUNT(*) FROM trip_assignments x WHERE x.trip_id=t.id) crew FROM trips t WHERE id=?',[id]);
 assert.deepEqual(Object.values(await trip(t2)).map(String),['DRAFT','0','0']);for(const id of [t1,t3,t4,t5])assert.equal((await trip(id)).plan_status,'APPROVED');
 assert.equal((await one('SELECT status FROM vehicles WHERE id=?',[t2])).status,'AVAILABLE');assert.equal((await one('SELECT status FROM vehicles WHERE id=?',[t5])).status,'RESERVED');
 assert.equal((await one('SELECT status FROM order_quotes WHERE order_id=2')).status,'EXPIRED');assert.equal(await orders.quote(customer,'2'),null);
 assert.deepEqual((await q("SELECT recipient_id r FROM notifications WHERE event_type='QUOTE_EXPIRED' ORDER BY recipient_id")).map(n=>Number(n.r)),[2,3]);
 await q("UPDATE payment_sessions SET created_at=UTC_TIMESTAMP()-INTERVAL 1 HOUR WHERE session_code='S4'");assert.equal(await s.expireQuotes(),1,'phiên thanh toán bỏ dở không giữ chỗ mãi');
 // Duyệt lại kế hoạch thì lập được báo giá mới.
 await assert.rejects(()=>make(2),status(409));
 console.log('PASS báo giá theo kế hoạch đã duyệt, phí cầu đường, giá trọn gói cho khách, nhả xe khi hết hạn.');
 }finally{if(db?.isInitialized)await db.destroy();if(admin){if(created&&/^wdp_flow4_test_[0-9a-f]{16}$/.test(name))await admin.query('DROP DATABASE `'+name+'`');await admin.end();}}})().catch(e=>{console.error(e);process.exitCode=1;});
