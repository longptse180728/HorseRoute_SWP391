// Luồng nghiệp vụ trọn vẹn trên giao diện web thật, API thật, MySQL thật (database tạm):
// khách đăng ký và xác minh email → hồ sơ ngựa → đặt chuyến → quản lý yêu cầu bổ sung → khách sửa, gửi lại → quản lý tiếp nhận → chuyên viên duyệt giấy tờ → quản lý duyệt giá
// → khách đặt cọc → điều phối thêm xe, lập lộ trình, xe, tổ lái → quản lý duyệt và chuyển chuyến → tài xế chạy và giao ngựa.
// Thêm: chuyên viên thêm điểm dừng nghỉ, quản lý từ chối một đơn khác.
// Chạy: TEST_DB_HOST=127.0.0.1 TEST_DB_PORT=3306 TEST_DB_USER=root TEST_DB_PASSWORD=... pnpm --filter web test:e2e
// Trên Windows có Edge thay Chromium: thêm PLAYWRIGHT_CHANNEL=msedge.
const { run } = require('./harness.cjs');

run('Luồng E2E đặt chuyến đến giao ngựa', async ({ page, db, login, phase, PASSWORD, PNG, base, assert, outbox, mailCode }) => {
  const customer = 'khach@e2e.test';
  const departure = new Date(Date.now() + 10 * 86400e3);
  const ddmmyyyy = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const main = page.locator('main');
  const customerNav = () => page.getByRole('navigation', { name: 'Điều hướng khách hàng' });
  const toast = text => page.locator('.hr-message, .hr-notification').getByText(text).first();
  let orderId;
  // Chờ kết quả được ghi vào DB thay vì dựa vào cách giao diện báo (toast hay dòng báo trên trang).
  const until = async (label, check) => {
    for (let i = 0; i < 100; i++) { if (await check()) return; await page.waitForTimeout(200); }
    throw new Error('Hết thời gian chờ: ' + label);
  };

  await phase('Khách đăng ký tài khoản (có kiểm tra mật khẩu nhập lại) và xác minh email bằng mã 6 số', async () => {
    await page.goto(base + '/register');
    await page.getByLabel('Họ và tên').fill('Khách Hàng E2E');
    await page.getByLabel('Email').fill(customer);
    await page.getByLabel('Số điện thoại').fill('0912345678');
    await page.getByLabel('Địa chỉ').fill('12 Nguyễn Huệ, Quận 1, TP.HCM');
    await page.getByLabel('Mật khẩu', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Nhập lại mật khẩu').fill(PASSWORD + 'x');
    await page.getByRole('button', { name: 'Tạo tài khoản' }).click();
    await page.getByText('Mật khẩu nhập lại chưa khớp.').waitFor();
    await page.getByLabel('Nhập lại mật khẩu').fill(PASSWORD);
    await page.getByText('Tôi đồng ý với điều khoản sử dụng').click();
    await page.getByRole('button', { name: 'Tạo tài khoản' }).click();
    const verify = page.getByRole('dialog').filter({ hasText: 'Xác minh email' });
    await verify.getByText(`Đã gửi mã gồm 6 số tới ${customer}`).waitFor();
    assert.equal((await db.query('SELECT account_status s FROM users WHERE email=?', [customer]))[0].s, 'PENDING');
    const code = mailCode(customer);
    assert.match(code, /^\d{6}$/, 'email xác minh có mã');
    await verify.getByLabel('Mã xác minh').fill(code === '000000' ? '111111' : '000000');
    await verify.getByRole('button', { name: 'Xác minh', exact: true }).click();
    await verify.getByText('Mã không đúng.').first().waitFor();
    await verify.getByLabel('Mã xác minh').fill(code);
    await verify.getByRole('button', { name: 'Xác minh', exact: true }).click();
    await page.waitForURL(/\/dashboard/);
    await page.getByText('Khách Hàng E2E').first().waitFor();
    assert.equal((await db.query('SELECT account_status s FROM users WHERE email=?', [customer]))[0].s, 'ACTIVE');
  });

  await phase('Khách quên mật khẩu: nhận mã qua email, đặt mật khẩu mới, đăng nhập bằng mật khẩu mới', async () => {
    const sent = outbox.length;
    await page.goto(base + '/brand/horse-transport-logo.png');
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.goto(base + '/login');
    await page.getByRole('button', { name: 'Quên mật khẩu?' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Email').fill(customer);
    await dialog.getByRole('button', { name: 'Gửi mã' }).click();
    await dialog.getByLabel('Mã xác nhận').waitFor();
    assert.equal(outbox.length, sent + 1);
    const temporary = PASSWORD + '-tam';
    await dialog.getByLabel('Mã xác nhận').fill(mailCode(customer));
    await dialog.getByLabel('Mật khẩu mới', { exact: true }).fill(temporary);
    await dialog.getByLabel('Nhập lại mật khẩu mới').fill(temporary);
    await dialog.getByRole('button', { name: 'Đặt mật khẩu mới' }).click();
    await page.getByText('Đã đặt lại mật khẩu.').first().waitFor();
    await page.getByLabel('Email').fill(customer);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(temporary);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.waitForURL(/\/dashboard/);
    // Đặt lại về mật khẩu chung để các chặng sau đăng nhập như cũ.
    await db.query('UPDATE users SET password_hash=(SELECT h FROM (SELECT password_hash h FROM users WHERE email=?) x) WHERE email=?', ['manager@e2e.test', customer]);
  });

  await phase('Khách tạo hồ sơ ngựa và tải đủ 3 giấy tờ', async () => {
    await customerNav().getByRole('button', { name: 'Hồ sơ ngựa' }).click();
    await page.getByRole('button', { name: 'Thêm ngựa mới' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('Ví dụ: Silver Moon').fill('Silver Moon');
    await dialog.getByPlaceholder('Ví dụ: VN-985211').fill('VN-985211');
    await dialog.getByPlaceholder('Chọn hoặc nhập giống ngựa').fill('Thoroughbred');
    await dialog.locator('input[type=date]').fill('2021-03-12');
    await dialog.getByPlaceholder('Ví dụ: Nâu đỏ').fill('Nâu đỏ');
    // Không có dấu * nhưng bước chọn ngựa khi đặt chuyến bắt buộc số hộ chiếu.
    await dialog.getByText('Số hộ chiếu (FEI / quốc gia)').locator('xpath=following::input[1]').fill('FEI-VN-1001');
    await dialog.getByLabel('Tải ảnh ngựa bên trái').setInputFiles({ name: 'silver-moon.png', mimeType: 'image/png', buffer: PNG });
    await dialog.getByRole('button', { name: /Giấy tờ & kiểm dịch/ }).click();
    const inputs = dialog.locator('input[type=file]:not([aria-label*="ảnh ngựa"])');
    assert.equal(await inputs.count(), 3);
    for (let i = 0; i < 3; i++) await inputs.nth(i).setInputFiles({ name: `giay-${i}.png`, mimeType: 'image/png', buffer: PNG });
    await dialog.getByRole('button', { name: 'Lưu hồ sơ' }).click();
    await toast('Đã lưu hồ sơ ngựa').waitFor();
    await main.getByText('Silver Moon').first().waitFor();
    const [{ n }] = await db.query("SELECT COUNT(*) n FROM customer_profile_files WHERE kind='DOCUMENT'");
    assert.equal(Number(n), 3, 'ba giấy tờ đã lưu');
  });

  await phase('Khách đặt chuyến 4 bước và gửi đơn chờ duyệt', async () => {
    await customerNav().getByRole('button', { name: 'Đặt chuyến', exact: true }).click();
    await main.locator('input[type=date]').first().fill(departure.toLocaleDateString('en-CA'));
    const selects = main.locator('select');
    const phones = main.getByPlaceholder('VD: +84 901 234 567');
    // Người gửi để trống tới khi bấm "Tôi là người gửi" (điền từ tài khoản; chưa có đơn cũ nên tỉnh, phường vẫn chọn tay).
    const senderName = main.getByLabel('Họ tên người gửi / Tên đơn vị *');
    assert.equal(await senderName.inputValue(), '', 'người gửi để trống lúc đầu');
    await main.getByRole('button', { name: 'Tôi là người gửi' }).click();
    await until('điền người gửi từ tài khoản', async () => (await senderName.inputValue()) !== '');
    await phones.nth(0).fill('0912345678');
    await selects.nth(0).selectOption({ label: 'Thành phố Hồ Chí Minh' });
    await selects.nth(1).selectOption({ index: 8 });
    await main.getByLabel('Tên trang trại / Địa chỉ cụ thể *').nth(0).fill('12 Nguyễn Huệ');
    await main.getByLabel('CCCD / MST / Hộ chiếu *').nth(0).fill('079204000001');
    await main.getByLabel('Họ tên người nhận / Tên trại đích *').fill('Trại Ngựa Đà Nẵng');
    await phones.nth(1).fill('0987654321');
    await selects.nth(2).selectOption({ label: 'Thành phố Đà Nẵng' });
    await selects.nth(3).selectOption({ index: 8 });
    await main.getByLabel('Tên trang trại / Địa chỉ cụ thể *').nth(1).fill('Trại ngựa Hòa Xuân');
    await main.getByLabel('CCCD / MST / Hộ chiếu *').nth(1).fill('048204000002');
    await main.getByRole('button', { name: /Tiếp tục/ }).first().click();
    await main.getByText('Silver Moon').first().click();
    await main.getByText(/Đã chọn\s*1\s*\/\s*1 ngựa/).waitFor();
    await main.getByRole('button', { name: /Tiếp tục: Dịch vụ/ }).click();
    await main.getByText('Bảo hiểm chuyến đi').waitFor();
    await main.getByText('Không mua bảo hiểm', { exact: true }).click();
    await main.getByText(/Khoảng 838 km/).waitFor();
    await main.getByRole('button', { name: /Tiếp tục: Xác nhận/ }).click();
    await main.getByRole('checkbox', { name: /Tôi đã đọc và đồng ý/ }).check();
    await main.getByRole('button', { name: 'Gửi đơn chờ duyệt' }).click();
    await page.waitForURL(/view=orders/);
    await main.getByText('Chờ duyệt', { exact: true }).first().waitFor();
    const [order] = await db.query("SELECT id,status FROM orders WHERE status='PENDING'");
    assert.ok(order, 'đơn đã ở trạng thái PENDING');
    orderId = String(order.id);
  });

  const orderCode = async () => (await db.query('SELECT order_code c FROM orders WHERE id=?', [orderId]))[0].c;
  const orderStatus = async () => (await db.query('SELECT status s FROM orders WHERE id=?', [orderId]))[0].s;
  const confirmDialog = async name => { const button = page.getByRole('dialog').getByRole('button', { name, exact: true }); await button.click(); };

  const askNote = 'Vui lòng ghi rõ giờ ngựa ăn trước khi lên xe.';
  await phase('Quản lý yêu cầu khách bổ sung; nội dung là bắt buộc', async () => {
    await login('manager@e2e.test');
    await page.getByRole('button', { name: new RegExp(await orderCode()) }).first().click();
    await page.getByRole('button', { name: 'Yêu cầu bổ sung', exact: true }).click();
    const ask = page.getByRole('dialog').filter({ hasText: 'Yêu cầu khách bổ sung' });
    const send = ask.getByRole('button', { name: 'Gửi yêu cầu bổ sung' });
    assert.equal(await send.isDisabled(), true, 'chưa nhập nội dung thì không gửi được');
    await ask.getByLabel(/Nội dung cần bổ sung/).fill(askNote);
    await send.click();
    await until('đơn cần bổ sung', async () => await orderStatus() === 'NEED_INFO');
    const [o] = await db.query('SELECT manager_note FROM orders WHERE id=?', [orderId]);
    assert.equal(o.manager_note, askNote);
  });

  await phase('Khách đọc yêu cầu, sửa đơn và gửi lại; thông tin đặt chuyến được giữ', async () => {
    await login(customer, false);
    await page.goto(`${base}/dashboard?view=orders&order=${orderId}`);
    await main.getByText(askNote).first().waitFor();
    await main.getByRole('button', { name: 'Chỉnh sửa và gửi duyệt' }).click();
    await main.getByLabel('Yêu cầu đặc biệt').fill('Ngựa ăn lúc 6 giờ sáng, trước khi lên xe 2 tiếng.');
    await main.getByRole('button', { name: 'Lưu và gửi duyệt' }).click();
    await until('đơn gửi lại', async () => await orderStatus() === 'PENDING');
    const [o] = await db.query('SELECT special_requirements s, booking_details b FROM orders WHERE id=?', [orderId]);
    assert.match(o.s, /6 giờ sáng/);
    const booking = typeof o.b === 'string' ? JSON.parse(o.b) : o.b;
    assert.ok(booking && Number(booking.distanceKm) > 0, 'giữ quãng đường và thông tin đặt chuyến sau khi sửa');
  });

  await phase('Quản lý tiếp nhận đơn, giao điều phối viên và thẩm định viên', async () => {
    await login('manager@e2e.test');
    await page.getByRole('button', { name: new RegExp(await orderCode()) }).first().click();
    await page.getByRole('button', { name: /Tiếp nhận phân công/ }).click();
    const accept = page.getByRole('button', { name: 'Tiếp nhận đơn', exact: true });
    await page.locator('.hr-select').filter({ hasText: /điều phối/i }).last().click();
    await page.locator('.hr-select-item-option').filter({ hasText: 'Điều Phối E2E' }).click();
    assert.equal(await accept.isDisabled(), true, 'chưa chọn thẩm định viên thì chưa tiếp nhận được');
    await page.locator('.hr-select').filter({ hasText: /thẩm định/i }).last().click();
    await page.locator('.hr-select-item-option').filter({ hasText: 'Chuyên Viên E2E' }).click();
    await accept.click();
    await toast('Đã tiếp nhận đơn').waitFor();
    assert.equal(await orderStatus(), 'APPROVED');
    const [{ n }] = await db.query('SELECT COUNT(*) n FROM documents d JOIN horses h ON h.id=d.horse_id WHERE h.order_id=?', [orderId]);
    assert.equal(Number(n), 3, 'tạo đủ 3 giấy tờ cho ngựa');
  });

  await phase('Chuyên viên mở hồ sơ được giao, duyệt từng giấy tờ và kết luận', async () => {
    await login('specialist@e2e.test');
    await page.getByRole('button', { name: new RegExp(await orderCode()) }).first().click();
    const pendingInvalid = page.getByRole('button', { name: 'Không hợp lệ', exact: true });
    for (let i = 0; i < 3; i++) {
      await pendingInvalid.first().locator('xpath=following-sibling::button[1]').click();
      const dialog = page.getByRole('dialog').filter({ hasText: 'Xác nhận giấy tờ hợp lệ' });
      assert.equal(await dialog.locator('input').count(), 0, 'không còn ô nhập ngày hết hạn');
      await dialog.getByRole('button', { name: 'Gửi kết quả' }).click();
      await toast('Đã ghi nhận giấy tờ hợp lệ').waitFor();
      await page.locator('.hr-message-notice').first().waitFor({ state: 'detached' }).catch(() => {});
      await assert.doesNotReject(dialog.waitFor({ state: 'hidden' }));
    }
    await page.getByText(/3\/3 đã kiểm tra · 3\/3 hợp lệ/).waitFor();
    await page.getByRole('button', { name: 'Duyệt hồ sơ', exact: true }).click();
    await confirmDialog('Xác nhận');
    await toast('Đã lưu kết luận').waitFor();
    const [{ n }] = await db.query("SELECT COUNT(*) n FROM documents d JOIN horses h ON h.id=d.horse_id WHERE h.order_id=? AND d.status='VALID'", [orderId]);
    assert.equal(Number(n), 3);
  });

  await phase('Chuyên viên thêm điểm dừng nghỉ trên màn Địa điểm', async () => {
    await page.getByRole('button', { name: 'Địa điểm & trạm nghỉ' }).click();
    await page.getByRole('button', { name: 'Thêm địa điểm' }).click();
    const form = page.getByRole('dialog').filter({ hasText: 'Tên địa điểm' });
    await form.getByLabel('Tên địa điểm').fill('Trạm nghỉ Quảng Ngãi E2E');
    await form.getByLabel('Vĩ độ').fill('15.12');
    await form.getByLabel('Kinh độ').fill('108.80');
    await form.getByRole('button', { name: 'Thêm', exact: true }).click();
    await until('thêm địa điểm', async () => (await db.query("SELECT id FROM locations WHERE name='Trạm nghỉ Quảng Ngãi E2E' AND location_type='REST_STOP' AND latitude IS NOT NULL")).length === 1);
  });

  const tripId = async () => String((await db.query('SELECT id FROM trips WHERE order_id=?', [orderId]))[0].id);
  const planStatus = async () => (await db.query('SELECT plan_status s FROM trips WHERE order_id=?', [orderId]))[0].s;
  await phase('Điều phối thêm xe mới trên màn Phương tiện', async () => {
    await login('coordinator@e2e.test');
    await page.getByRole('button', { name: 'Phương tiện', exact: true }).first().click();
    await page.getByText('51C-E2E.01').waitFor();
    await page.getByRole('button', { name: 'Thêm phương tiện' }).click();
    const form = page.getByRole('dialog').filter({ hasText: 'Biển số / mã xe' });
    await form.getByLabel('Biển số / mã xe').fill('51C-E2E.02');
    await form.getByRole('button', { name: 'Thêm', exact: true }).click();
    await until('thêm xe', async () => (await db.query("SELECT id FROM vehicles WHERE license_plate='51C-E2E.02' AND status='AVAILABLE'")).length === 1);
    await page.getByText('51C-E2E.02').waitFor();
  });

  await phase('Điều phối nhận lộ trình tự lập (hai đầu, điểm nghỉ, giờ đến), chọn xe, tổ lái, giờ chạy và gửi duyệt', async () => {
    await login('coordinator@e2e.test');
    await page.goto(`${base}/coordinator/trips/${await tripId()}`);
    // Mở trang là hệ thống tự lập: không nhập tay điểm gửi, điểm nhận, điểm nghỉ.
    await page.getByText(/^Giờ đến dự kiến: /).waitFor();
    const rows = page.locator('.waypoint-editor');
    assert.ok(await rows.count() >= 3, 'tuyến dài phải có điểm nghỉ tự đặt');
    await rows.first().getByText(/Đã xác nhận: /).waitFor();
    await page.getByRole('button', { name: /Lưu lộ trình$/ }).click();
    await until('lưu lộ trình', async () => (await db.query('SELECT route_plan_revision r FROM trips WHERE order_id=?', [orderId]))[0].r > 0);
    const [{ plan }] = await db.query('SELECT route_plan plan FROM trips WHERE order_id=?', [orderId]);
    const waypoints = (typeof plan === 'string' ? JSON.parse(plan) : plan).waypoints;
    assert.ok(waypoints.some(w => w.kind === 'REST_STOP'), 'lộ trình đã lưu có điểm nghỉ tự đặt');

    // Một hộp ba bước: xe, tài xế, hộ tống.
    await page.getByRole('button', { name: 'Phân công xe & nhân sự' }).click();
    for (const [name, next] of [['51C-E2E.02', 'Tiếp tục'], ['Tài Xế E2E', 'Tiếp tục'], ['Hộ Tống E2E', 'Hoàn tất phân công']]) {
      await page.locator('.resource-card').filter({ hasText: name }).click();
      await page.getByRole('button', { name: next, exact: true }).click();
    }

    const day = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const arrival = new Date(departure.getTime() + 86400e3);
    for (const [label, value] of [['Ngày khởi hành chặng 1', departure.toLocaleDateString('en-CA')], ['Giờ khởi hành chặng 1', '08:00'],
      ['Ngày giao dự kiến chặng 1', arrival.toLocaleDateString('en-CA')], ['Giờ giao dự kiến chặng 1', '18:00']]) {
      const input = page.getByLabel(label, { exact: true }).and(page.locator('input'));
      await input.fill(value);
    }
    await page.keyboard.press('Escape');
    await page.getByText('Đủ điều kiện').waitFor();
    await page.getByRole('button', { name: /Lưu chặng và phân công$/ }).click();
    await until('lưu xe và tổ lái', async () => Number((await db.query('SELECT COUNT(*) n FROM trip_assignments a JOIN trips t ON t.id=a.trip_id WHERE t.order_id=?', [orderId]))[0].n) === 2);
    await page.getByRole('button', { name: /Gửi duyệt$/ }).click();
    await until('gửi duyệt', async () => await planStatus() === 'PENDING_APPROVAL');
    const [trip] = await db.query("SELECT DATE_FORMAT(CONVERT_TZ(planned_departure_at,'+00:00','+07:00'),'%H:%i') dep FROM trips WHERE order_id=?", [orderId]);
    assert.equal(trip.dep, '08:00', 'giờ khởi hành lưu đúng giờ Việt Nam');
  });

  await phase('Quản lý chưa lập được báo giá khi kế hoạch chưa duyệt, rồi duyệt kế hoạch', async () => {
    await login('manager@e2e.test');
    await page.getByRole('button', { name: /Duyệt giá vận chuyển/ }).click();
    // Chỉ bấm trong hàng chờ duyệt giá: thẻ đơn ở màn cũ có thể chưa biến mất.
    await page.locator('.mgr-queue').getByRole('button', { name: new RegExp(await orderCode()) }).first().click();
    await page.getByText('Chưa lập được báo giá').waitFor();
    await page.getByRole('button', { name: 'Mở kế hoạch' }).click();
    await page.getByRole('button', { name: /Duyệt kế hoạch$/ }).click();
    await until('duyệt kế hoạch', async () => await planStatus() === 'APPROVED');
    // Kế hoạch đã duyệt nhưng hồ sơ bị mở lại thẩm định: vẫn chưa lập được báo giá.
    await db.query("UPDATE specialist_assessments SET status='IN_REVIEW' WHERE order_id=?", [orderId]);
    await page.goto(`${base}/dashboard?view=orders`);
    await page.getByRole('button', { name: /Duyệt giá vận chuyển/ }).click();
    await page.locator('.mgr-queue').getByRole('button', { name: new RegExp(`${await orderCode()}.*Chờ thẩm định hồ sơ`) }).first().click();
    await page.getByText('Thẩm định viên chưa duyệt xong hồ sơ ngựa.').waitFor();
    assert.equal(await page.getByRole('button', { name: '+ Lập dự toán' }).count(), 0);
    await db.query("UPDATE specialist_assessments SET status='APPROVED' WHERE order_id=?", [orderId]);
  });

  await phase('Quản lý lập dự toán theo bảng giá và duyệt giá gửi khách', async () => {
    await login('manager@e2e.test');
    await page.getByRole('button', { name: /Duyệt giá vận chuyển/ }).click();
    await page.locator('.mgr-queue').getByRole('button', { name: new RegExp(await orderCode()) }).first().click();
    await page.getByRole('button', { name: '+ Lập dự toán' }).click();
    await page.getByRole('button', { name: 'Duyệt giá & gửi khách' }).click();
    await confirmDialog('Xác nhận');
    await toast('Đã duyệt giá').waitFor();
    const [quote] = await db.query("SELECT total,deposit FROM order_quotes WHERE order_id=? AND status='APPROVED'", [orderId]);
    assert.ok(Number(quote.total) > 0 && Number(quote.deposit) > 0, 'báo giá có tổng và tiền cọc');
  });

  await phase('Khách xem báo giá và đặt cọc: thất bại, thử lại, thành công', async () => {
    await login(customer, false);
    await page.goto(`${base}/dashboard?view=orders&order=${orderId}`);
    await main.getByText('Báo giá chính thức').waitFor();
    await main.getByText('Cước vận chuyển trọn gói').waitFor();
    await main.getByRole('button', { name: /^Đặt cọc/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Thất bại$/ }).click();
    await dialog.getByText('Thanh toán thất bại (Mô phỏng)').waitFor();
    await dialog.getByRole('button', { name: 'Thử lại' }).click();
    await dialog.getByRole('button', { name: /Thành công$/ }).click();
    await dialog.getByText('Thanh toán thành công (Mô phỏng)').waitFor();
    const [{ paid }] = await db.query('SELECT COALESCE(SUM(amount),0) paid FROM order_receipts WHERE order_id=?', [orderId]);
    const [{ deposit }] = await db.query("SELECT deposit FROM order_quotes WHERE order_id=? AND status='APPROVED'", [orderId]);
    assert.equal(Number(paid), Number(deposit), 'đã ghi đúng tiền cọc');
    assert.equal(await orderStatus(), 'PREPARING');
  });

  await phase('Chưa đủ cọc thì phải nêu lý do (A5); đủ cọc thì chuyển chuyến cho tài xế', async () => {
    await login('manager@e2e.test');
    await page.goto(`${base}/dashboard?view=orders&order=${orderId}`);
    const start = page.getByRole('button', { name: /Chuyển chuyến cho tổ lái$/ });
    await start.waitFor();
    // Tạm nâng tiền cọc trên mức khách đã trả: bấm chuyển chuyến phải hỏi lý do, không gửi yêu cầu nào.
    await db.query("UPDATE order_quotes SET deposit=deposit+1000 WHERE order_id=? AND status='APPROVED'", [orderId]);
    await start.click();
    const waiver = page.getByRole('dialog').filter({ hasText: 'Chuyển chuyến khi khách chưa đủ cọc' });
    await waiver.getByText(/Khách mới trả .* trên .* tiền cọc/).waitFor();
    assert.equal(await waiver.getByRole('button', { name: 'Vẫn chuyển chuyến' }).isDisabled(), true, 'chưa nhập lý do thì không chuyển được');
    await waiver.getByRole('button', { name: 'Quay lại' }).click();
    assert.equal(await orderStatus(), 'PREPARING');
    await db.query("UPDATE order_quotes SET deposit=deposit-1000 WHERE order_id=? AND status='APPROVED'", [orderId]);
    const response = page.waitForResponse(r => r.url().endsWith('/start-transport'));
    await start.click();
    const result = await response;
    assert.equal(result.status(), 200, await result.text());
    await until('chuyển chuyến cho tài xế', async () => await orderStatus() === 'READY');
  });

  const milestones = async () => (await db.query('SELECT m.milestone_type t FROM leg_milestones m JOIN legs l ON l.id=m.leg_id JOIN trips t2 ON t2.id=l.trip_id WHERE t2.order_id=? ORDER BY m.id', [orderId])).map(r => r.t);
  const dump = async label => {
    console.log(label + ' BUTTONS', JSON.stringify(await page.locator('button:visible').allInnerTexts()));
    console.log(label + ' MAIN', (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 900));
  };

  await phase('Tài xế xác nhận xuất phát, đơn chuyển sang đang vận chuyển', async () => {
    await login('driver@e2e.test');
    // Chống khởi hành sớm trước khung giờ đón mong muốn (+10 ngày): phải bị chặn 409.
    const earlyResp = page.waitForResponse(r => r.url().includes('/milestones') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Bắt đầu chuyến đi' }).click();
    const startDialog = page.getByRole('dialog');
    assert.equal(await startDialog.getByRole('button', { name: 'Xác nhận', exact: true }).isDisabled(), true, 'chưa có ảnh check-in thì không xác nhận được');
    await startDialog.locator('input[type="file"]').setInputFiles({ name: 'pickup.png', mimeType: 'image/png', buffer: PNG });
    await startDialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    assert.equal((await earlyResp).status(), 409, 'chưa đến đầu khung giờ đón mong muốn thì không được xuất phát');
    assert.equal((await milestones()).includes('DEPARTED'), false);
    // Mô phỏng đã đến ngày đón mong muốn trên DB tạm để hoàn tất chặng giao ngựa (dialog đang mở và giữ nguyên ảnh sau lỗi 409).
    const reachedDate = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
    await db.query('UPDATE orders SET desired_departure_date=? WHERE id=?', [reachedDate, orderId]);
    await startDialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await until('ghi mốc xuất phát', async () => (await milestones()).includes('DEPARTED'));
    assert.equal(await orderStatus(), 'IN_TRANSIT');
    await page.waitForTimeout(1500);
  });

  await phase('Tài xế check-in lần lượt các điểm nghỉ tự đặt, rồi tới điểm giao; khách còn nợ nên chưa giao được', async () => {
    const checkins = async () => Number((await db.query('SELECT COUNT(*) n FROM leg_waypoint_checkins w JOIN legs l ON l.id=w.leg_id JOIN trips t ON t.id=l.trip_id WHERE t.order_id=?', [orderId]))[0].n);
    for (let i = 0; i < 12; i++) {
      const btn = page.locator('.drv-btn-checkin');
      await btn.waitFor();
      const aria = await btn.getAttribute('aria-label');
      if (!aria || !aria.startsWith('Check-in tại ')) break;
      const before = await checkins();
      await btn.click();
      const wpDialog = page.getByRole('dialog');
      if (await wpDialog.locator('input[type="file"]').count() > 0) {
        await wpDialog.locator('input[type="file"]').setInputFiles({ name: `rest-${i + 1}.png`, mimeType: 'image/png', buffer: PNG });
      }
      await wpDialog.locator('.drv-dialog-ok').click();
      await until('check-in điểm nghỉ', async () => await checkins() === before + 1);
      await until('cập nhật nút check-in kế tiếp', async () => (await btn.getAttribute('aria-label')) !== aria);
    }
    assert.ok(await checkins() >= 1, 'đã check-in ít nhất một điểm nghỉ');
    await page.getByRole('button', { name: 'Check-in', exact: true }).click();
    const arriveDialog = page.getByRole('dialog');
    await arriveDialog.getByText(/Đã đến Trại ngựa Hòa Xuân/).waitFor();
    assert.equal(await arriveDialog.locator('input[type="file"]').count(), 0, 'ARRIVED_AT_STOP điểm cuối không yêu cầu ảnh');
    await arriveDialog.locator('.drv-dialog-ok').click();
    await until('ghi mốc tới nơi', async () => (await milestones()).includes('ARRIVED_AT_STOP'));
    await page.getByRole('button', { name: 'Chờ thanh toán' }).waitFor();
    assert.equal(await orderStatus(), 'IN_TRANSIT');
  });

  await phase('Khách trả nốt phần còn lại trên web', async () => {
    await login(customer, false);
    await page.goto(`${base}/dashboard?view=orders&order=${orderId}`);
    await main.getByRole('button', { name: /Thanh toán phần còn lại|Thanh toán d/ }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Thành công$/ }).click();
    await dialog.getByText('Thanh toán thành công (Mô phỏng)').waitFor();
    const [{ paid }] = await db.query('SELECT COALESCE(SUM(amount),0) paid FROM order_receipts WHERE order_id=?', [orderId]);
    const [{ total }] = await db.query("SELECT total FROM order_quotes WHERE order_id=? AND status='APPROVED'", [orderId]);
    assert.equal(Number(paid), Number(total), 'đã trả đủ');
  });

  await phase('Tài xế xác nhận đã giao; đơn hoàn tất, xe và tổ lái được trả về trạng thái rảnh', async () => {
    await login('driver@e2e.test');
    await page.getByRole('button', { name: 'Xác nhận đã giao' }).click();
    const deliverDialog = page.getByRole('dialog');
    assert.equal(await deliverDialog.locator('.drv-dialog-ok').isDisabled(), true, 'DELIVERED chưa có ảnh thì không xác nhận được');
    await deliverDialog.locator('input[type="file"]').setInputFiles({ name: 'delivered.png', mimeType: 'image/png', buffer: PNG });
    await deliverDialog.locator('.drv-dialog-ok').click();
    await until('đơn đã giao', async () => await orderStatus() === 'DELIVERED');
    assert.deepEqual(await milestones(), ['DEPARTED', 'ARRIVED_AT_STOP', 'DELIVERED']);
    const [vehicle] = await db.query("SELECT status FROM vehicles WHERE license_plate='51C-E2E.02'");
    assert.equal(vehicle.status, 'AVAILABLE');
    const crew = await db.query('SELECT work_status s FROM crew_profiles');
    assert.ok(crew.every(row => row.s === 'AVAILABLE'), 'tài xế và hộ tống rảnh lại');
  });

  await phase('Lịch sử tài xế trên màn điện thoại 375 px không tràn ngang', async () => {
    await page.goto(`${base}/dashboard?view=history`);
    await page.getByText(await orderCode()).first().waitFor();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(300);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    await page.setViewportSize({ width: 1366, height: 900 });
    assert.ok(width <= 375, `trang rộng ${width} px trên màn 375 px`);
  });

  await phase('Quản lý từ chối một đơn khác; khách thấy lý do', async () => {
    const [{ id: customerId }] = await db.query('SELECT id FROM users WHERE email=?', [customer]);
    const day = new Date(Date.now() + 20 * 86400e3).toISOString().slice(0, 10);
    const inserted = await db.query("INSERT INTO orders(order_code,customer_id,status,origin_country,destination_country,origin_address,destination_address,desired_departure_date) VALUES ('E2E-REJECT-1',?,'PENDING','VN','VN','Cần Thơ','Hà Nội',?)", [customerId, day]);
    await db.query("INSERT INTO horses(order_id,owner_id,name,passport_no) VALUES (?,?,'Bão Lửa','FEI-VN-2002')", [inserted.insertId, customerId]);
    await login('manager@e2e.test');
    await page.getByRole('button', { name: /E2E-REJECT-1/ }).first().click();
    await page.getByRole('button', { name: 'Từ chối đơn', exact: true }).click();
    const reject = page.getByRole('dialog').filter({ hasText: 'Lý do từ chối' });
    await reject.getByLabel(/Lý do từ chối/).fill('Tuyến Cần Thơ đi Hà Nội chưa có xe phục vụ trong tháng này.');
    await reject.getByRole('button', { name: 'Từ chối đơn' }).click();
    await until('đơn bị từ chối', async () => (await db.query('SELECT status s FROM orders WHERE id=?', [inserted.insertId]))[0].s === 'REJECTED');
    await login(customer, false);
    await page.goto(`${base}/dashboard?view=orders&order=${inserted.insertId}`);
    await main.getByText('Đơn hàng bị từ chối').waitFor();
    await main.getByText(/chưa có xe phục vụ/).first().waitFor();
  });

  await phase('Khách tự hủy đơn chờ duyệt; quản lý hủy đơn đã duyệt phải nêu lý do (A4)', async () => {
    const [{ id: customerId }] = await db.query('SELECT id FROM users WHERE email=?', [customer]);
    const day = new Date(Date.now() + 25 * 86400e3).toISOString().slice(0, 10);
    const ids = [];
    for (const [code, status] of [['E2E-CANCEL-1', 'PENDING'], ['E2E-CANCEL-2', 'APPROVED']]) {
      const r = await db.query("INSERT INTO orders(order_code,customer_id,status,origin_country,destination_country,origin_address,destination_address,desired_departure_date) VALUES (?,?,?,'VN','VN','Huế','Đà Lạt',?)", [code, customerId, status, day]);
      await db.query("INSERT INTO horses(order_id,owner_id,name,passport_no) VALUES (?,?,'Gió Lào',?)", [r.insertId, customerId, 'FEI-' + code]);
      ids.push(r.insertId);
    }
    const cancelStatus = async id => (await db.query('SELECT status s FROM orders WHERE id=?', [id]))[0].s;
    await login(customer, false);
    await page.goto(`${base}/dashboard?view=orders&order=${ids[0]}`);
    await main.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    const own = page.getByRole('dialog').filter({ hasText: 'Hủy đơn E2E-CANCEL-1' });
    await own.getByLabel(/Lý do hủy/).fill('Đổi lịch thi đấu');
    await own.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    await until('khách hủy đơn', async () => await cancelStatus(ids[0]) === 'CANCELLED');
    await main.getByText('Đơn đã hủy').first().waitFor();
    await login('manager@e2e.test');
    await page.goto(`${base}/dashboard?view=orders&order=${ids[1]}`);
    await page.getByRole('button', { name: 'Hủy đơn', exact: true }).first().click();
    const dialog = page.getByRole('dialog').filter({ hasText: 'Hủy đơn E2E-CANCEL-2' });
    const confirm = dialog.getByRole('button', { name: 'Hủy đơn', exact: true });
    assert.equal(await confirm.isDisabled(), true, 'quản lý phải nêu lý do');
    await dialog.getByLabel(/Lý do hủy/).fill('Khách không liên lạc được trước ngày đi');
    await confirm.click();
    await until('quản lý hủy đơn', async () => await cancelStatus(ids[1]) === 'CANCELLED');
    const [audit] = await db.query("SELECT reason FROM audit_logs WHERE entity_type='ORDER' AND entity_id=? AND action='CANCEL'", [ids[1]]);
    assert.match(audit.reason, /không liên lạc/);
  });

  await phase('Admin tạo tài khoản tài xế trên web; tài xế đăng nhập được; Admin khóa thì không vào được nữa', async () => {
    await login('admin@e2e.test');
    await page.getByRole('button', { name: 'Quản lý tài khoản' }).first().click();
    await page.getByRole('button', { name: /\+ Thêm tài khoản nhân sự/ }).click();
    const form = page.getByRole('dialog').filter({ hasText: 'Tạo tài khoản nhân sự mới' });
    await form.getByLabel('Email đăng nhập').fill('taixe.moi@e2e.test');
    await form.getByLabel('Họ và tên').fill('Tài Xế Mới E2E');
    await form.getByLabel(/Mật khẩu ban đầu/).fill(PASSWORD);
    await form.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    await until('tạo tài xế', async () => (await db.query("SELECT u.id FROM users u JOIN crew_profiles c ON c.user_id=u.id AND c.crew_type='DRIVER' WHERE u.email='taixe.moi@e2e.test' AND u.role='DRIVER_ESCORT'")).length === 1);
    await page.getByText('Tài Xế Mới E2E').waitFor();
    await login('taixe.moi@e2e.test');
    await page.getByText('Tài Xế Mới E2E').first().waitFor();
    await login('admin@e2e.test');
    await page.getByRole('button', { name: 'Quản lý tài khoản' }).first().click();
    await page.getByRole('button', { name: 'Thao tác khác cho taixe.moi@e2e.test' }).click();
    await page.getByRole('menuitem', { name: 'Khóa tài khoản' }).click();
    const lock = page.getByRole('dialog').filter({ hasText: 'Khóa tài khoản: taixe.moi@e2e.test' });
    await lock.getByLabel('Lý do').fill('Nghỉ việc');
    await lock.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
    await until('khóa tài xế', async () => (await db.query("SELECT account_status s FROM users WHERE email='taixe.moi@e2e.test'"))[0].s === 'LOCKED');
    await page.goto(base + '/brand/horse-transport-logo.png');
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.goto(base + '/staff/login');
    await page.getByLabel('Email').fill('taixe.moi@e2e.test');
    await page.getByLabel('Mật khẩu', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.getByText(/không hoạt động/).first().waitFor();
    assert.match(page.url(), /\/staff\/login/);
  });

  await phase('Khách thấy đơn đã giao', async () => {
    await login(customer, false);
    await page.goto(`${base}/dashboard?view=orders`);
    await main.getByText('Đã giao').first().waitFor();
  });
});
