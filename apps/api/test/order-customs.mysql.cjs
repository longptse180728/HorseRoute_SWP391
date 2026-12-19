// B13, F-02, F-13: thông tin và giấy tờ thông quan chuyến quốc tế (nộp, duyệt, chặn gửi đơn, kết luận và chuyển chuyến khi thiếu; tài xế thấy mã). Chỉ chạy trên MySQL tạm (TEST_DB_*).
// Chạy: TEST_DB_HOST=127.0.0.1 TEST_DB_PORT=33073 TEST_DB_USER=root TEST_DB_PASSWORD=... TEST_DB_SSL=false node test/order-customs.mysql.cjs
require('reflect-metadata');
require('ts-node').register({ project: require('path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const { DataSource } = require('typeorm'); const { User } = require('../src/features/users/users.model');
const { OrdersService } = require('../src/features/orders/orders.service');
const { TripsRepository } = require('../src/features/trips/trips.repository'); const { TripsService } = require('../src/features/trips/trips.service');
const { ClearanceService } = require('../src/features/clearance/clearance.service'); const { clearanceProblems } = require('../src/features/clearance/clearance.gate');
const { SpecialistService } = require('../src/features/specialist/specialist.service');
const { TrackingRepository } = require('../src/features/tracking/tracking.repository'); const { TrackingService } = require('../src/features/tracking/tracking.service');
const createChecks = require('./checks.cjs');
const testDb = require('./mysql-options.cjs');
if (!process.env.TEST_DB_HOST) { console.error('Đặt TEST_DB_* trỏ tới MySQL tạm; test này không chạy trên DB dùng chung.'); process.exit(1); }
const options = { type: 'mysql', host: testDb.host, port: testDb.port, username: testDb.user, password: testDb.password, ssl: testDb.ssl, timezone: 'Z', supportBigNumbers: true, bigNumberStrings: true, entities: [User] };
const name = 'wdp_flow3_test_' + crypto.randomBytes(8).toString('hex'); let admin, db;
const checks = createChecks(); const { check } = checks;
const code = error => error.getResponse?.().code;

(async () => {
  try {
    admin = await new DataSource({ ...options, database: 'mysql' }).initialize();
    await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    db = await new DataSource({ ...options, database: name, migrations: [require('path').resolve(__dirname, '../src/database/migrations/*.ts')] }).initialize();
    await db.runMigrations({ transaction: 'each' });
    const q = (s, p) => db.query(s, p);
    await q(`INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES (1,'customer@test','x','Khách','CUSTOMER','ACTIVE'),(2,'other@test','x','Khách khác','CUSTOMER','ACTIVE'),
      (3,'coord@test','x','Điều phối','COORDINATOR','ACTIVE'),(4,'manager@test','x','Quản lý','MANAGER','ACTIVE'),(5,'spec@test','x','Chuyên viên','SPECIALIST','ACTIVE'),(7,'driver@test','x','Tài xế','DRIVER_ESCORT','ACTIVE')`);
    const booking = JSON.stringify({ pickupTime: '07:00 – 09:00', border: 'Hữu Nghị', customsCode: '', importPermit: '' });
    await q(`INSERT INTO orders(id,order_code,customer_id,status,origin_address,destination_address,origin_country,destination_country,desired_departure_date,booking_details) VALUES
      (100,'B13-INT',1,'PREPARING','Hà Nội','Nam Ninh','VN','CN','2099-03-10',?),(101,'B13-DOM',1,'PREPARING','Hà Nội','Đà Nẵng','VN','VN','2099-03-10','{}'),(102,'B13-DRAFT',1,'DRAFT','Hà Nội','Phnôm Pênh','VN','KH',NULL,'{}'),(103,'F13-KH-VN',1,'DRAFT','Phnôm Pênh','TP.HCM','KH','VN',NULL,'{}')`, [booking]);
    await q(`INSERT INTO trips(id,order_id,plan_status,planned_by) VALUES(100,100,'APPROVED',3),(101,101,'APPROVED',3)`);
    const orders = new OrdersService(db);
    const customer = { id: '1', role: 'CUSTOMER' }, manager = { id: '4', role: 'MANAGER' }, specialist = { id: '5', role: 'SPECIALIST' };
    process.env.DOCUMENT_STORAGE_DIR = require('path').join(require('os').tmpdir(), name);

    await check('F-14: chuyên viên được giao nhập số tờ khai, điều phối chọn cửa khẩu; khách, quản lý, tài xế không sửa được', async () => {
      const coordinator = { id: '3', role: 'COORDINATOR' };
      await q(`INSERT INTO specialist_assessments(order_id,specialist_id,status) VALUES (100,5,'IN_REVIEW')`);
      await q(`INSERT INTO orders(id,order_code,customer_id,status,origin_address,destination_address,origin_country,destination_country,booking_details) VALUES (104,'F14-DONE',1,'DELIVERED','Hà Nội','Nam Ninh','VN','CN','{}')`);
      assert.deepEqual(await orders.updateCustoms(specialist, '100', { customsCode: 'TK-1023' }), { id: '100', customsCode: 'TK-1023', importPermit: '', border: 'Hữu Nghị' });
      assert.deepEqual(await orders.updateCustoms(coordinator, '100', { border: 'Tà Lùng' }), { id: '100', customsCode: 'TK-1023', importPermit: '', border: 'Tà Lùng' });
      const [{ b }] = await q(`SELECT booking_details b FROM orders WHERE id=100`);
      const stored = typeof b === 'string' ? JSON.parse(b) : b;
      assert.deepEqual([stored.customsCode, stored.border, stored.pickupTime], ['TK-1023', 'Tà Lùng', '07:00 – 09:00'], 'giữ các trường khác của booking_details');
      assert.equal(Number((await q(`SELECT COUNT(*) n FROM audit_logs WHERE entity_id=100 AND action='UPDATE_CUSTOMS'`))[0].n), 2);
      assert.match((await q(`SELECT content FROM notifications WHERE recipient_id=3 AND event_type='ORDER_CUSTOMS_UPDATED' ORDER BY id LIMIT 1`))[0].content, /F14|B13-INT đã có số tờ khai hải quan TK-1023/, 'điều phối được báo khi chuyên viên nhập số tờ khai');
      await orders.updateCustoms(coordinator, '100', { border: 'Hữu Nghị' });
      const forbidden = error => error.getStatus?.() === 403;
      await assert.rejects(() => orders.updateCustoms(customer, '100', { customsCode: 'X' }), forbidden, 'khách không nhập số tờ khai');
      await assert.rejects(() => orders.updateCustoms(manager, '100', { customsCode: 'X' }), forbidden, 'quản lý không nhập số tờ khai');
      await assert.rejects(() => orders.updateCustoms({ id: '7', role: 'DRIVER_ESCORT' }, '100', { customsCode: 'X' }), forbidden);
      await assert.rejects(() => orders.updateCustoms(specialist, '100', { border: 'Móng Cái' }), forbidden, 'chuyên viên không chọn cửa khẩu');
      await assert.rejects(() => orders.updateCustoms(coordinator, '100', { customsCode: 'X' }), forbidden, 'điều phối không nhập số tờ khai');
      await q(`INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES (6,'spec2@test','x','Chuyên viên khác','SPECIALIST','ACTIVE')`);
      await assert.rejects(() => orders.updateCustoms({ id: '6', role: 'SPECIALIST' }, '100', { customsCode: 'X' }), forbidden, 'chuyên viên không được giao');
      await assert.rejects(() => orders.updateCustoms(specialist, '100', { customsCode: 'TK', importPermit: 'GP-88' }), error => error.getStatus?.() === 400, 'không còn ô số giấy phép');
      await assert.rejects(() => orders.updateCustoms(specialist, '100', {}), error => error.getStatus?.() === 400);
      await assert.rejects(() => orders.updateCustoms(coordinator, '101', { border: 'Hữu Nghị' }), /Chỉ chuyến quốc tế/);
      await assert.rejects(() => orders.updateCustoms(coordinator, '102', { border: 'Hữu Nghị' }), /Không tìm thấy đơn/, 'đơn nháp');
      await assert.rejects(() => orders.updateCustoms(coordinator, '104', { border: 'Hữu Nghị' }), /không sửa được/);
      await assert.rejects(() => orders.updateCustoms(specialist, '100', { customsCode: 'X'.repeat(81) }));
    });

    await check('F-13: giấy thông quan nhóm A: chỉ khách chủ đơn quốc tế nộp được, chuyên viên được giao mới duyệt, giấy đã hợp lệ không thay được', async () => {
      const clearance = new ClearanceService(db);
      const pdf = () => ({ buffer: Buffer.from('%PDF-1.4 test'), originalname: 'giay.pdf', size: 13 });
      const status = error => error.getStatus?.();
      assert.deepEqual((await clearance.list(customer, '100')).items.filter(i => i.party === 'CUSTOMER').map(i => i.status), ['MISSING', 'MISSING', 'MISSING'], 'VN→CN cần 3 giấy nhóm A');
      assert.deepEqual((await clearance.list(customer, '103')).items.filter(i => i.party === 'CUSTOMER').map(i => i.kind), ['IMPORT_PERMIT', 'TRADE_CONTRACT', 'PARTY_IDENTITY', 'ORIGIN_HEALTH_CERT'], 'KH→VN cần thêm giấy kiểm dịch nước xuất');
      await assert.rejects(() => clearance.upload(customer, '101', 'IMPORT_PERMIT', pdf()), error => status(error) === 400, 'đơn trong nước');
      await assert.rejects(() => clearance.upload({ id: '2', role: 'CUSTOMER' }, '100', 'IMPORT_PERMIT', pdf()), error => status(error) === 404, 'khách khác');
      await assert.rejects(() => clearance.upload(customer, '100', 'ORIGIN_HEALTH_CERT', pdf()), error => status(error) === 400, 'chiều VN→CN không cần giấy kiểm dịch nước xuất');
      await assert.rejects(() => clearance.upload(customer, '100', 'IMPORT_PERMIT', { buffer: Buffer.from('not a pdf'), originalname: 'x.txt', size: 9 }), error => status(error) === 400, 'file sai định dạng');
      await clearance.upload(customer, '100', 'IMPORT_PERMIT', pdf());
      assert.match((await q(`SELECT content FROM notifications WHERE recipient_id=5 ORDER BY id DESC LIMIT 1`))[0].content, /Giấy phép nhập khẩu/);
      await assert.rejects(() => clearance.review({ id: '4', role: 'MANAGER' }, '100', 'IMPORT_PERMIT', { decision: 'VALID' }), error => status(error) === 403, 'quản lý không duyệt từng giấy');
      await assert.rejects(() => clearance.review({ id: '6', role: 'SPECIALIST' }, '100', 'IMPORT_PERMIT', { decision: 'VALID' }), error => [403, 409].includes(status(error)), 'chuyên viên không được giao');
      await assert.rejects(() => clearance.review(specialist, '100', 'IMPORT_PERMIT', { decision: 'INVALID', reason: 'mờ' }), error => status(error) === 400, 'lý do quá ngắn');
      await assert.rejects(() => clearance.review(specialist, '100', 'IMPORT_PERMIT', { decision: 'VALID', expiryDate: '2099-01-01' }), error => status(error) === 400, 'không còn nhận ngày hết hạn');
      assert.ok((await clearance.list(specialist, '100')).items.every(i => !('expiryDate' in i) && !('hasExpiry' in i)), 'không trả hạn sử dụng');
      await clearance.review(specialist, '100', 'IMPORT_PERMIT', { decision: 'INVALID', reason: 'Bản chụp bị mờ, không đọc được số giấy phép' });
      assert.match((await q(`SELECT content FROM notifications WHERE recipient_id=1 ORDER BY id DESC LIMIT 1`))[0].content, /bị trả về/);
      await clearance.upload(customer, '100', 'IMPORT_PERMIT', pdf());
      await clearance.review(specialist, '100', 'IMPORT_PERMIT', { decision: 'VALID' });
      await assert.rejects(() => clearance.upload(customer, '100', 'IMPORT_PERMIT', pdf()), error => status(error) === 409, 'giấy đã hợp lệ');
      await assert.rejects(() => clearance.review(specialist, '100', 'IMPORT_PERMIT', { decision: 'VALID' }), error => status(error) === 409, 'không duyệt lại giấy đã hợp lệ');
      await assert.rejects(() => clearance.review(specialist, '100', 'IMPORT_PERMIT', { decision: 'INVALID', reason: 'Cần bản chụp rõ hơn' }), error => status(error) === 409, 'giấy đã hợp lệ không bị trả về lại');
      const versions = await q(`SELECT COUNT(*) n FROM order_clearance_versions v JOIN order_clearance_documents d ON d.id=v.clearance_document_id WHERE d.order_id=100`);
      assert.equal(Number(versions[0].n), 2);
      assert.equal(Number((await q(`SELECT COUNT(*) n FROM audit_logs WHERE entity_id=100 AND action IN ('UPLOAD_CLEARANCE','REVIEW_CLEARANCE')`))[0].n), 4);
    });

    await check('Khách xóa được đơn nháp đã nộp giấy thông quan: xóa cả giấy, bản ghi file và file', async () => {
      const clearance = new ClearanceService(db), fs = require('fs'), dir = process.env.DOCUMENT_STORAGE_DIR;
      const pdf = () => ({ buffer: Buffer.from('%PDF-1.4 test'), originalname: 'giay.pdf', size: 13 });
      const n = async table => Number((await q(`SELECT COUNT(*) n FROM ${table}`))[0].n);
      const tables = ['order_clearance_documents', 'order_clearance_versions', 'attachments'];
      const counts = async () => Promise.all(tables.map(n));
      const before = await counts(), files = fs.readdirSync(dir).length;
      await q(`INSERT INTO orders(id,order_code,customer_id,status,origin_address,destination_address,origin_country,destination_country,booking_details) VALUES (105,'DEL-DRAFT',1,'DRAFT','Hà Nội','Nam Ninh','VN','CN','{}')`);
      await clearance.upload(customer, '105', 'IMPORT_PERMIT', pdf());
      await clearance.upload(customer, '105', 'IMPORT_PERMIT', pdf());
      await clearance.upload(customer, '105', 'TRADE_CONTRACT', pdf());
      assert.equal(fs.readdirSync(dir).length, files + 3);
      await assert.rejects(() => orders.deleteDraft({ id: '2', role: 'CUSTOMER' }, '105'), error => error.getStatus?.() === 404, 'khách khác');
      await assert.rejects(() => orders.deleteDraft(customer, '100'), error => error.getStatus?.() === 409, 'đơn đã gửi');
      assert.equal(fs.readdirSync(dir).length, files + 3, 'xóa bị từ chối thì giữ nguyên file');
      assert.deepEqual(await orders.deleteDraft(customer, '105'), { id: '105', deleted: true });
      assert.deepEqual(await counts(), before, 'chỉ giấy của đơn nháp bị xóa');
      assert.equal(fs.readdirSync(dir).length, files);
    });

    await check('F-13: gửi đơn và kết luận thẩm định bị chặn khi thiếu giấy thông quan', async () => {
      assert.equal((await clearanceProblems(db, '103', 'submitted')).length, 4, 'đơn nháp KH→VN chưa nộp gì');
      assert.deepEqual(await clearanceProblems(db, '101', 'submitted'), [], 'đơn trong nước không cần');
      const [passport] = await q(`SELECT id FROM document_types LIMIT 1`);
      const horse = (await q(`INSERT INTO horses(order_id,owner_id,name,passport_no) VALUES (100,1,'Gió Bắc','F13-100')`)).insertId;
      await q(`INSERT INTO documents(horse_id,document_type_id,status) VALUES (?,?,'VALID')`, [horse, passport.id]);
      const specialistService = new SpecialistService(db);
      await assert.rejects(() => specialistService.conclude(specialist, '100', 'APPROVED', '', 1), error => code(error) === 'CLEARANCE_REQUIRED');
      // Chi tiết hồ sơ nêu đúng các giấy đang chặn để giao diện khóa nút Duyệt.
      const problems = (await specialistService.detail(specialist, '100')).clearanceProblems;
      assert.equal(problems.length, 2); assert.ok(problems.every(p => p.startsWith('Chưa nộp ')), problems.join(' '));
      const clearance = new ClearanceService(db);
      const pdf = () => ({ buffer: Buffer.from('%PDF-1.4 test'), originalname: 'giay.pdf', size: 13 });
      for (const kind of ['TRADE_CONTRACT', 'PARTY_IDENTITY']) { await clearance.upload(customer, '100', kind, pdf()); await clearance.review(specialist, '100', kind, { decision: 'VALID' }); }
      assert.deepEqual((await specialistService.detail(specialist, '100')).clearanceProblems, [], 'đủ giấy thì không còn lý do chặn');
      await specialistService.conclude(specialist, '100', 'APPROVED', '', 1);
    });

    await check('F-02: chuyển chuyến quốc tế cần giấy thông quan hợp lệ và số tờ khai, không có lý do ngoại lệ', async () => {
      const trips = new TripsService(new TripsRepository(db));
      const blocked = () => assert.rejects(() => trips.releaseToDriver(manager, '100', { depositWaiverReason: 'Khách quen' }), error => code(error) === 'CLEARANCE_REQUIRED');
      await q(`UPDATE orders SET booking_details=JSON_SET(booking_details,'$.customsCode','') WHERE id=100`);
      await blocked();
      await assert.rejects(() => trips.releaseToDriver(manager, '100', { depositWaiverReason: 'Khách quen', customsWaiverReason: 'Tờ khai nộp tại cửa khẩu' }), error => error.getStatus?.() === 400, 'không còn lý do ngoại lệ cho thông quan');
      assert.ok((await trips.readiness(manager, '100')).blockers.some(b => b.code === 'CLEARANCE_REQUIRED'));
      await q(`UPDATE orders SET booking_details=JSON_SET(booking_details,'$.customsCode','TK-1023') WHERE id=100`);
      // F-15 nhóm B: đơn đã được quản lý duyệt thì hiện giấy công ty làm; thiếu thì chưa chuyển chuyến được.
      const clearance = new ClearanceService(db), pdf = () => ({ buffer: Buffer.from('%PDF-1.4 test'), originalname: 'giay.pdf', size: 13 }), status = error => error.getStatus?.();
      const company = (await clearance.list(specialist, '100')).items.filter(i => i.party === 'COMPANY');
      assert.deepEqual(company.map(i => [i.kind, i.status]), [['EXPORT_HEALTH_CERT', 'MISSING'], ['CERT_OF_ORIGIN', 'MISSING'], ['CUSTOMS_DECLARATION', 'MISSING']], 'VN→CN: Mẫu 13a, C/O, tờ khai xuất khẩu');
      assert.deepEqual((await clearance.list(customer, '102')).items.filter(i => i.party === 'COMPANY'), [], 'đơn nháp chưa có giấy nhóm B');
      await blocked();
      assert.ok((await trips.readiness(manager, '100')).blockers.some(b => b.code === 'CLEARANCE_REQUIRED' && /Mẫu 13a/.test(b.message ?? JSON.stringify(b))), 'lý do chặn nêu giấy nhóm B');
      await assert.rejects(() => clearance.upload(customer, '100', 'CERT_OF_ORIGIN', pdf()), error => status(error) === 400, 'khách không nộp giấy nhóm B');
      await assert.rejects(() => clearance.companyUpload(customer, '100', 'CERT_OF_ORIGIN', pdf()), error => status(error) === 403, 'khách không tải giấy công ty');
      await assert.rejects(() => clearance.companyUpload({ id: '6', role: 'SPECIALIST' }, '100', 'CERT_OF_ORIGIN', pdf()), error => status(error) === 403, 'chuyên viên không được giao');
      await assert.rejects(() => clearance.companyUpload(specialist, '100', 'IMPORT_PERMIT', pdf()), error => status(error) === 400, 'giấy nhóm A không đi đường này');
      await assert.rejects(() => clearance.companyUpload(specialist, '100', 'IMPORT_QUARANTINE_CERT', pdf()), error => status(error) === 400, 'VN→CN không cần giấy kiểm dịch nhập khẩu');
      await assert.rejects(() => clearance.companyUpload(specialist, '101', 'CUSTOMS_DECLARATION', pdf()), error => [400, 403].includes(status(error)), 'đơn trong nước');
      await clearance.companyUpload(specialist, '100', 'EXPORT_HEALTH_CERT', pdf());
      await clearance.companyUpload(specialist, '100', 'CERT_OF_ORIGIN', pdf());
      await blocked(); // còn thiếu tờ khai
      await clearance.companyUpload(specialist, '100', 'CUSTOMS_DECLARATION', pdf());
      await clearance.companyUpload(specialist, '100', 'CUSTOMS_DECLARATION', pdf()); // tải lại bản đúng: thêm phiên bản, vẫn hợp lệ
      assert.equal(Number((await q(`SELECT MAX(v.version_no) n FROM order_clearance_versions v JOIN order_clearance_documents d ON d.id=v.clearance_document_id WHERE d.order_id=100 AND d.kind='CUSTOMS_DECLARATION'`))[0].n), 2);
      assert.equal(Number((await q(`SELECT COUNT(*) n FROM audit_logs WHERE entity_id=100 AND action='UPLOAD_COMPANY_CLEARANCE'`))[0].n), 4);
      await assert.rejects(() => trips.releaseToDriver(manager, '100', { depositWaiverReason: 'Khách quen' }), error => !['CLEARANCE_REQUIRED', 'ASSESSMENT_REQUIRED', 'DEPOSIT_REQUIRED'].includes(code(error)), 'qua hết bước giấy tờ, dừng ở kiểm tra lộ trình');
      await assert.rejects(() => trips.releaseToDriver(manager, '101', { depositWaiverReason: 'Khách quen' }), error => code(error) !== 'CLEARANCE_REQUIRED', 'chuyến trong nước không bị hỏi');
      assert.deepEqual((await trips.readiness(manager, '100')).customs, { required: true, customsCode: 'TK-1023', satisfied: true });
      assert.deepEqual((await trips.readiness(manager, '101')).customs, { required: false, customsCode: null, satisfied: true });
    });

    await check('tài xế thấy số tờ khai, giấy phép nhập khẩu, cửa khẩu; chuyến trong nước không có mục thông quan', async () => {
      await q(`INSERT INTO trip_assignments(trip_id,user_id,role,assigned_by,assigned_at) VALUES (100,7,'DRIVER',3,UTC_TIMESTAMP()),(101,7,'DRIVER',3,UTC_TIMESTAMP())`);
      const tracking = new TrackingService(new TrackingRepository(db), undefined, { emitToUsers() {} });
      const driver = { id: '7', role: 'DRIVER_ESCORT' };
      assert.deepEqual((await tracking.getTripDetail(driver, '100')).customs, { customsCode: 'TK-1023', importPermit: null, border: 'Hữu Nghị' });
      assert.equal((await tracking.getTripDetail(driver, '101')).customs, null);
    });
    checks.done();
  } finally {
    if (db?.isInitialized) await db.destroy();
    if (admin?.isInitialized) { await admin.query('DROP DATABASE IF EXISTS `' + name + '`'); await admin.destroy(); }
    require('fs').rmSync(require('path').join(require('os').tmpdir(), name), { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
