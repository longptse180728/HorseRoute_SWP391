// Uses a disposable random test schema, never application DB_NAME.
require('reflect-metadata');require('ts-node').register({project:require('path').resolve(__dirname,'../tsconfig.json'),transpileOnly:true});
const assert=require('node:assert/strict'),mysql=require('mysql2/promise'),{DataSource}=require('typeorm'),options=require('./mysql-options.cjs');
const {PricingVersions1800000007000}=require('../src/database/migrations/1800000007000-PricingVersions');
const {ManagerQuotes1800000008000}=require('../src/database/migrations/1800000008000-ManagerQuotes');
const {ManagerService,quoteAmounts}=require('../src/features/manager/manager.service'),{OrdersService}=require('../src/features/orders/orders.service');
const name='wdp_flow1_test_'+require('crypto').randomBytes(8).toString('hex');
(async()=>{let admin,db,created=false;try{
 admin=await mysql.createConnection(options);assert.match(name,/^wdp_flow1_test_[0-9a-f]{16}$/);await admin.query('CREATE DATABASE `'+name+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');created=true;
 db=new DataSource({type:'mysql',host:options.host,port:options.port,username:options.user,password:options.password,ssl:options.ssl,database:name,timezone:'Z',supportBigNumbers:true,bigNumberStrings:true});await db.initialize();await require('./load-schema.cjs')(db);
 await db.query("INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES(1,'m@test.local','!','Manager','MANAGER','ACTIVE'),(2,'c@test.local','!','Customer','CUSTOMER','ACTIVE'),(3,'c2@test.local','!','Other Customer','CUSTOMER','ACTIVE')");
 await db.query("INSERT INTO orders(id,order_code,customer_id,status,origin_country,destination_country,origin_address,destination_address,reviewed_at) VALUES(1,'TEST-1',2,'APPROVED','VN','VN','TP.HCM','Hà Nội',UTC_TIMESTAMP()),(2,'TEST-2',2,'PENDING','VN','VN','A','B',NULL)");
 await db.query("INSERT INTO horses(id,order_id,owner_id,name,passport_no) VALUES(1,1,2,'Thunder','T-1')");
 const q=db.createQueryRunner();await q.connect();try{await new PricingVersions1800000007000().up(q);await new ManagerQuotes1800000008000().up(q);await new ManagerQuotes1800000008000().up(q);}finally{await q.release();}

 const runner=db.createQueryRunner();await runner.connect();try{await new (require('../src/database/migrations/1800000012000-PaymentSimulation').PaymentSimulation1800000012000)().up(runner);}finally{await runner.release();}
 const customer={id:'2',role:'CUSTOMER'},other={id:'3',role:'CUSTOMER'},manager={id:'1',role:'MANAGER'};
 const ms=new ManagerService(db),ps=new (require('../src/features/payments/payments.service').PaymentsService)(db);
 const input={distanceKm:50,vehicleClass:'LIGHT',horseCount:1,durationDays:1,insurance:'NONE',feed:'STANDARD',extraStall:false,international:false,water:'EVERY_2_HOURS',waterRounds:0,tolls:[]};
 await require('./approved-plan.cjs')(db,1);
 const q1=await ms.create(manager,'1',{input,adjustment:0,reason:'',vatPercent:8});await ms.review(manager,q1.id,{revision:1,decision:'APPROVED',note:''});
 const dto={orderId:'1',paymentType:'DEPOSIT',paymentMethod:'CARD'};
 for(const u of [other,manager,{id:'1',role:'SPECIALIST'}])await assert.rejects(()=>ps.createSession(u,dto),e=>e.getStatus()===403);
 const a=await ps.createSession(customer,dto),b=await ps.createSession(customer,dto);
 await assert.rejects(()=>ps.completeSession(other,a.sessionCode,{result:'SUCCESS'}),e=>e.getStatus()===403);
 const socket=require('../src/shared/socket/socket.service').socketService;const events=[];const reads=[];
 socket.notifyPayment=event=>{events.push(event);reads.push(db.query('SELECT status FROM payment_sessions WHERE session_code=?',[event.sessionCode||a.sessionCode]));};
 const results=await Promise.allSettled([ps.completeSession(customer,a.sessionCode,{result:'SUCCESS'}),ps.completeSession(customer,b.sessionCode,{result:'SUCCESS'})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(events.length,1);
 assert.equal(Number((await db.query('SELECT SUM(amount) paid FROM order_receipts WHERE order_id=1'))[0].paid),a.deposit);
 await Promise.all(reads);
 const balance=await ps.createSession(customer,{...dto,paymentType:'BALANCE'});
 await ps.completeSession(customer,balance.sessionCode,{result:'FAILED'});
 await assert.rejects(()=>ps.completeSession(customer,balance.sessionCode,{result:'SUCCESS'}),e=>e.getStatus()===409);
 const retry=await ps.createSession(customer,{...dto,paymentType:'BALANCE'});assert.notEqual(retry.sessionCode,balance.sessionCode);
 await db.query("UPDATE orders SET status='CANCELLED' WHERE id=1");
 await assert.rejects(()=>ps.completeSession(customer,retry.sessionCode,{result:'SUCCESS'}),e=>e.getStatus()===409);
 await assert.rejects(()=>ps.createSession(customer,{...dto,paymentType:'BALANCE'}),e=>e.getStatus()===409);
 await db.query("UPDATE orders SET status='PREPARING' WHERE id=1");
 await db.query("UPDATE payment_sessions SET created_at=TIMESTAMPADD(MINUTE,-16,UTC_TIMESTAMP()) WHERE session_code=?",[retry.sessionCode]);
 await assert.rejects(()=>ps.completeSession(customer,retry.sessionCode,{result:'SUCCESS'}),e=>e.getStatus()===409);
 await db.query('UPDATE payment_sessions SET created_at=UTC_TIMESTAMP() WHERE session_code=?',[retry.sessionCode]);
 assert.ok((await ps.getSession(customer,retry.sessionCode)).expiresAt);
 const paid=await ps.completeSession(customer,retry.sessionCode,{result:'SUCCESS'});assert.equal(paid.balance,0);
 await assert.rejects(()=>ps.getOrderPayments({id:'1',role:'SPECIALIST'},'1'),e=>e.getStatus()===403);
 assert.equal((await ps.getOrderPayments(manager,'1')).isFullyPaid,true);
 // An unpaid quote cannot be paid after its deposit deadline.
 await db.query('DELETE FROM order_receipts WHERE order_id=1');await db.query("UPDATE order_quotes SET expires_at=TIMESTAMPADD(HOUR,-1,UTC_TIMESTAMP()) WHERE id=?",[q1.id]);
 await assert.rejects(()=>ps.createSession(customer,dto),e=>e.getStatus()===409);

 process.env.VNPAY_TMN_CODE='TESTONLY';process.env.VNPAY_HASH_SECRET='test-only-signing-secret';process.env.VNPAY_RETURN_URL='http://localhost:5173/payments/vnpay/return';
 await db.query("UPDATE order_quotes SET expires_at=TIMESTAMPADD(HOUR,24,UTC_TIMESTAMP()) WHERE id=?",[q1.id]);
 const gateway=await ps.createVnpay(customer,dto,'127.0.0.1');assert.ok(gateway.paymentUrl.startsWith('https://sandbox.vnpayment.vn/'));
 await assert.rejects(()=>ps.completeSession(customer,gateway.sessionCode,{result:'SUCCESS'}),e=>e.getStatus()===403);
 const {sign,vnpDate,verifyVnp}=require('../src/features/payments/vnpay');
 const query={vnp_TmnCode:'TESTONLY',vnp_TxnRef:gateway.sessionCode,vnp_Amount:String(a.deposit*100),vnp_ResponseCode:'00',vnp_TransactionStatus:'00',vnp_TransactionNo:'1234567',vnp_PayDate:vnpDate(new Date()),vnp_CardType:'QRCODE'};
 const signed={...query,vnp_SecureHash:sign(query,process.env.VNPAY_HASH_SECRET)};
 assert.ok(verifyVnp(signed));assert.equal((await ps.vnpayIpn({...signed,vnp_Amount:'1'})).RspCode,'97');
 assert.equal((await ps.vnpayIpn({...query,vnp_Amount:'1',vnp_SecureHash:sign({...query,vnp_Amount:'1'},process.env.VNPAY_HASH_SECRET)})).RspCode,'04');
 assert.equal((await ps.vnpayIpn(signed)).RspCode,'00');assert.equal((await ps.vnpayIpn(signed)).RspCode,'02');
 const receipt=await db.query("SELECT source,reference FROM order_receipts WHERE order_id=1");assert.equal(receipt.length,1);assert.equal(receipt[0].source,'VNPAY_SANDBOX');assert.equal(receipt[0].reference,'VNPAY-1234567');
 // --- Tra cứu giao dịch (querydr): VNPAY giả, ký hai chiều đúng như tài liệu ---
 const {createHmac}=require('node:crypto'),secret=process.env.VNPAY_HASH_SECRET,hmac=v=>createHmac('sha512',secret).update(v.join('|')).digest('hex');
 const FIELDS=['vnp_ResponseId','vnp_Command','vnp_ResponseCode','vnp_Message','vnp_TmnCode','vnp_TxnRef','vnp_Amount','vnp_BankCode','vnp_PayDate','vnp_TransactionNo','vnp_TransactionType','vnp_TransactionStatus','vnp_OrderInfo','vnp_PromotionCode','vnp_PromotionAmount'];
 const bank=new Map();let asked=[],tamper=false,offline=false;const realFetch=global.fetch;
 global.fetch=async(url,init)=>{assert.equal(String(url),'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction');if(offline)throw new Error('offline');
  const b=JSON.parse(init.body);asked.push(b);assert.equal(b.vnp_SecureHash,hmac([b.vnp_RequestId,b.vnp_Version,b.vnp_Command,b.vnp_TmnCode,b.vnp_TxnRef,b.vnp_TransactionDate,b.vnp_CreateDate,b.vnp_IpAddr,b.vnp_OrderInfo]),'chữ ký yêu cầu');
  const t=bank.get(b.vnp_TxnRef);const r={vnp_ResponseId:'r1',vnp_Command:'querydr',vnp_ResponseCode:t?'00':'91',vnp_Message:'ok',vnp_TmnCode:'TESTONLY',vnp_TxnRef:b.vnp_TxnRef,vnp_OrderInfo:b.vnp_OrderInfo,vnp_TransactionType:'01',vnp_BankCode:'NCB',vnp_PayDate:vnpDate(new Date()),...t};
  r.vnp_SecureHash=hmac(FIELDS.map(x=>r[x]??''));if(tamper)r.vnp_Amount='1';return{ok:true,json:async()=>r};};
 try{
  const paid=async()=>Number((await db.query('SELECT COALESCE(SUM(amount),0) n FROM order_receipts WHERE order_id=1'))[0].n);
  const fresh=async()=>{await db.query('DELETE FROM order_receipts WHERE order_id=1');await db.query("UPDATE payment_sessions SET status='FAILED' WHERE status='PENDING'");ps.lastQuery.clear();asked=[];};
  const create=()=>ps.createVnpay(customer,dto,'127.0.0.1'),check=(code,p)=>{ps.lastQuery.clear();return ps.checkVnpay(customer,code,p);};
  const ok=(no,more)=>({vnp_Amount:String(a.deposit*100),vnp_TransactionNo:no,vnp_TransactionStatus:'00',...more});
  // Không có IPN: trang trả về vẫn ghi nhận đúng một lần, dù địa chỉ trả về không chứng minh được gì.
  await fresh();const g1=await create();const createDate=new URL(g1.paymentUrl).searchParams.get('vnp_CreateDate');
  assert.equal((await check(g1.sessionCode,{vnp_ResponseCode:'00',vnp_TxnRef:g1.sessionCode})).status,'PENDING','tham số trả về không được tự thành tiền');assert.equal(await paid(),0);
  assert.equal(asked[0].vnp_TransactionDate,createDate,'tra cứu dùng đúng giờ tạo giao dịch');
  await assert.rejects(()=>ps.checkVnpay(other,g1.sessionCode),e=>e.getStatus()===403);
  bank.set(g1.sessionCode,ok('2000001'));
  tamper=true;assert.equal((await check(g1.sessionCode)).status,'PENDING','trả lời bị sửa');tamper=false;
  offline=true;assert.equal((await check(g1.sessionCode)).status,'PENDING','mất mạng');offline=false;
  const both=await Promise.all([check(g1.sessionCode),check(g1.sessionCode)]);assert.ok(both.some(x=>x.status==='SUCCESS'));assert.equal(await paid(),a.deposit);
  const n=asked.length;await check(g1.sessionCode);assert.equal(asked.length,n,'phiên đã xong thì không hỏi lại');
  // Dịch vụ tra cứu hỏng: chỉ địa chỉ trả về có chữ ký đúng, đúng số tiền, đúng giao dịch mới được ghi nhận, và chỉ một lần.
  const back=(ref,more={})=>{const q={...query,vnp_TxnRef:ref,vnp_TransactionNo:'2000010',vnp_PayDate:vnpDate(new Date()),...more};return{...q,vnp_SecureHash:sign(q,secret)};};
  await fresh();const g0=await create();offline=true;
  for(const [bad,why] of [[{...back(g0.sessionCode),vnp_SecureHash:'0'.repeat(128)},'chữ ký giả'],[back(g0.sessionCode,{vnp_Amount:'100'}),'sai số tiền'],[back('VNPKHAC'),'giao dịch khác'],[back(g0.sessionCode,{vnp_PayDate:'20200101000000'}),'giao dịch cũ']])assert.equal((await check(g0.sessionCode,bad)).status,'PENDING',why);
  assert.equal(await paid(),0);assert.equal((await check(g0.sessionCode,back(g0.sessionCode))).status,'SUCCESS');assert.equal(await paid(),a.deposit);
  assert.equal((await ps.vnpayIpn(back(g0.sessionCode))).RspCode,'02');assert.equal(await paid(),a.deposit);offline=false;
  // VNPAY trả lời là chưa trả thì không tin địa chỉ trả về.
  await fresh();const g8=await create();assert.equal((await check(g8.sessionCode,back(g8.sessionCode))).status,'PENDING');assert.equal(await paid(),0);
  // Khách hủy: địa chỉ trả về có chữ ký.
  const cancel=ref=>{const q={vnp_TmnCode:'TESTONLY',vnp_TxnRef:ref,vnp_Amount:String(a.deposit*100),vnp_ResponseCode:'24',vnp_TransactionStatus:'02',vnp_TransactionNo:'0'};return{...q,vnp_SecureHash:sign(q,secret)};};
  await fresh();const g2=await create(),cancelled=await check(g2.sessionCode,cancel(g2.sessionCode));assert.equal(cancelled.status,'CANCELLED');assert.match(cancelled.failureReason,/đã hủy/);
  const g3=await create();assert.equal((await check(g3.sessionCode,{...cancel(g3.sessionCode),vnp_SecureHash:'0'.repeat(128)})).status,'PENDING','chữ ký giả không hủy được');
  assert.equal((await check(g3.sessionCode,cancel(g2.sessionCode))).status,'PENDING','tham số của giao dịch khác');
  // Trả rồi nhưng chưa ghi nhận, bấm thanh toán lại: không mở cổng lần hai.
  bank.set(g3.sessionCode,ok('2000003'));ps.lastQuery.clear();await assert.rejects(()=>create(),e=>e.getStatus()===400&&/đã hoàn tất đặt cọc/.test(e.message));assert.equal(await paid(),a.deposit);
  // Mở hai tab và trả cả hai: khoản thứ hai không vào đơn nhưng báo quản lý và khách.
  await fresh();const g4=await create(),g5=await create();bank.set(g4.sessionCode,ok('2000004'));bank.set(g5.sessionCode,ok('2000005'));
  assert.equal((await check(g4.sessionCode)).status,'SUCCESS');const extra=await check(g5.sessionCode);assert.equal(extra.needsReview,true);assert.equal(await paid(),a.deposit);
  const review=await db.query("SELECT recipient_id,content FROM notifications WHERE event_type='PAYMENT_REVIEW' ORDER BY id");assert.deepEqual(review.map(x=>String(x.recipient_id)),['1','2']);assert.match(review[0].content,/2000005/);
  // Khách đóng trình duyệt: lệnh chạy định kỳ ghi nhận; giao dịch bỏ dở quá hạn được đóng.
  await fresh();const g6=await create(),g7=await create();bank.set(g6.sessionCode,ok('2000006',{vnp_PayDate:vnpDate(new Date(Date.now()-4*60000))}));
  await db.query("UPDATE payment_sessions SET created_at=UTC_TIMESTAMP(3)-INTERVAL 5 MINUTE WHERE session_code=?",[g6.sessionCode]);await db.query("UPDATE payment_sessions SET created_at=UTC_TIMESTAMP(3)-INTERVAL 40 MINUTE WHERE session_code=?",[g7.sessionCode]);
  ps.lastQuery.clear();await ps.reconcilePending();const state=async c=>(await db.query('SELECT status FROM payment_sessions WHERE session_code=?',[c]))[0].status;
  assert.equal(await state(g6.sessionCode),'SUCCESS');assert.equal(await state(g7.sessionCode),'FAILED');assert.equal(await paid(),a.deposit);
  assert.equal(Number((await db.query("SELECT COUNT(*) n FROM (SELECT reference FROM order_receipts GROUP BY reference HAVING COUNT(*)>1) d"))[0].n),0);
 }finally{global.fetch=realFetch;}
 console.log('PASS VNPAY URL signing, ownership, manual confirmation blocked, tampered signature, amount mismatch, IPN settlement, duplicate IPN, transaction lookup, cancel, double payment review and reconcile job.');
 }finally{if(db?.isInitialized)await db.destroy();if(admin){if(created&&/^wdp_flow1_test_[0-9a-f]{16}$/.test(name))await admin.query('DROP DATABASE `'+name+'`');await admin.end();}}})().catch(e=>{console.error(e);process.exitCode=1;});
