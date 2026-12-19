// All writes use a disposable, verified random test schema and private temporary files.
require('reflect-metadata');require('ts-node').register({project:require('path').resolve(__dirname,'../tsconfig.json'),transpileOnly:true});
const assert=require('node:assert/strict'),mysql=require('mysql2/promise'),{DataSource}=require('typeorm'),options=require('./mysql-options.cjs');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {CustomerService}=require('../src/features/customer/customer.service'),{profileSchema}=require('../src/features/customer/customer.validation');
const {OrdersService}=require('../src/features/orders/orders.service');
const {CustomerProfiles1800000009000}=require('../src/database/migrations/1800000009000-CustomerProfiles');
const {OrderDrafts1800000001000}=require('../src/database/migrations/1800000001000-OrderDrafts');
const name='wdp_flow1_test_'+require('crypto').randomBytes(8).toString('hex');
(async()=>{let admin,db,created=false,dir;try{
 admin=await mysql.createConnection(options);assert.match(name,/^wdp_flow1_test_[0-9a-f]{16}$/);await admin.query('CREATE DATABASE `'+name+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');created=true;
 db=new DataSource({type:'mysql',host:options.host,port:options.port,username:options.user,password:options.password,ssl:options.ssl,database:name,timezone:'Z',supportBigNumbers:true,bigNumberStrings:true});await db.initialize();await require('./load-schema.cjs')(db);
 const q=db.createQueryRunner();await q.connect();try{await new OrderDrafts1800000001000().up(q);await new CustomerProfiles1800000009000().up(q);}finally{await q.release();}
 await db.query("INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES(1,'c@test.local','!','Customer','CUSTOMER','ACTIVE'),(2,'c2@test.local','!','Other','CUSTOMER','ACTIVE'),(3,'m@test.local','!','Manager','MANAGER','ACTIVE'),(4,'co@test.local','!','Coordinator','COORDINATOR','ACTIVE'),(5,'sp@test.local','!','Specialist','SPECIALIST','ACTIVE')");
 await db.query("INSERT INTO authorities(id,name,authority_type,country) VALUES(1,'Test','QUARANTINE','VN')");
 await db.query("INSERT INTO document_types(id,name,has_expiry) VALUES(1,'Hộ chiếu ngựa',0),(2,'Giấy chứng nhận tiêm phòng cúm ngựa',1),(3,'Kết quả xét nghiệm EIA (Coggins)',1)");
 await db.query("INSERT INTO document_types(id,name,has_expiry) VALUES(99,'Retired document',0)");
 const migrationRunner=db.createQueryRunner();await migrationRunner.connect();try{await new (require('../src/database/migrations/1800000011000-RemoveQuarantineRules').RemoveQuarantineRules1800000011000)().up(migrationRunner);}finally{await migrationRunner.release();}
 assert.equal((await db.query('SELECT id FROM document_types')).length,3);
 assert.equal((await db.query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME LIKE 'quarantine_rule%'")).length,0);
 const customer={id:'1',role:'CUSTOMER'},other={id:'2',role:'CUSTOMER'},manager={id:'3',role:'MANAGER'},s=new CustomerService(db),orders=new OrdersService(db);
 const profile=profileSchema.parse({name:'Silver Moon',passportNo:'FEI-TEST',microchip:'985001',documentNote:'Original on board'});
 const p=await s.save(customer,profile);assert.equal((await s.list(customer)).length,1);assert.equal((await s.list(other)).length,0);
 await assert.rejects(()=>s.save(other,{...profile,revision:1},p.id),e=>e.getStatus()===404);
 await assert.rejects(()=>s.save(other,profile),e=>e.getStatus()===409);
 const edits=await Promise.allSettled([s.save(customer,{...profile,name:'Moon 1',revision:1},p.id),s.save(customer,{...profile,name:'Moon 2',revision:1},p.id)]);assert.equal(edits.filter(x=>x.status==='fulfilled').length,1);
 dir=await fs.mkdtemp(path.join(os.tmpdir(),'wdp-customer-test-'));process.env.DOCUMENT_STORAGE_DIR=dir;process.env.DOCUMENT_STORAGE_PROVIDER='local';
 const file={originalname:'passport.pdf',buffer:Buffer.from('%PDF-1.4\nTEST'),size:13};
 await assert.rejects(()=>s.upload(other,p.id,'DOCUMENT','1',file),e=>e.getStatus()===404);
 const uploaded=await s.upload(customer,p.id,'DOCUMENT','1',file);assert.equal((await s.download(customer,uploaded.id)).buffer.toString(),file.buffer.toString());
 await assert.rejects(()=>s.download(other,uploaded.id),e=>e.getStatus()===404);
 await assert.rejects(()=>s.upload(customer,p.id,'PHOTO','left',file),e=>e.getStatus()===400);
 const contact={name:'Sender',phone:'0900000000',address:'Farm',city:'Hanoi',country:'VN'};
 const booking={sender:contact,recipient:{...contact,name:'Receiver'},pickupTime:'08:00 – 10:00',vehicleClass:'LIGHT',distanceKm:50,durationDays:1,insurance:'NONE',feed:'STANDARD',extraStall:false,water:'EVERY_2_HOURS',waterRounds:0,border:'',documentLanguage:'',customsCode:'',importPermit:'',paymentMethod:'BANK',termsAccepted:true};
 const payload={originAddress:'Farm A',destinationAddress:'Farm B',originCountry:'VN',destinationCountry:'VN',desiredDepartureDate:new Date(Date.now()+86400000*30).toISOString().slice(0,10),horses:[{profileId:p.id,name:'Moon',passportNo:'FEI-TEST'}],booking};
 const a=await orders.save(customer,payload);await assert.rejects(()=>orders.submit(customer,a.id),e=>e.getStatus()===400&&/chưa có ảnh/.test(JSON.stringify(e.getResponse())));
 const photo=await db.query("INSERT INTO customer_profile_files(profile_id,kind,slot,original_name,file_type,size_bytes,storage_path) VALUES (?,'PHOTO','other','a.png','PNG',1,'test/a.png')",[p.id]);
 await orders.submit(customer,a.id);assert.equal((await orders.detail(customer,a.id)).status,'PENDING');
 const b=await orders.save(customer,payload);
 await assert.rejects(()=>orders.submit(customer,b.id),e=>e.getStatus()===409);
 assert.equal((await s.list(customer))[0].activeOrderId,String(a.id));
 await db.query("UPDATE orders SET status='IN_TRANSIT' WHERE id=?",[a.id]);assert.equal((await s.list(customer)).length,0);
 await db.query("UPDATE orders SET status='DELIVERED' WHERE id=?",[a.id]);assert.equal((await s.list(customer))[0].activeOrderId,null);
 // Đơn trước giao tại Farm B, đơn này đón ở Farm A: khách phải xác nhận ngựa đang ở điểm đón.
 assert.equal((await s.list(customer))[0].lastDelivery.address,'Farm B');
 await assert.rejects(()=>orders.submit(customer,b.id),e=>e.getStatus()===409&&e.getResponse().code==='HORSE_LOCATION_UNCONFIRMED');
 assert.equal((await orders.detail(customer,b.id)).horse_location_check,null);
 await orders.submit(customer,b.id,true);
 const check=(await orders.detail(customer,b.id)).horse_location_check;assert.equal(check.origin.address,'Farm A');assert.equal(check.horses[0].address,'Farm B');
 // Gửi lại cùng điểm đón thì không hỏi nữa; đổi điểm đón thì hỏi lại; đón đúng nơi đã giao thì không cần xác nhận.
 const {checkHorseLocation}=require('../src/features/orders/horse-location');
 const ask=(address,saved=check)=>checkHorseLocation(db,{ownerId:'1',origin:{address,country:'VN'},horses:[{name:'Moon',passportNo:'FEI-TEST'}],saved,confirmed:false});
 assert.equal((await ask('Farm A')).confirmedAt,check.confirmedAt);
 await assert.rejects(()=>ask('Farm C'),e=>e.getStatus()===409);
 assert.equal(await ask('farm b.'),null);
 await db.query("UPDATE orders SET status='CANCELLED' WHERE id=?",[b.id]);
 await db.query("UPDATE orders SET status='PENDING' WHERE id=?",[a.id]);const [n]=await db.query("SELECT COUNT(*) n FROM horses WHERE passport_no='FEI-TEST'");assert.equal(Number(n.n),2);
 const foreign=await orders.save(other,payload);await assert.rejects(()=>orders.submit(other,foreign.id),e=>e.getStatus()===400);
 await db.query('DELETE FROM customer_profile_files WHERE id=?',[photo.insertId]);
 const noTerms=await orders.save(customer,{...payload,booking:{...booking,termsAccepted:false}});await assert.rejects(()=>orders.submit(customer,noTerms.id),e=>e.getStatus()===400);
 await orders.review(manager,a.id,{decision:'APPROVED',coordinatorId:'4',specialistId:'5'});
 assert.equal((await db.query('SELECT d.id FROM documents d JOIN horses h ON h.id=d.horse_id WHERE h.order_id=?',[a.id])).length,3);
 const docs=await db.query('SELECT d.status,v.attachment_id FROM documents d JOIN horses h ON h.id=d.horse_id JOIN document_versions v ON v.document_id=d.id WHERE h.order_id=?',[a.id]);assert.equal(docs.length,1);assert.equal(docs[0].status,'SUBMITTED');
 const documentService=new (require('../src/features/documents/documents.service').DocumentsService)(db);
 const bundleDocs=await db.query('SELECT d.id,d.horse_id,d.status FROM documents d JOIN horses h ON h.id=d.horse_id WHERE h.order_id=? ORDER BY d.id',[a.id]);
 const approved=bundleDocs.find(d=>d.status==='SUBMITTED');
 await db.query("UPDATE documents SET status='VALID' WHERE id=?",[approved.id]);
 const versionsBefore=await db.query('SELECT * FROM document_versions WHERE document_id=?',[approved.id]);
 const bundle=bundleDocs.filter(d=>d.status==='NOT_SUBMITTED').map(d=>({...file,fieldname:'document_'+d.id}));
 await assert.rejects(()=>documentService.upload(customer,a.id,String(approved.id),file),e=>e.getStatus()===409);
 await assert.rejects(()=>documentService.uploadHorse(customer,a.id,String(approved.horse_id),[...bundle,{...file,fieldname:'document_'+approved.id}]),e=>e.getStatus()===409);
 await assert.rejects(()=>documentService.uploadHorse(customer,a.id,String(bundleDocs[0].horse_id),bundle.slice(0,1)),e=>e.getStatus()===400);
 await assert.rejects(()=>documentService.uploadHorse(other,a.id,String(bundleDocs[0].horse_id),bundle),e=>e.getStatus()===404);
 await documentService.uploadHorse(customer,a.id,String(bundleDocs[0].horse_id),bundle);
 const latestProfileFiles=await db.query("SELECT f.storage_path FROM customer_profile_files f WHERE f.profile_id=? AND f.kind='DOCUMENT' AND f.id=(SELECT MAX(f2.id) FROM customer_profile_files f2 WHERE f2.profile_id=f.profile_id AND f2.slot=f.slot AND f2.kind='DOCUMENT')",[p.id]);
 assert.equal(latestProfileFiles.length,3);
 assert.equal((await db.query("SELECT d.id FROM documents d JOIN horses h ON h.id=d.horse_id WHERE h.order_id=? AND d.status='SUBMITTED'",[a.id])).length,2);
 await assert.rejects(()=>documentService.uploadHorse(customer,a.id,String(bundleDocs[0].horse_id),bundle),e=>e.getStatus()===409);
 assert.deepEqual(await db.query('SELECT * FROM document_versions WHERE document_id=?',[approved.id]),versionsBefore);
 assert.equal((await db.query('SELECT status FROM documents WHERE id=?',[approved.id]))[0].status,'VALID');
 const [stored]=await db.query('SELECT booking_details FROM orders WHERE id=?',[a.id]);const details=typeof stored.booking_details==='string'?JSON.parse(stored.booking_details):stored.booking_details;assert.equal(details.recipient.name,'Receiver');
 {// Ảnh ngựa trong đơn: ảnh mới nhất mỗi góc, chỉ người liên quan tới đơn xem được, ngựa đã gỡ thì không hiện.
  const photos=new (require('../src/features/orders/horse-photos').HorsePhotosService)(db),png={originalname:'left.png',mimetype:'image/png',size:8,buffer:Buffer.from([137,80,78,71,13,10,26,10])};
  assert.deepEqual(await photos.list(customer,a.id),[]);
  await s.upload(customer,p.id,'PHOTO','left',png);const left=await s.upload(customer,p.id,'PHOTO','left',png),front=await s.upload(customer,p.id,'PHOTO','front',png);
  const seen=await photos.list(customer,a.id);assert.deepEqual(seen.map(h=>h.photos.map(f=>[f.id,f.slot])),[[[left.id,'left'],[front.id,'front']]]);
  await db.query("INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES(8,'d1@test.local','!','Driver','DRIVER_ESCORT','ACTIVE'),(9,'d2@test.local','!','Other driver','DRIVER_ESCORT','ACTIVE'),(10,'co2@test.local','!','Other coordinator','COORDINATOR','ACTIVE')");
  const [trip]=await db.query('SELECT id FROM trips WHERE order_id=?',[a.id]);await db.query("INSERT INTO trip_assignments(trip_id,user_id,role,assigned_by,assigned_at) VALUES(?,8,'DRIVER',4,UTC_TIMESTAMP())",[trip.id]);
  for(const reader of [manager,{id:'4',role:'COORDINATOR'},{id:'8',role:'DRIVER_ESCORT'}])assert.equal((await photos.list(reader,a.id)).length,1);
  for(const stranger of [other,{id:'10',role:'COORDINATOR'},{id:'9',role:'DRIVER_ESCORT'},{id:'3',role:'SPECIALIST'}]){await assert.rejects(()=>photos.list(stranger,a.id),e=>e.getStatus()===404);await assert.rejects(()=>photos.file(stranger,a.id,left.id),e=>e.getStatus()===404);}
  const image=await photos.file({id:'8',role:'DRIVER_ESCORT'},a.id,left.id);assert.equal(image.type,'image/png');assert.deepEqual(image.buffer,png.buffer);
  await assert.rejects(()=>photos.file(customer,a.id,uploaded.id),e=>e.getStatus()===404);
  await db.query("UPDATE horses SET order_status='REMOVED' WHERE order_id=?",[a.id]);assert.deepEqual(await photos.list(customer,a.id),[]);await db.query("UPDATE horses SET order_status='NORMAL' WHERE order_id=?",[a.id]);
 }
 console.log('PASS Customer migration, profile ownership, optimistic edits, file ownership/type, reusable horse identity, foreign identity rejection, consent validation, persisted contacts and staged documents entering review.');
 }finally{if(db?.isInitialized)await db.destroy();if(admin){if(created&&/^wdp_flow1_test_[0-9a-f]{16}$/.test(name))await admin.query('DROP DATABASE `'+name+'`');await admin.end();}if(dir&&path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('wdp-customer-test-'))await fs.rm(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e.message);process.exitCode=1;});
