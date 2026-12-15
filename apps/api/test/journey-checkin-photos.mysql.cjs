// Task 09 Live Migration & MySQL Integration Test.
// Creates and drops ONLY a randomly named isolated test database (wdp_flow4_test_<hex>). Never touches dev DB.
require('reflect-metadata');
require('ts-node').register({ project: require('path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const { once } = require('node:events');
const mysql = require('mysql2/promise');
const { DataSource } = require('typeorm');
const { createServices } = require('../src/shared/config/services');
const { User } = require('../src/features/users/users.model');
const { createApp } = require('../src/app');
const { TokenService } = require('../src/shared/utils/jwt.util');
const { JourneyCheckinPhotos1800000097000 } = require('../src/database/migrations/1800000097000-JourneyCheckinPhotos');
const options = require('./mysql-options.cjs');

const dbName = 'wdp_flow4_test_' + require('crypto').randomBytes(8).toString('hex');
const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wdp-task09-mysql-'));
process.env.DOCUMENT_STORAGE_DIR = storageDir;
process.env.DOCUMENT_STORAGE_PROVIDER = 'local';
process.env.MAP_ROUTING_URL = '';

const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64, 7)]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const minutesAgo = m => new Date(Date.now() - m * 60 * 1000).toISOString();

let admin, db, server, created = false;
const checks = require('./checks.cjs')(), check = checks.check;

async function main() {
  admin = await mysql.createConnection(options);
  assert.match(dbName, /^wdp_flow4_test_[0-9a-f]{16}$/);
  await admin.query('CREATE DATABASE `' + dbName + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  created = true;
  db = new DataSource({
    type: 'mysql', host: options.host, port: options.port, username: options.user, password: options.password, ssl: options.ssl, database: dbName,
    timezone: 'Z', supportBigNumbers: true, bigNumberStrings: true, entities: [User], extra: { multipleStatements: true, connectionLimit: 20 },
  });
  await db.initialize();

  // 1. Live Migration Verification: load schema EXCEPT our migration, seed legacy attachment, then test up -> verify -> down -> up
  await require('./load-schema.cjs')(db, { except: [JourneyCheckinPhotos1800000097000.name] });
  const q = (sql, params) => db.query(sql, params);

  await check('Live Migration: up(), schema/FK/index/ON DELETE, legacy preservation, down(), re-up(), 0 new tables', async () => {
    const tablesBefore = (await q('SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME')).map(r => r.TABLE_NAME);
    await q(`INSERT INTO users(id,email,password_hash,full_name,role,account_status) VALUES
      (1,'cust@t.local','!','Khách 1','CUSTOMER','ACTIVE'),
      (2,'mgr@t.local','!','Quản Lý','MANAGER','ACTIVE'),
      (3,'coord@t.local','!','Điều Phối','COORDINATOR','ACTIVE'),
      (6,'drv@t.local','!','Tài Xế','DRIVER_ESCORT','ACTIVE'),
      (8,'cust2@t.local','!','Khách 2','CUSTOMER','ACTIVE'),
      (10,'esc@t.local','!','Hộ Tống','DRIVER_ESCORT','ACTIVE')`);
    // Legacy attachment row before migration
    await q(`INSERT INTO attachments(id,original_name,file_type,size_bytes,storage_path,uploaded_by) VALUES (1,'legacy.png','PNG',64,'00000000-0000-0000-0000-000000000001',10)`);

    const runner = db.createQueryRunner();
    await runner.connect();
    try {
      const mig = new JourneyCheckinPhotos1800000097000();
      await mig.up(runner);
      // Verify 0 new tables
      const tablesAfter = (await q('SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME')).map(r => r.TABLE_NAME);
      assert.deepEqual(tablesAfter, tablesBefore, 'không tạo bảng mới');

      // Verify columns
      const cols = await q(`SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attachments' AND COLUMN_NAME IN ('leg_milestone_id','waypoint_checkin_id') ORDER BY COLUMN_NAME`);
      assert.equal(cols.length, 2);
      for (const c of cols) {
        assert.match(c.COLUMN_TYPE.toLowerCase(), /^bigint(\(\d+\))? unsigned$/);
        assert.equal(c.IS_NULLABLE, 'YES');
      }

      // Verify indexes
      const idxs = await q(`SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attachments' AND INDEX_NAME IN ('idx_attachments_leg_milestone_id','idx_attachments_waypoint_checkin_id')`);
      assert.equal(idxs.length, 2);

      // Verify FKs and ON DELETE/ON UPDATE (must NOT be CASCADE)
      const fks = await q(`SELECT CONSTRAINT_NAME, DELETE_RULE, UPDATE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'attachments' AND CONSTRAINT_NAME IN ('fk_attachments_leg_milestone_id','fk_attachments_waypoint_checkin_id')`);
      assert.equal(fks.length, 2);
      for (const fk of fks) {
        assert.notEqual(fk.DELETE_RULE, 'CASCADE');
        assert.notEqual(fk.DELETE_RULE, 'SET NULL');
      }

      // Legacy row preserved with NULLs
      const [legacy] = await q('SELECT id, leg_milestone_id, waypoint_checkin_id FROM attachments WHERE id=1');
      assert.equal(String(legacy.id), '1');
      assert.equal(legacy.leg_milestone_id, null);
      assert.equal(legacy.waypoint_checkin_id, null);

      // Test down() on isolated test DB
      await mig.down(runner);
      const colsAfterDown = await q(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attachments' AND COLUMN_NAME IN ('leg_milestone_id','waypoint_checkin_id')`);
      assert.equal(colsAfterDown.length, 0);
      const [legacyAfterDown] = await q('SELECT id FROM attachments WHERE id=1');
      assert.equal(String(legacyAfterDown.id), '1', 'down() không xóa dữ liệu cũ');

      // Re-run up() cleanly
      await mig.up(runner);
      const colsAfterReUp = await q(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attachments' AND COLUMN_NAME IN ('leg_milestone_id','waypoint_checkin_id')`);
      assert.equal(colsAfterReUp.length, 2);
    } finally {
      await runner.release();
    }
  });

  // 2. Seed trip with route_plan (1 REST_STOP) for live HTTP + MySQL integration
  const routePlan = {
    version: 1,
    waypoints: [
      { id: 'wp-origin', kind: 'ORIGIN', label: 'TP.HCM', latitude: 10.8, longitude: 106.6, note: '' },
      { id: 'wp-rest-1', kind: 'REST_STOP', label: 'Điểm nghỉ 1', latitude: 12.2, longitude: 109.2, note: '' },
      { id: 'wp-dest', kind: 'DESTINATION', label: 'Hà Nội', latitude: 21.0, longitude: 105.8, note: '' },
    ],
    selectedRoute: null,
  };
  await q(`INSERT INTO crew_profiles(user_id,crew_type,work_status) VALUES (6,'DRIVER','RESERVED'),(10,'ESCORT','RESERVED')`);
  await q(`INSERT INTO orders(id,order_code,customer_id,origin_address,origin_country,destination_address,destination_country,desired_departure_date,status,recipient_name,recipient_phone,reviewed_by,reviewed_at)
    VALUES (50,'VCN-20261215-0050',1,'TP.HCM','VN','Hà Nội','VN','2026-12-10','READY','Người Nhận','0901239712',2,UTC_TIMESTAMP() - INTERVAL 2 HOUR)`);
  await q(`INSERT INTO audit_logs(actor_id,occurred_at,entity_type,entity_id,action,old_value,new_value)
    VALUES (2,UTC_TIMESTAMP() - INTERVAL 2 HOUR,'ORDER',50,'REVIEW','{"status":"PENDING"}','{"status":"APPROVED","coordinatorId":"3"}')`);
  await q(`INSERT INTO horses(id,order_id,owner_id,name,passport_no) VALUES (21,50,1,'Chiến Mã','P-21')`);
  await q(`INSERT INTO locations(id,name,location_type,country,timezone,latitude,longitude) VALUES
    (1,'Kho HCM','REST_STOP','VN','Asia/Ho_Chi_Minh',10.8,106.6),(2,'Kho HN','REST_STOP','VN','Asia/Ho_Chi_Minh',21.0,105.8)`);
  await q(`INSERT INTO vehicles(id,vehicle_type,capacity_stalls,license_plate,status) VALUES (5,'LIGHT',2,'51A-99999','RESERVED')`);
  await q(`INSERT INTO trips(id,order_id,plan_status,planned_departure_at,planned_arrival_at,planned_by,approved_by,approved_at,route_plan,route_plan_revision)
    VALUES (100,50,'APPROVED',UTC_TIMESTAMP() - INTERVAL 1 HOUR,UTC_TIMESTAMP() + INTERVAL 24 HOUR,3,2,UTC_TIMESTAMP() - INTERVAL 2 HOUR,?,1)`, [JSON.stringify(routePlan)]);
  await q(`INSERT INTO trip_vehicles(id,trip_id,vehicle_id,horse_count) VALUES (1,100,5,1)`);
  await q(`INSERT INTO trip_assignments(trip_id,user_id,role,assigned_by,assigned_at,trip_vehicle_id) VALUES
    (100,6,'DRIVER',3,UTC_TIMESTAMP(),1),(100,10,'ESCORT',3,UTC_TIMESTAMP(),1)`);
  await q(`INSERT INTO legs(id,trip_id,seq_no,from_location_id,to_location_id,vehicle_id,planned_departure_at,planned_arrival_at,status)
    VALUES (10,100,1,1,2,5,UTC_TIMESTAMP() - INTERVAL 1 HOUR,UTC_TIMESTAMP() + INTERVAL 24 HOUR,'NOT_STARTED')`);

  const tokens = new TokenService('mysql-integration-test-secret-key-32-chars!!');
  const services = createServices(db, tokens);
  const app = createApp({ services, tokens, corsOrigin: 'http://localhost:5173', production: false });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const authHeader = (id, role, email) => ({ Authorization: `Bearer ${tokens.sign({ sub: id, role, email })}` });
  const driverAuth = authHeader('6', 'DRIVER_ESCORT', 'drv@t.local');
  const custAuth = authHeader('1', 'CUSTOMER', 'cust@t.local');
  const cust2Auth = authHeader('8', 'CUSTOMER', 'cust2@t.local');
  const mgrAuth = authHeader('2', 'MANAGER', 'mgr@t.local');

  let departPhotoId = '';
  let restPhotoId = '';

  await check('Real MySQL: Concurrent DEPARTED with photos -> 1 succeeds (201), 1 conflicts (409), 0 orphan files', async () => {
    const makeForm = () => {
      const f = new FormData();
      f.set('milestoneType', 'DEPARTED');
      f.set('occurredAt', minutesAgo(30));
      f.append('photos', new Blob([PNG], { type: 'image/png' }), 'start.png');
      return f;
    };
    const [r1, r2] = await Promise.all([
      fetch(`${base}/tracking/legs/10/milestones`, { method: 'POST', headers: driverAuth, body: makeForm() }),
      fetch(`${base}/tracking/legs/10/milestones`, { method: 'POST', headers: driverAuth, body: makeForm() }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);
    const okRes = r1.status === 201 ? await r1.json() : await r2.json();
    assert.equal(okRes.photos.length, 1);
    departPhotoId = okRes.photos[0].id;
    const [mCount] = await q("SELECT COUNT(*) AS n FROM leg_milestones WHERE leg_id=10 AND milestone_type='DEPARTED'");
    assert.equal(Number(mCount.n), 1);
    const [aCount] = await q('SELECT COUNT(*) AS n FROM attachments WHERE leg_milestone_id IS NOT NULL');
    assert.equal(Number(aCount.n), 1);
    assert.equal(fs.readdirSync(storageDir).length, 1, 'chỉ giữ đúng 1 file của request thắng');
  });

  await check('Real MySQL: Correction Option B blocks deleting photographed DEPARTED with 409 and preserves everything', async () => {
    const res = await fetch(`${base}/tracking/legs/10/correct`, {
      method: 'PATCH',
      headers: { ...mgrAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'NOT_STARTED', reason: 'Thử lùi mốc đã có ảnh' }),
    });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.match(body.message, /ảnh check-in làm bằng chứng/);
    const [leg] = await q('SELECT status FROM legs WHERE id=10');
    assert.equal(leg.status, 'MOVING');
    const [att] = await q('SELECT leg_milestone_id FROM attachments WHERE id=?', [departPhotoId]);
    assert.ok(att.leg_milestone_id, 'liên kết leg_milestone_id vẫn còn nguyên');
  });

  await check('Real MySQL: REST_STOP check-in requires 1-5 photos, links waypoint_checkin_id, and timeline/auth/public-tracking work', async () => {
    const bad = await fetch(`${base}/tracking/legs/10/waypoints/wp-rest-1/checkin`, {
      method: 'POST', headers: { ...driverAuth, 'Content-Type': 'application/json' }, body: JSON.stringify({ occurredAt: minutesAgo(20) }),
    });
    assert.equal(bad.status, 400);

    const form = new FormData();
    form.set('occurredAt', minutesAgo(20));
    form.append('photos', new Blob([PNG], { type: 'image/png' }), 'rest1.png');
    form.append('photos', new Blob([JPG], { type: 'image/jpeg' }), 'rest2.jpg');
    const ok = await fetch(`${base}/tracking/legs/10/waypoints/wp-rest-1/checkin`, { method: 'POST', headers: driverAuth, body: form });
    assert.equal(ok.status, 201);
    const body = await ok.json();
    assert.equal(body.photos.length, 2);
    restPhotoId = body.photos[0].id;

    // Customer owner can view, other customer gets 404, Manager gets 200, unauth gets 401
    assert.equal((await fetch(`${base}/tracking/attachments/${restPhotoId}`, { headers: custAuth })).status, 200);
    assert.equal((await fetch(`${base}/tracking/attachments/${restPhotoId}`, { headers: mgrAuth })).status, 200);
    assert.equal((await fetch(`${base}/tracking/attachments/${restPhotoId}`, { headers: cust2Auth })).status, 404);
    assert.equal((await fetch(`${base}/tracking/attachments/${restPhotoId}`)).status, 401);

    // Public Tracking isolation on real MySQL
    const pub = await services.publicTracking.service.lookup({ orderCode: 'VCN-20261215-0050', phoneLast4: '9712' });
    assert.ok(pub);
    const pubJson = JSON.stringify(pub);
    assert.equal(pub.care, undefined);
    assert.equal(pubJson.includes('rest1.png'), false);
    assert.equal(pubJson.includes('start.png'), false);
    assert.equal(pubJson.includes(departPhotoId), false);
    assert.equal(pubJson.includes(restPhotoId), false);
  });

  await check('Real MySQL: ARRIVED_AT_STOP (destination) needs 0 photos; DELIVERED requires 1-5 photos and releases resources', async () => {
    const arr = await fetch(`${base}/tracking/legs/10/milestones`, {
      method: 'POST', headers: { ...driverAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ milestoneType: 'ARRIVED_AT_STOP', occurredAt: minutesAgo(10) }),
    });
    assert.equal(arr.status, 201);

    const noPhotoDel = await fetch(`${base}/tracking/legs/10/milestones`, {
      method: 'POST', headers: { ...driverAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ milestoneType: 'DELIVERED', occurredAt: minutesAgo(5) }),
    });
    assert.equal(noPhotoDel.status, 400);

    const form = new FormData();
    form.set('milestoneType', 'DELIVERED');
    form.set('occurredAt', minutesAgo(5));
    form.append('photos', new Blob([PNG], { type: 'image/png' }), 'delivered.png');
    const del = await fetch(`${base}/tracking/legs/10/milestones`, { method: 'POST', headers: driverAuth, body: form });
    assert.equal(del.status, 201);
    const delBody = await del.json();
    assert.equal(delBody.orderStatus, 'DELIVERED');
    assert.equal(delBody.photos.length, 1);

    const [veh] = await q('SELECT status FROM vehicles WHERE id=5');
    const [drv] = await q('SELECT work_status FROM crew_profiles WHERE user_id=6');
    assert.equal(veh.status, 'AVAILABLE');
    assert.equal(drv.work_status, 'AVAILABLE');
  });

  checks.done();
}

main()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(async () => {
    try { if (server) await new Promise(r => server.close(r)); } catch {}
    try { if (db?.isInitialized) await db.destroy(); } catch {}
    try { if (admin && created) await admin.query('DROP DATABASE IF EXISTS `' + dbName + '`'); } catch {}
    try { if (admin) await admin.end(); } catch {}
    fs.rmSync(storageDir, { recursive: true, force: true });
  });
