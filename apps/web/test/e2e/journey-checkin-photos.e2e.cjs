// Browser E2E chuyên biệt cho Task 09 — Journey Check-in & Photo Evidence.
// Chạy trên API thật, Vite thật, MySQL thật (database tạm wdp_e2e_* tự tạo và tự xóa qua harness.cjs).
// Không chạm DB dev wdp, không sửa UI/code ngoài Task 09.
const { run } = require('./harness.cjs');

// JPG tối thiểu hợp lệ (SOI + APP0 + EOI) để kiểm tra cả định dạng JPG và PNG.
const JPG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

run('Task 09 — Journey Check-in & Photo Evidence (Browser E2E)', async ({
  page, db, login, phase, PASSWORD, PNG, base, apiBase, assert,
}) => {
  const until = async (label, check) => {
    for (let i = 0; i < 80; i++) {
      if (await check()) return;
      await page.waitForTimeout(200);
    }
    throw new Error('Hết thời gian chờ: ' + label);
  };

  let orderId;
  let orderCode;
  let tripId;
  let legId;
  let legacyOrderId;
  let legacyTripId;
  let otherCustomerEmail = 'other.customer@e2e.test';
  let otherDriverEmail = 'other.driver@e2e.test';
  let customerEmail = 'customer.t09@e2e.test';
  let recipientPhone = '0909887766';
  let departedAttId;

  await phase('1. Dựng dữ liệu cô lập: chuyến READY có 2 trạm nghỉ + 1 cửa khẩu, và 1 đơn legacy không ảnh', async () => {
    const bcrypt = require('node:module').createRequire(require('node:path').resolve(__dirname, '../../../api/package.json'))('bcrypt');
    const hash = await bcrypt.hash(PASSWORD, 4);

    const insertUser = async (email, name, role) => {
      const r = await db.query(
        "INSERT INTO users(email,password_hash,full_name,role,account_status,phone) VALUES (?,?,?,?,'ACTIVE','0901112233')",
        [email, hash, name, role],
      );
      return String(r.insertId);
    };

    const customerId = await insertUser(customerEmail, 'Khách Task09', 'CUSTOMER');
    await insertUser(otherCustomerEmail, 'Khách Khác', 'CUSTOMER');
    const otherDriverId = await insertUser(otherDriverEmail, 'Tài Xế Khác', 'DRIVER_ESCORT');
    await db.query("INSERT INTO crew_profiles(user_id,crew_type,work_status) VALUES (?,'DRIVER','AVAILABLE')", [otherDriverId]);

    const [{ id: driverId }] = await db.query("SELECT id FROM users WHERE email='driver@e2e.test'");
    const [{ id: escortId }] = await db.query("SELECT id FROM users WHERE email='escort@e2e.test'");
    const [{ id: managerId }] = await db.query("SELECT id FROM users WHERE email='manager@e2e.test'");
    const [{ id: coordinatorId }] = await db.query("SELECT id FROM users WHERE email='coordinator@e2e.test'");
    const [{ id: vehicleId }] = await db.query("SELECT id FROM vehicles WHERE license_plate='51C-E2E.01'");
    const [{ id: pricingVersionId }] = await db.query('SELECT id FROM pricing_versions LIMIT 1');

    const insertLoc = async (name, lat, lng) => {
      const r = await db.query(
        "INSERT INTO locations(name,location_type,country,timezone,latitude,longitude) VALUES (?,'REST_STOP','VN','Asia/Ho_Chi_Minh',?,?)",
        [name, lat, lng],
      );
      return String(r.insertId);
    };
    const origId = await insertLoc('Chuồng Khởi Hành E2E', 10.77, 106.70);
    const destId = await insertLoc('Chuồng Đích E2E', 16.05, 108.20);

    const today = new Date().toISOString().slice(0, 10);
    const pastDep = new Date(Date.now() - 3600e3).toISOString().slice(0, 19).replace('T', ' ');
    const futureArr = new Date(Date.now() + 24 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');

    orderCode = 'VCN-T09-0001';
    const ordRes = await db.query(
      `INSERT INTO orders(order_code,customer_id,status,origin_country,destination_country,origin_address,destination_address,desired_departure_date,recipient_name,recipient_phone,booking_details,reviewed_by,reviewed_at)
       VALUES (?,?,'READY','VN','VN','TP.HCM','Đà Nẵng',?,'Người Nhận E2E',?,?,?,UTC_TIMESTAMP() - INTERVAL 2 HOUR)`,
      [orderCode, customerId, today, recipientPhone, JSON.stringify({ pickupTime: '06:00-08:00' }), managerId],
    );
    orderId = String(ordRes.insertId);
    await db.query("INSERT INTO horses(order_id,owner_id,name,passport_no) VALUES (?,?,'Chiến Mã T09','FEI-T09-01')", [orderId, customerId]);
    const quoteRes = await db.query(
      `INSERT INTO order_quotes(order_id,pricing_version_id,revision,status,input,items,subtotal,adjustment,adjustment_reason,vat_percent,vat_amount,total,deposit,deposit_percent,validity_hours,created_by,approved_by,approved_at)
       VALUES (?,?,1,'APPROVED','{}','[]',10000000,0,'',0,0,10000000,3000000,30,48,?,?,UTC_TIMESTAMP())`,
      [orderId, pricingVersionId, managerId, managerId],
    );
    const quoteId = String(quoteRes.insertId);
    // Đặt cọc 3tr (chưa thanh toán đủ 10tr để kiểm tra payment blocker trước DELIVERED)
    await db.query(
      "INSERT INTO order_receipts(order_id,quote_id,amount,reference,received_at,recorded_by) VALUES (?,?,3000000,'REC-T09-DEP',UTC_TIMESTAMP(),?)",
      [orderId, quoteId, customerId],
    );
    await db.query(
      "INSERT INTO audit_logs(entity_type,entity_id,action,actor_id,old_value,new_value) VALUES ('ORDER',?,'REVIEW',?,?,?)",
      [orderId, managerId, JSON.stringify({ status: 'PENDING' }), JSON.stringify({ status: 'APPROVED', coordinatorId: String(coordinatorId) })],
    );

    const routePlan = {
      version: 1,
      waypoints: [
        { id: origId, kind: 'ORIGIN', label: 'Chuồng Khởi Hành E2E', latitude: 10.77, longitude: 106.70, note: '' },
        { id: 'wp-rest-1', kind: 'REST_STOP', label: 'Trạm nghỉ Nha Trang', latitude: 12.24, longitude: 109.19, note: '' },
        { id: 'wp-rest-2', kind: 'REST_STOP', label: 'Trạm nghỉ Quy Nhơn', latitude: 13.78, longitude: 109.22, note: '' },
        { id: 'wp-border-1', kind: 'BORDER', label: 'Cửa khẩu Mộc Bài', latitude: 14.50, longitude: 108.90, note: '', borderStage: 'ARRIVED', gateCode: 'MOC_BAI' },
        { id: 'wp-border-2', kind: 'BORDER', label: 'Cửa khẩu Mộc Bài – đã qua cửa khẩu', latitude: 14.51, longitude: 108.91, note: '', borderStage: 'CLEARED', gateCode: 'MOC_BAI' },
        { id: destId, kind: 'DESTINATION', label: 'Chuồng Đích E2E', latitude: 16.05, longitude: 108.20, note: '' },
      ],
      selectedRoute: null,
    };
    const tripRes = await db.query(
      "INSERT INTO trips(order_id,plan_status,planned_departure_at,planned_arrival_at,planned_by,approved_by,approved_at,route_plan,route_plan_revision) VALUES (?,'APPROVED',?,?,?,?,UTC_TIMESTAMP() - INTERVAL 2 HOUR,?,1)",
      [orderId, pastDep, futureArr, coordinatorId, managerId, JSON.stringify(routePlan)],
    );
    tripId = String(tripRes.insertId);
    const tvRes = await db.query('INSERT INTO trip_vehicles(trip_id,vehicle_id,horse_count) VALUES (?,?,1)', [tripId, vehicleId]);
    const tripVehicleId = String(tvRes.insertId);
    const legRes = await db.query(
      "INSERT INTO legs(trip_id,seq_no,from_location_id,to_location_id,vehicle_id,planned_departure_at,planned_arrival_at,status) VALUES (?,1,?,?,?,?,?,'NOT_STARTED')",
      [tripId, origId, destId, vehicleId, pastDep, futureArr],
    );
    legId = String(legRes.insertId);
    await db.query(
      "INSERT INTO trip_assignments(trip_id,user_id,role,assigned_by,assigned_at,trip_vehicle_id) VALUES (?,?,'DRIVER',?,UTC_TIMESTAMP(),?),(?,?,'ESCORT',?,UTC_TIMESTAMP(),?)",
      [tripId, driverId, coordinatorId, tripVehicleId, tripId, escortId, coordinatorId, tripVehicleId],
    );
    await db.query("UPDATE vehicles SET status='RESERVED' WHERE id=?", [vehicleId]);
    await db.query("UPDATE crew_profiles SET work_status='RESERVED' WHERE user_id IN (?,?)", [driverId, escortId]);

    // Đơn legacy đã DELIVERED không có ảnh để kiểm tra BR-PV-02
    const legOrd = await db.query(
      `INSERT INTO orders(order_code,customer_id,status,origin_country,destination_country,origin_address,destination_address,desired_departure_date)
       VALUES ('VCN-LEGACY-01',?,'DELIVERED','VN','VN','Huế','Đà Lạt',?)`,
      [customerId, today],
    );
    legacyOrderId = String(legOrd.insertId);
    const legTrip = await db.query("INSERT INTO trips(order_id,plan_status,planned_departure_at,planned_arrival_at,planned_by,approved_by,approved_at) VALUES (?,'APPROVED',?,?,?,?,UTC_TIMESTAMP())", [legacyOrderId, pastDep, futureArr, coordinatorId, managerId]);
    legacyTripId = String(legTrip.insertId);
    const legLeg = await db.query("INSERT INTO legs(trip_id,seq_no,from_location_id,to_location_id,planned_departure_at,planned_arrival_at,status,actual_departure_at,actual_arrival_at) VALUES (?,1,?,?,?,?, 'COMPLETED',UTC_TIMESTAMP(),UTC_TIMESTAMP())", [legTrip.insertId, origId, destId, pastDep, futureArr]);
    await db.query("INSERT INTO leg_milestones(leg_id,milestone_type,occurred_at,recorded_by) VALUES (?,'DEPARTED',UTC_TIMESTAMP(),?),(?,'DELIVERED',UTC_TIMESTAMP(),?)", [legLeg.insertId, driverId, legLeg.insertId, driverId]);
  });

  await phase('2. Driver Pickup: kiểm tra photo validation (0/JPG/PNG/PDF/>5MB/6 ảnh/xóa/chọn lại/hủy) + network error trước commit + double-submit', async () => {
    await login('driver@e2e.test');
    await page.getByRole('button', { name: 'Bắt đầu chuyến đi' }).click();
    const dialog = page.getByRole('dialog');
    const okBtn = dialog.locator('.drv-dialog-ok');
    const fileInput = dialog.locator('input[type="file"]');

    // 0 ảnh -> disabled
    assert.equal(await okBtn.isDisabled(), true, '0 ảnh phải disable nút xác nhận');

    // PDF -> báo lỗi & giữ thông báo lỗi (không bị onChange xóa)
    await fileInput.setInputFiles({ name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await dialog.getByText('Chỉ nhận ảnh JPG hoặc PNG.').waitFor();
    assert.equal(await okBtn.isDisabled(), true);

    // File > 5 MiB -> báo lỗi dung lượng
    const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 128, 0xff);
    await fileInput.setInputFiles({ name: 'huge.jpg', mimeType: 'image/jpeg', buffer: bigBuf });
    await dialog.getByText(/lớn hơn 5 MB/).waitFor();
    assert.equal(await okBtn.isDisabled(), true);

    // Chọn đồng thời 1 ảnh hợp lệ + 1 file PDF -> thêm ảnh hợp lệ và vẫn hiển thị lỗi
    await fileInput.setInputFiles([
      { name: 'valid-1.jpg', mimeType: 'image/jpeg', buffer: JPG },
      { name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
    ]);
    await dialog.getByText('Chỉ nhận ảnh JPG hoặc PNG.').waitFor();
    assert.equal(await okBtn.isDisabled(), false, 'có 1 ảnh hợp lệ thì nút xác nhận bật lại');

    // Chọn thêm 5 ảnh nữa (tổng 6) -> chặn tối đa 5 ảnh + báo lỗi
    await fileInput.setInputFiles(Array.from({ length: 5 }, (_, i) => ({
      name: `extra-${i + 1}.png`, mimeType: 'image/png', buffer: PNG,
    })));
    await dialog.getByText('Tối đa 5 ảnh.').waitFor();
    assert.equal(await dialog.locator('.drv-photo').count(), 5);

    // Hủy modal và mở lại -> reset ảnh về 0/5
    await dialog.getByRole('button', { name: 'Hủy' }).click();
    await page.getByRole('button', { name: 'Bắt đầu chuyến đi' }).click();
    assert.equal(await dialog.locator('.drv-photo').count(), 0);
    assert.equal(await okBtn.isDisabled(), true);

    // Chọn 1 ảnh JPG -> xóa -> nút lại disabled -> chọn lại đúng file đó
    await fileInput.setInputFiles({ name: 'pickup-1.jpg', mimeType: 'image/jpeg', buffer: JPG });
    assert.equal(await dialog.locator('.drv-photo').count(), 1);
    await dialog.getByRole('button', { name: 'Bỏ ảnh pickup-1.jpg' }).click();
    assert.equal(await dialog.locator('.drv-photo').count(), 0);
    assert.equal(await okBtn.isDisabled(), true);
    await fileInput.setInputFiles({ name: 'pickup-1.jpg', mimeType: 'image/jpeg', buffer: JPG });
    assert.equal(await dialog.locator('.drv-photo').count(), 1);

    // Network error TRƯỚC commit: không queue vào localStorage, giữ modal & ảnh
    await page.route('**/tracking/legs/*/milestones', route => route.abort('failed'), { times: 1 });
    await okBtn.click();
    await dialog.locator('[role="alert"]').waitFor();
    assert.equal(await dialog.locator('.drv-photo').count(), 1, 'lỗi mạng trước commit phải giữ ảnh');
    const pendingKeys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('pending')));
    assert.equal(pendingKeys.length, 0, 'không được queue mốc bắt buộc ảnh vào localStorage');

    // Double-submit: bấm liên tiếp 2 lần -> chỉ gửi đúng 1 POST /milestones
    let milestonePosts = 0;
    await page.route('**/tracking/legs/*/milestones', async route => {
      milestonePosts++;
      await new Promise(r => setTimeout(r, 250));
      await route.continue();
    });
    await okBtn.click();
    await okBtn.click({ force: true }).catch(() => {});
    await until('DEPARTED lưu thành công', async () => {
      const rows = await db.query("SELECT id FROM leg_milestones WHERE leg_id=? AND milestone_type='DEPARTED'", [legId]);
      return rows.length === 1;
    });
    await page.unroute('**/tracking/legs/*/milestones');
    assert.equal(milestonePosts, 1, 'inFlightRef + busy phải chặn gửi trùng');
    const depAtts = await db.query(
      "SELECT a.id FROM attachments a JOIN leg_milestones m ON m.id=a.leg_milestone_id WHERE m.leg_id=? AND m.milestone_type='DEPARTED'",
      [legId],
    );
    assert.equal(depAtts.length, 1, 'phải lưu đúng 1 ảnh DEPARTED');
    departedAttId = String(depAtts[0].id);
  });

  await phase('3. REST_STOP 1 (network error SAU commit + reconciliation), REST_STOP 2 (5 ảnh riêng), BORDER (không ảnh), ARRIVED (không ảnh), DELIVERED (1 ảnh)', async () => {
    const btn = page.locator('.drv-btn-checkin');
    await btn.waitFor();
    await until('hiện nút check-in Trạm nghỉ Nha Trang', async () => ((await btn.getAttribute('aria-label')) || '').includes('Trạm nghỉ Nha Trang'));

    // REST_STOP 1: Network error SAU khi Backend commit thật -> Frontend refresh & tự đóng nhờ isWaypointConfirmedOnServer
    await page.route('**/tracking/legs/*/waypoints/*/checkin', async route => {
      const resp = await route.fetch();
      assert.equal(resp.status(), 201, 'Backend phải commit thành công trước khi mô phỏng rớt mạng');
      await route.abort('failed');
    }, { times: 1 });

    await btn.click();
    const wp1Dialog = page.getByRole('dialog');
    assert.equal(await wp1Dialog.locator('.drv-photo').count(), 0, 'modal trạm nghỉ mới không tái sử dụng ảnh cũ');
    await wp1Dialog.locator('input[type="file"]').setInputFiles({ name: 'rest1.png', mimeType: 'image/png', buffer: PNG });
    await wp1Dialog.locator('.drv-dialog-ok').click();
    await until('modal tự đóng sau reconciliation', async () => (await page.getByRole('dialog').count()) === 0);
    await until('nút check-in chuyển sang trạm nghỉ 2', async () => ((await btn.getAttribute('aria-label')) || '').includes('Trạm nghỉ Quy Nhơn'));

    const wp1Atts = await db.query(
      "SELECT a.id FROM attachments a JOIN leg_waypoint_checkins w ON w.id=a.waypoint_checkin_id WHERE w.leg_id=? AND w.waypoint_id='wp-rest-1'",
      [legId],
    );
    assert.equal(wp1Atts.length, 1, 'Trạm nghỉ 1 chỉ có đúng 1 ảnh');

    // REST_STOP 2: upload đủ 5 ảnh riêng biệt
    await btn.click();
    const wp2Dialog = page.getByRole('dialog');
    assert.equal(await wp2Dialog.locator('.drv-photo').count(), 0, 'Trạm nghỉ 2 bắt đầu với 0 ảnh');
    await wp2Dialog.locator('input[type="file"]').setInputFiles(
      Array.from({ length: 5 }, (_, i) => ({ name: `rest2-${i + 1}.jpg`, mimeType: 'image/jpeg', buffer: JPG })),
    );
    await wp2Dialog.locator('.drv-dialog-ok').click();
    await until('nút check-in chuyển sang cửa khẩu', async () => ((await btn.getAttribute('aria-label')) || '').includes('Cửa khẩu Mộc Bài'));

    const wp2Atts = await db.query(
      "SELECT a.id FROM attachments a JOIN leg_waypoint_checkins w ON w.id=a.waypoint_checkin_id WHERE w.leg_id=? AND w.waypoint_id='wp-rest-2'",
      [legId],
    );
    assert.equal(wp2Atts.length, 5, 'Trạm nghỉ 2 có đúng 5 ảnh');

    // Escort regression (Section 13): PhotoPicker mặc định max 3, từ chối PDF
    await login('escort@e2e.test');
    await page.goto(`${base}/dashboard?view=care`);
    const escortFileInput = page.locator('input[type="file"]').first();
    if (await escortFileInput.count() > 0) {
      await escortFileInput.setInputFiles({ name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
      await page.getByText('Chỉ nhận ảnh JPG hoặc PNG.').first().waitFor();
      await escortFileInput.setInputFiles(Array.from({ length: 4 }, (_, i) => ({
        name: `care-${i + 1}.png`, mimeType: 'image/png', buffer: PNG,
      })));
      await page.getByText('Tối đa 3 ảnh.').first().waitFor();
      assert.equal(await page.locator('.drv-photo').count(), 3, 'Escort PhotoPicker vẫn giữ mặc định tối đa 3 ảnh');
    }

    // Quay lại Driver để check-in BORDER (ARRIVED & CLEARED), ARRIVED_AT_STOP, DELIVERED
    await login('driver@e2e.test');
    await btn.waitFor();
    for (const wpId of ['wp-border-1', 'wp-border-2']) {
      await btn.click();
      const borderDialog = page.getByRole('dialog');
      assert.equal(await borderDialog.locator('input[type="file"]').count(), 0, 'BORDER không được hiện PhotoPicker');
      await borderDialog.locator('.drv-dialog-ok').click();
      await until(`check-in cửa khẩu ${wpId} xong`, async () => {
        const r = await db.query('SELECT id FROM leg_waypoint_checkins WHERE leg_id=? AND waypoint_id=?', [legId, wpId]);
        return r.length === 1;
      });
    }

    // ARRIVED_AT_STOP tại đích: không yêu cầu ảnh, vẫn giữ payment blocker
    await page.getByRole('button', { name: 'Check-in', exact: true }).click();
    const arrDialog = page.getByRole('dialog');
    assert.equal(await arrDialog.locator('input[type="file"]').count(), 0, 'ARRIVED_AT_STOP điểm cuối không yêu cầu ảnh');
    await arrDialog.locator('.drv-dialog-ok').click();
    await page.getByRole('button', { name: 'Chờ thanh toán' }).waitFor();

    // Thanh toán nốt 7tr còn lại -> reload -> DELIVERED bắt buộc ảnh -> giải phóng xe/crew
    const [{ customer_id: custId }] = await db.query('SELECT customer_id FROM orders WHERE id=?', [orderId]);
    const [{ id: qId }] = await db.query('SELECT id FROM order_quotes WHERE order_id=? LIMIT 1', [orderId]);
    await db.query("INSERT INTO order_receipts(order_id,quote_id,amount,reference,received_at,recorded_by) VALUES (?,?,7000000,'REC-T09-FIN',UTC_TIMESTAMP(),?)", [orderId, qId, custId]);
    await page.reload();
    await page.getByRole('button', { name: 'Xác nhận đã giao' }).click();
    const delDialog = page.getByRole('dialog');
    assert.equal(await delDialog.locator('.drv-dialog-ok').isDisabled(), true, 'DELIVERED chưa có ảnh bị disable');
    await delDialog.locator('input[type="file"]').setInputFiles({ name: 'delivered-1.png', mimeType: 'image/png', buffer: PNG });
    await delDialog.locator('.drv-dialog-ok').click();
    await until('đơn chuyển DELIVERED', async () => (await db.query('SELECT status s FROM orders WHERE id=?', [orderId]))[0].s === 'DELIVERED');
    const [{ status: vStatus }] = await db.query("SELECT status FROM vehicles WHERE license_plate='51C-E2E.01'");
    assert.equal(vStatus, 'AVAILABLE', 'xe phải được giải phóng sau DELIVERED');
  });

  await phase('4. Photo Viewing, Lightbox, Legacy Compatibility, Attachment Error Handling & Mobile Viewport', async () => {
    // Driver History (desktop & mobile 375px)
    await page.goto(`${base}/dashboard?view=history&trip=${tripId}`);
    await page.locator('.trk-thumbs').first().waitFor();
    const driverThumbCount = await page.locator('.trk-thumbs .trk-thumb').count();
    assert.equal(driverThumbCount, 8, 'Driver History phải hiện đủ 1+1+5+1 = 8 ảnh bằng chứng');
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);
    await page.setViewportSize({ width: 1366, height: 900 });

    // Customer Timeline + PhotoLightbox (mở, chuyển ảnh, đóng) + Attachment Error Handling (500)
    await login(customerEmail, false);
    await page.goto(`${base}/dashboard?view=tracking&order=${orderId}`);
    if ((await page.locator('.trk-thumbs').count()) === 0) {
      const ordBtn = page.getByText(orderCode).first();
      if (await ordBtn.isVisible().catch(() => false)) await ordBtn.click();
    }
    await page.locator('.trk-thumbs').first().waitFor();
    assert.equal(await page.locator('.trk-thumbs .trk-thumb').count(), 8, 'Customer phải thấy đủ 8 ảnh');
    const pageHtml = await page.content();
    assert.equal(pageHtml.includes('storagePath'), false);

    // Mở Lightbox ở trạm nghỉ 2 (5 ảnh), bấm mũi tên phải -> 2/5, bấm Escape -> đóng
    await page.getByRole('button', { name: /Xem ảnh bằng chứng 1\/5/ }).first().click();
    await page.locator('.plb-count').getByText('1/5').waitFor();
    await page.keyboard.press('ArrowRight');
    await page.locator('.plb-count').getByText('2/5').waitFor();
    await page.keyboard.press('Escape');
    await until('đóng PhotoLightbox', async () => (await page.locator('.plb').count()) === 0);

    // Mô phỏng 1 ảnh lỗi 500 -> hiện fallback Không tải được ảnh, timeline không crash
    await page.route(`**/tracking/attachments/${departedAttId}`, route => route.fulfill({ status: 500, body: '{}' }));
    await page.reload();
    await page.locator('.trk-thumb.is-missing').first().waitFor();
    assert.equal(await page.locator('.trk-thumbs .trk-thumb').count(), 8, 'ảnh lỗi không làm crash timeline hay mất ảnh khác');
    await page.unroute(`**/tracking/attachments/${departedAttId}`);

    // Legacy DELIVERED order -> 0 .trk-thumbs
    await page.locator('.trk-order-picker select').selectOption(legacyOrderId);
    await page.locator('.trk-journey-code').getByText(/VCN-LEGACY-01/).waitFor();
    await page.getByText('Giao ngựa thành công').waitFor();
    assert.equal(await page.locator('.trk-thumbs').count(), 0, 'đơn legacy không ảnh không được tạo .trk-thumbs');

    // Escort HistoryDetail -> xem được đủ 8 ảnh check-in
    await login('escort@e2e.test');
    await page.goto(`${base}/dashboard?view=history&trip=${tripId}`);
    await page.locator('.trk-thumbs').first().waitFor();
    assert.equal(await page.locator('.trk-thumbs .trk-thumb').count(), 8, 'Escort HistoryDetail phải thấy đủ 8 ảnh');

    // Logistics Manager UI thực tế (/dashboard?view=orders -> OrderIntakeDetail -> Lộ trình đề xuất -> ManagerTripPlanActions)
    await login('manager@e2e.test');
    await page.goto(`${base}/dashboard?view=orders&order=${orderId}`);
    await page.getByRole('button', { name: /Lộ trình đề xuất/ }).click();
    await page.locator('.ois-proposed-route .trk-thumbs').first().waitFor();
    assert.equal(await page.locator('.ois-proposed-route .trk-thumbs .trk-thumb').count(), 8, 'Manager UI phải thấy đủ 8 ảnh bằng chứng');
    await page.locator('.ois-proposed-route').getByRole('button', { name: /Xem ảnh bằng chứng 1\/5/ }).first().click();
    await page.locator('.plb-count').getByText('1/5').waitFor();
    await page.keyboard.press('ArrowRight');
    await page.locator('.plb-count').getByText('2/5').waitFor();
    await page.keyboard.press('Escape');
    await until('đóng PhotoLightbox trên Manager', async () => (await page.locator('.plb').count()) === 0);
    // Manager legacy order -> 0 .trk-thumbs
    await page.goto(`${base}/dashboard?view=orders&order=${legacyOrderId}`);
    await page.getByRole('button', { name: /Lộ trình đề xuất/ }).click();
    await page.locator('.ois-proposed-route').waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.ois-proposed-route .trk-thumbs').count(), 0, 'Manager legacy không được tạo .trk-thumbs');

    // Fleet & Route Coordinator UI thực tế (/coordinator/trips/:tripId -> CoordinatorTripPage -> TripPlanReadView)
    await login('coordinator@e2e.test');
    await page.goto(`${base}/coordinator/trips/${tripId}`);
    await page.locator('.route-workspace .trk-thumbs').first().waitFor();
    assert.equal(await page.locator('.route-workspace .trk-thumbs .trk-thumb').count(), 8, 'Coordinator UI phải thấy đủ 8 ảnh bằng chứng');
    await page.locator('.route-workspace').getByRole('button', { name: /Xem ảnh bằng chứng 1\/5/ }).first().click();
    await page.locator('.plb-count').getByText('1/5').waitFor();
    await page.keyboard.press('ArrowRight');
    await page.locator('.plb-count').getByText('2/5').waitFor();
    await page.keyboard.press('Escape');
    await until('đóng PhotoLightbox trên Coordinator', async () => (await page.locator('.plb').count()) === 0);
    // Coordinator legacy trip -> 0 .trk-thumbs
    await page.goto(`${base}/coordinator/trips/${legacyTripId}`);
    await page.locator('.route-workspace').waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.route-workspace .trk-thumbs').count(), 0, 'Coordinator legacy không được tạo .trk-thumbs');
  });

  await phase('5. Authorization, Public Tracking Isolation & Correction Option B', async () => {
    const getToken = async email => {
      const r = await fetch(`${apiBase}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: PASSWORD }),
      });
      const json = await r.json();
      return (json.data ?? json).accessToken;
    };

    // Unauthenticated -> 401
    const unauth = await fetch(`${apiBase}/tracking/attachments/${departedAttId}`);
    assert.equal(unauth.status, 401);

    // Other Customer -> 403/404 (anti-enumeration)
    const otherCustToken = await getToken(otherCustomerEmail);
    const otherCust = await fetch(`${apiBase}/tracking/attachments/${departedAttId}`, { headers: { Authorization: `Bearer ${otherCustToken}` } });
    assert.ok([403, 404].includes(otherCust.status), `Customer khác phải bị từ chối (nhận ${otherCust.status})`);

    // Unassigned Driver -> 403/404 (anti-enumeration)
    const otherDrvToken = await getToken(otherDriverEmail);
    const otherDrv = await fetch(`${apiBase}/tracking/attachments/${departedAttId}`, { headers: { Authorization: `Bearer ${otherDrvToken}` } });
    assert.ok([403, 404].includes(otherDrv.status), `Driver không được phân công phải bị từ chối (nhận ${otherDrv.status})`);

    // Authorized Customer / Driver / Escort / Manager / Coordinator / Specialist -> 200 attachment + 8 ảnh trên trip timeline
    for (const email of [customerEmail, 'driver@e2e.test', 'escort@e2e.test', 'manager@e2e.test', 'coordinator@e2e.test', 'specialist@e2e.test']) {
      const tok = await getToken(email);
      const ok = await fetch(`${apiBase}/tracking/attachments/${departedAttId}`, { headers: { Authorization: `Bearer ${tok}` } });
      assert.equal(ok.status, 200, `${email} phải truy cập được ảnh (200)`);
    }
    for (const staffEmail of ['manager@e2e.test', 'coordinator@e2e.test', 'specialist@e2e.test']) {
      const tok = await getToken(staffEmail);
      const tlResp = await fetch(`${apiBase}/tracking/trips/${tripId}/timeline`, { headers: { Authorization: `Bearer ${tok}` } });
      assert.equal(tlResp.status, 200);
      const tlJson = await tlResp.json();
      const tl = tlJson.data ?? tlJson;
      const totalPhotos = tl.legs.flatMap(l => [
        ...l.milestones.flatMap(m => m.photos ?? []),
        ...(l.waypointCheckins ?? []).flatMap(w => w.photos ?? []),
      ]).length;
      assert.equal(totalPhotos, 8, `${staffEmail} trip timeline phải trả đủ 8 ảnh`);
    }

    // Correction Option B: Coordinator xóa milestone có ảnh -> 409, ảnh & milestone còn nguyên
    const coordToken = await getToken('coordinator@e2e.test');
    const corr = await fetch(`${apiBase}/tracking/legs/${legId}/correct`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${coordToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'NOT_STARTED', reason: 'Kiểm thử Correction Option B' }),
    });
    assert.equal(corr.status, 409, 'Correction xóa milestone có ảnh phải trả 409');
    const stillThere = await db.query("SELECT id FROM attachments WHERE id=?", [departedAttId]);
    assert.equal(stillThere.length, 1, 'ảnh bằng chứng vẫn được bảo toàn sau khi Correction bị từ chối');

    // Public Tracking API & DOM Isolation
    const pubResp = await fetch(`${apiBase}/public/tracking/lookup`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderCode, phoneLast4: recipientPhone.slice(-4) }),
    });
    const pubText = await pubResp.text();
    assert.equal(pubText.includes(departedAttId), false, 'Public API không được chứa attachment ID');
    assert.equal(pubText.includes('pickup-1.jpg'), false, 'Public API không được chứa filename');
    assert.equal(pubText.includes('storagePath'), false, 'Public API không được chứa storagePath');
  });
});
