// Creates and drops ONLY a randomly named wdp_flow2_test_* database.
// Never runs migrations or mutations against DB_NAME from .env.
require('reflect-metadata');
require('ts-node').register({project:require('path').resolve(__dirname,'../tsconfig.json'),transpileOnly:true});
const fs=require('fs');const path=require('path');const assert=require('node:assert/strict');
const mysql=require('mysql2/promise');const {DataSource}=require('typeorm');
const {DocumentsService}=require('../src/features/documents/documents.service');
const {documentReviewSchema}=require('../src/features/documents/documents.validation');
const {SystemAudit1800000002000}=require('../src/database/migrations/1800000002000-SystemAudit');
const {OrdersService}=require('../src/features/orders/orders.service');
const {horseDocumentNames}=require('../src/features/documents/required-horse-documents');
const {OrderDrafts1800000001000}=require('../src/database/migrations/1800000001000-OrderDrafts');
const name='wdp_flow2_test_'+require('crypto').randomBytes(8).toString('hex');
const options=require('./mysql-options.cjs');
const storageRoot=path.resolve(__dirname,'../../../test-results');process.env.DOCUMENT_STORAGE_DIR=path.join(storageRoot,name);
process.env.DOCUMENT_STORAGE_PROVIDER='local';
let admin,db,created=false;
const checks = require('./checks.cjs')(), check = checks.check;
async function main(){
 admin=await mysql.createConnection(options);
 assert.match(name,/^wdp_flow2_test_[0-9a-f]{16}$/);
 await admin.query('CREATE DATABASE `'+name+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');created=true;
 db=new DataSource({type:'mysql',host:options.host,port:options.port,username:options.user,password:options.password,ssl:options.ssl,database:name,timezone:'Z',supportBigNumbers:true,bigNumberStrings:true,extra:{multipleStatements:true}});await db.initialize();
 await require('./load-schema.cjs')(db);
 const runner=db.createQueryRunner();await runner.connect();
 try{await new OrderDrafts1800000001000().up(runner);await new SystemAudit1800000002000().up(runner);}finally{await runner.release();}
 await db.query("INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES (1,'one@example.com','!','Khách 1','CUSTOMER','ACTIVE'),(2,'two@example.com','!','Khách 2','CUSTOMER','ACTIVE'),(3,'manager@example.com','!','Quản lý','MANAGER','ACTIVE'),(4,'coordinator@example.com','!','Điều phối','COORDINATOR','ACTIVE'),(5,'specialist@example.com','!','Chuyên viên','SPECIALIST','ACTIVE')");
 await db.query("INSERT INTO authorities(id,name,authority_type,country) VALUES (1,'Test authority','QUARANTINE','SG')");
 // Quy tắc kiểm dịch theo tuyến (quarantine_rules / quarantine_rule_doctypes) đã bị bỏ có chủ ý (migration RemoveQuarantineRules):
 // mọi ngựa luôn cần đúng 3 giấy tờ theo horseDocumentNames. Chưa seed document_types ở đây để thử trường hợp "chưa cấu hình đủ".
 const service=new OrdersService(db);const customer={id:'1',role:'CUSTOMER'},other={id:'2',role:'CUSTOMER'},manager={id:'3',role:'MANAGER'};
 const requestId=require('crypto').randomUUID();let id;
 await check('save empty draft and idempotent retry',async()=>{id=(await service.save(customer,{requestId,horses:[]})).id;assert.equal((await service.save(customer,{requestId,horses:[]})).id,id);const [n]=await db.query('SELECT COUNT(*) n FROM orders');assert.equal(Number(n.n),1);});
 await check('submit incomplete draft returns keyed field errors without changing status',async()=>{await assert.rejects(()=>service.submit(customer,id),e=>Boolean(e.getStatus()===400&&e.getResponse().fields.originAddress&&e.getResponse().fields.horses));assert.equal((await service.detail(customer,id)).status,'DRAFT');});
 await check('customer ownership enforced for read edit submit',async()=>{for(const fn of [()=>service.detail(other,id),()=>service.save(other,{horses:[]},id),()=>service.submit(other,id)])await assert.rejects(fn,e=>e.getStatus()===404);});
 const future=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
 const booking={sender:{name:'Người gửi',phone:'0901234567',address:'Trại ngựa',city:'Hà Nội',ward:'Ba Đình',identityNumber:'012345678901',country:'VN'},recipient:{name:'Người nhận',phone:'0907654321',address:'Singapore',city:'Singapore',ward:'',identityNumber:'S1234567A',country:'SG'},pickupTime:'08:00 – 10:00',vehicleClass:'LIGHT',vehicleCapacity:2,distanceKm:100,durationDays:2,insurance:'NONE',feed:'STANDARD',extraStall:false,water:'EVERY_2_HOURS',waterRounds:2,border:'',documentLanguage:'',customsCode:'',importPermit:'',paymentMethod:'BANK',termsAccepted:true};
 let payload={originAddress:'Trại ngựa',originCountry:'VN',destinationAddress:'Singapore',destinationCountry:'SG',desiredDepartureDate:future,specialRequirements:'Chăm sóc riêng',booking,horses:[{name:'Ngựa Một',passportNo:'TEST-ONE',breed:'Arabian',birthDate:'2020-01-01'}]};
 await service.save(customer,payload,id);
 // Đơn quốc tế phải nộp đủ giấy thông quan nhóm A mới gửi được (luồng nộp và duyệt giấy kiểm ở order-customs.mysql.cjs).
 const submitClearance=orderId=>db.query("INSERT INTO order_clearance_documents(order_id,kind) VALUES (?,'IMPORT_PERMIT'),(?,'TRADE_CONTRACT'),(?,'PARTY_IDENTITY')",[orderId,orderId,orderId]);
 await check('international order cannot be submitted without clearance papers',async()=>{await assert.rejects(()=>service.submit(customer,id),e=>e.getResponse().code==='CLEARANCE_REQUIRED');assert.equal((await service.detail(customer,id)).status,'DRAFT');});
 await submitClearance(id);
 // Lần gửi đầu, mỗi ngựa phải có ít nhất một ảnh trong Hồ sơ ngựa.
 const addHorsePhoto=async(ownerId,horse)=>{const profile=await db.query('INSERT INTO customer_horse_profiles(owner_id,name,passport_no,payload) VALUES (?,?,?,?)',[ownerId,horse.name,horse.passportNo,JSON.stringify(horse)]);await db.query("INSERT INTO customer_profile_files(profile_id,kind,slot,original_name,file_type,size_bytes,storage_path) VALUES (?,'PHOTO','other','ngua.png','PNG',1,'test/ngua.png')",[profile.insertId]);};
 await check('first submit requires a horse photo',async()=>{await assert.rejects(()=>service.submit(customer,id),e=>/chưa có ảnh/.test(e.getResponse().fields?.['horses.0.name']));});
 await addHorsePhoto('1',payload.horses[0]);
 await check('concurrent submit commits once and notifies once',async()=>{const results=await Promise.allSettled([service.submit(customer,id),service.submit(customer,id)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);const [n]=await db.query("SELECT COUNT(*) n FROM notifications WHERE event_type='ORDER_SUBMITTED'");assert.equal(Number(n.n),1);});
 const horseId=(await service.detail(customer,id)).horses[0].id;
 await check('Manager requires reason for NEED_INFO',async()=>{await assert.rejects(()=>service.review(manager,id,{decision:'NEED_INFO',reason:' '}),e=>e.getStatus()===400);});
 await service.review(manager,id,{decision:'NEED_INFO',reason:'Bổ sung giống ngựa'});
 payload.horses[0].id=String(horseId);payload.horses[0].breed='Thoroughbred';
 await service.save(customer,payload,id);await service.submit(customer,id);
 await check('resubmission retains horse ID and review history',async()=>{const result=await service.detail(customer,id);assert.equal(String(result.horses[0].id),String(horseId));assert.ok(result.history.some(h=>h.action==='REVIEW'));assert.equal(result.horses[0].breed,'Thoroughbred');});
 // Đã bỏ assert "ruleIds của tuyến khác bị từ chối": duyệt đơn không còn nhận ruleIds (quy tắc kiểm dịch theo tuyến bị bỏ có chủ ý).
 await check('missing or invalid specialist is rejected',async()=>{for(const specialistId of [undefined,'4'])await assert.rejects(()=>service.review(manager,id,{decision:'APPROVED',coordinatorId:'4',specialistId}),e=>e.getStatus()===400&&Boolean(e.getResponse().fields.specialistId));});
 await check('invalid coordinator is rejected',async()=>{await assert.rejects(()=>service.review(manager,id,{decision:'APPROVED',coordinatorId:'2',specialistId:'5'}),e=>e.getStatus()===400);});
 await check('approval failure (3 required document types not configured) rolls back checklist, dossiers and trip',async()=>{await assert.rejects(()=>service.review(manager,id,{decision:'APPROVED',coordinatorId:'4',specialistId:'5'}),e=>e.getStatus()===409&&/3 giấy tờ/.test(e.message));for(const table of ['documents','dossiers','trips']){const [n]=await db.query('SELECT COUNT(*) n FROM '+table);assert.equal(Number(n.n),0);}assert.equal((await service.detail(customer,id)).status,'PENDING');});
 // Cấu hình đúng 3 loại giấy tờ như migration RemoveQuarantineRules: has_expiry = 0 cho hộ chiếu, 1 cho hai giấy còn lại.
 for(const [index,docName] of horseDocumentNames.entries())await db.query('INSERT INTO document_types(id,name,description,has_expiry) VALUES (?,?,?,?)',[index+1,docName,'Giấy tờ bắt buộc cho mỗi ngựa',index===0?0:1]);
 await check('approval creates the 3 required checklist documents per horse and one draft trip (no dossier any more)',async()=>{await service.review(manager,id,{decision:'APPROVED',coordinatorId:'4',specialistId:'5'});for(const [table,count]of [['documents',3],['dossiers',0],['trips',1]]){const [n]=await db.query('SELECT COUNT(*) n FROM '+table);assert.equal(Number(n.n),count);}assert.equal((await service.detail(customer,id)).status,'APPROVED');});
 // Duyệt đơn không còn tạo hồ sơ nộp cơ quan (dossiers); tạo sẵn một hồ sơ để vẫn kiểm các luồng Flow 2 phía sau (upload, thẩm định, nộp, phê duyệt).
 await db.query('INSERT INTO dossiers(horse_id,authority_id) VALUES (?,1)',[horseId]);
 await check('approval freezes exact per-horse requirements and later rule changes do not rewrite snapshot',async()=>{
  const [row]=await db.query('SELECT requirements_snapshot AS snapshot FROM orders WHERE id=?',[id]);
  const snapshot=typeof row.snapshot==='string'?JSON.parse(row.snapshot):row.snapshot;
  assert.equal(snapshot.version,2);assert.equal(snapshot.ruleIds,undefined,'snapshot không còn ruleIds');assert.equal(snapshot.horses.length,1);
  assert.deepEqual(snapshot.horses[0].documents,[{documentTypeId:'1'},{documentTypeId:'2'},{documentTypeId:'3'}]);
  assert.deepEqual(snapshot.horses[0].authorityIds,[]);
  await db.query('UPDATE document_types SET has_expiry=0 WHERE id=2');
  const [after]=await db.query('SELECT requirements_snapshot AS snapshot FROM orders WHERE id=?',[id]);
  assert.deepEqual(after.snapshot,row.snapshot);await db.query('UPDATE document_types SET has_expiry=1 WHERE id=2');
 });
 await check('approved order cannot be edited or reviewed again',async()=>{await assert.rejects(()=>service.save(customer,payload,id),e=>e.getStatus()===409);await assert.rejects(()=>service.review(manager,id,{decision:'APPROVED',coordinatorId:'4',specialistId:'5'}),e=>e.getStatus()===409);});
 const otherId=(await service.save(other,{...payload,horses:[{name:'Ngựa Hai',passportNo:'TEST-TWO'}]})).id;await submitClearance(otherId);await addHorsePhoto('2',{name:'Ngựa Hai',passportNo:'TEST-TWO'});await service.submit(other,otherId);
 await check('rejection records reason and creates no trip',async()=>{await service.review(manager,otherId,{decision:'REJECTED',reason:'Không phục vụ tuyến này'});const detail=await service.detail(other,otherId);assert.equal(detail.status,'REJECTED');assert.equal(detail.manager_note,'Không phục vụ tuyến này');const [n]=await db.query('SELECT COUNT(*) n FROM trips WHERE order_id=?',[otherId]);assert.equal(Number(n.n),0);});
 await check('list is scoped and filterable',async()=>{const list=await service.list(customer,{page:1,limit:10,status:'APPROVED'});assert.equal(list.total,1);assert.equal(String(list.items[0].id),id);assert.equal((await service.list(other,{page:1,limit:10,status:'APPROVED'})).total,0);});
 const collision=(await service.save(other,payload)).id;await submitClearance(collision);
 await check('duplicate passport returns field error and preserves saved draft',async()=>{await assert.rejects(()=>service.submit(other,collision),e=>e.getStatus()===400);assert.equal((await service.detail(other,collision)).status,'DRAFT');});
 const docs=new DocumentsService(db),specialist={id:'5',role:'SPECIALIST'};
 const pdf={buffer:Buffer.from('%PDF-1.4\nTest fixture'),originalname:'test.pdf',size:21};
 let detail=await docs.detail(customer,id);const first=String(detail.documents[0].id),second=String(detail.documents[1].id),third=String(detail.documents[2].id),dossier=String(detail.dossiers[0].id);
 await check('Flow2 enforces customer order ownership',async()=>{await assert.rejects(()=>docs.detail(other,id),e=>e.getStatus()===404);await assert.rejects(()=>docs.upload(other,id,first,pdf),e=>e.getStatus()===404);});
 await check('reject spoofed file contents',async()=>{await assert.rejects(()=>docs.upload(customer,id,first,{...pdf,buffer:Buffer.from('not a PDF')}),e=>e.getStatus()===400);});
 // Quy tắc mới (supplementable): giấy tờ đã nộp/đang chờ thẩm định không được gửi lại, nên hai upload đồng thời chỉ một cái thành công.
 await check('concurrent uploads of the same document: exactly one succeeds, the other is rejected',async()=>{const results=await Promise.allSettled([docs.upload(customer,id,first,pdf),docs.upload(customer,id,first,pdf)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.ok(results.find(r=>r.status==='rejected').reason.getStatus()===409);detail=await docs.detail(customer,id);assert.deepEqual(detail.versions.filter(v=>String(v.document_id)===first).map(v=>v.version_no),[1]);});
 await check('cross-owner file access denied; owner can retrieve original bytes',async()=>{const file=detail.versions[0].attachment_id;await assert.rejects(()=>docs.download(other,id,file),e=>e.getStatus()===404);assert.deepEqual((await docs.download(customer,id,file)).buffer,pdf.buffer);});
 await check('stale version review rejected',async()=>{const old=detail.versions.find(v=>v.version_no===1);
  // Tạo phiên bản 2: chỉ giấy tờ INVALID/chưa nộp mới được gửi lại.
  await docs.review(specialist,id,first,{status:'INVALID',versionId:String(old.id),reason:'Ảnh mờ, nộp lại'});await docs.upload(customer,id,first,pdf);detail=await docs.detail(customer,id);
  assert.deepEqual(detail.versions.filter(v=>String(v.document_id)===first).map(v=>v.version_no),[2,1]);
  await assert.rejects(()=>docs.review(specialist,id,first,{status:'VALID',versionId:String(old.id)}),e=>e.getStatus()===409);});
 await docs.review(specialist,id,first,{status:'VALID',versionId:String(detail.documents[0].latest_version_id)});
 await docs.upload(customer,id,second,pdf);detail=await docs.detail(customer,id);
 await check('INVALID requires reason and VALID takes no expiry date',async()=>{const versionId=String(detail.documents[1].latest_version_id);await assert.rejects(()=>docs.review(specialist,id,second,{status:'INVALID',versionId,reason:' '}),e=>e.getStatus()===400);assert.equal(documentReviewSchema.safeParse({status:'VALID',versionId,expiryDate:future}).success,false);assert.equal(documentReviewSchema.safeParse({status:'VALID',versionId}).success,true);});
 const now=new Date().toISOString().slice(0,10);
 await check('submission blocked until complete valid checklist',async()=>{await assert.rejects(()=>docs.updateDossier(specialist,id,dossier,{status:'SUBMITTED',date:now,receiptCode:'R1'}),e=>e.getStatus()===409);});
 await docs.review(specialist,id,second,{status:'VALID',versionId:String(detail.documents[1].latest_version_id)});
 await docs.upload(customer,id,third,pdf);detail=await docs.detail(customer,id);
 await check('third required document must also be valid before submission',async()=>{await assert.rejects(()=>docs.updateDossier(specialist,id,dossier,{status:'SUBMITTED',date:now,receiptCode:'R1'}),e=>e.getStatus()===409);});
 await docs.review(specialist,id,third,{status:'VALID',versionId:String(detail.documents[2].latest_version_id)});
 await check('supplement request sends specific notification and audit',async()=>{await docs.request(specialist,id,second,'Bổ sung trang cuối');const [row]=await db.query("SELECT COUNT(*) n FROM audit_logs WHERE action='REQUEST_SUPPLEMENT'");assert.equal(Number(row.n),1);});
 // Yêu cầu bổ sung đặt giấy tờ về INVALID: khách gửi lại, chuyên viên duyệt lại trước khi nộp hồ sơ.
 await docs.upload(customer,id,second,pdf);detail=await docs.detail(customer,id);
 await docs.review(specialist,id,second,{status:'VALID',versionId:String(detail.documents[1].latest_version_id)});
 await docs.updateDossier(specialist,id,dossier,{status:'SUBMITTED',date:now,receiptCode:'R1'});
 await check('submitted dossier locks document replacement',async()=>{await assert.rejects(()=>docs.upload(customer,id,first,pdf),e=>e.getStatus()===409);});
 await check('NEED_INFO unlocks replacement and requires revalidation',async()=>{await docs.updateDossier(specialist,id,dossier,{status:'NEED_INFO',date:now,reason:'Nộp bản rõ hơn'});detail=await docs.detail(customer,id);await docs.review(specialist,id,first,{status:'INVALID',versionId:String(detail.documents[0].latest_version_id),reason:'Nộp bản rõ hơn'});await docs.upload(customer,id,first,pdf);await assert.rejects(()=>docs.updateDossier(specialist,id,dossier,{status:'SUBMITTED',date:now,receiptCode:'R2'}),e=>e.getStatus()===409);detail=await docs.detail(customer,id);await docs.review(specialist,id,first,{status:'VALID',versionId:String(detail.documents[0].latest_version_id)});});
 await check('an old expiry date no longer changes a valid document',async()=>{await db.query("UPDATE documents SET expiry_date='2020-01-01' WHERE id=?",[second]);detail=await docs.detail(customer,id);assert.equal(detail.documents[1].status,'VALID');});
 await docs.updateDossier(specialist,id,dossier,{status:'SUBMITTED',date:now,receiptCode:'R2'});
 await check('approval requires permit and preserves terminal outcome',async()=>{await assert.rejects(()=>docs.updateDossier(specialist,id,dossier,{status:'APPROVED',date:now}),e=>e.getStatus()===400);await docs.updateDossier(specialist,id,dossier,{status:'APPROVED',date:now,reason:'Cơ quan chấp thuận'},pdf);detail=await docs.detail(customer,id);assert.equal(detail.dossiers[0].status,'APPROVED');assert.deepEqual((await docs.download(customer,id,detail.dossiers[0].permit_attachment_id)).buffer,pdf.buffer);await assert.rejects(()=>docs.updateDossier(specialist,id,dossier,{status:'REJECTED',date:now,reason:'Không đổi kết quả'}),e=>e.getStatus()===409);});
 checks.done();
 console.log('Integration checks passed: '+checks.passed);
}
main().catch(e=>{console.error('Integration failed:',e.code||e.name,e instanceof assert.AssertionError?e.message:(typeof e.getResponse==='function'?JSON.stringify(e.getResponse()):e.sqlMessage||'Check local MySQL availability and test setup.'));process.exitCode=1;}).finally(async()=>{if(db?.isInitialized)await db.destroy();const folder=path.resolve(process.env.DOCUMENT_STORAGE_DIR);if(folder===path.join(storageRoot,name)&&/^wdp_flow2_test_[0-9a-f]{16}$/.test(name))fs.rmSync(folder,{recursive:true,force:true});if(admin){if(created&&/^wdp_flow2_test_[0-9a-f]{16}$/.test(name))await admin.query('DROP DATABASE `'+name+'`');await admin.end();}});

