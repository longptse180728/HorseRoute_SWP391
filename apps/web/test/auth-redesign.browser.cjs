// Synthetic API responses only; no real accounts, email, database or payment calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = process.env.AUTH_UI_TEST_URL || 'http://127.0.0.1:5193';
const outputs = path.resolve(__dirname, '../test-results/auth-redesign');

(async () => {
  fs.mkdirSync(outputs, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [], requests = [];
    let loginMode = 'error', holdReset = false, releaseReset;
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/api/v1/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname.split('/').pop();
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const body = request.postDataJSON();
      requests.push({ endpoint, body });
      if (endpoint === 'login') {
        if (loginMode === 'unverified') return route.fulfill({ status: 403, headers, json: { code: 'EMAIL_NOT_VERIFIED' } });
        if (loginMode === 'role') return route.fulfill({ headers, json: { accessToken: 'synthetic', user: { id: '1', role: 'MANAGER' } } });
        return route.fulfill({ status: 401, headers, json: { message: 'Email hoặc mật khẩu chưa đúng.' } });
      }
      if (endpoint === 'register') return route.fulfill({ headers, json: { verificationRequired: true, email: body.email } });
      if (endpoint === 'verify-email') return route.fulfill({ status: 400, headers, json: { message: 'Mã xác minh chưa đúng.' } });
      if (endpoint === 'forgot-password' || endpoint === 'resend-verification') return route.fulfill({ headers, json: { message: 'Mã xác nhận đã được gửi.' } });
      if (endpoint === 'reset-password') {
        if (holdReset) await new Promise(resolve => { releaseReset = resolve; });
        return route.fulfill({ headers, json: { message: 'Đã đặt lại mật khẩu. Vui lòng đăng nhập.' } });
      }
      return route.fulfill({ headers, json: [] });
    });
    const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'No horizontal overflow');
    await page.goto(base + '/login?order=VCN-DEMO');
    await page.getByRole('heading', { name: 'Chào mừng trở lại.' }).waitFor();
    await page.screenshot({ path: path.join(outputs, 'login-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.getByText('Nhập email hợp lệ.', { exact: true }).waitFor();
    assert.equal(requests.length, 0, 'Invalid login must not call API');
    await page.getByLabel('Email', { exact: true }).fill('customer@example.com');
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Password123!');
    await page.getByRole('button', { name: 'Hiện mật khẩu', exact: true }).click();
    assert.equal(await page.getByLabel('Mật khẩu', { exact: true }).getAttribute('type'), 'text');
    await page.getByRole('button', { name: 'Ẩn mật khẩu', exact: true }).click();
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Email hoặc mật khẩu chưa đúng.' }).waitFor();
    assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), 'customer@example.com');
    loginMode = 'role';
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Đây là tài khoản nhân viên.' }).waitFor();
    assert.ok(page.url().includes('/login'), 'Wrong role must not enter the workspace');
    await page.screenshot({ path: path.join(outputs, 'login-error-desktop.png'), fullPage: true });
    await noOverflow();

    // Modal focus containment, Escape, focus restoration, form validation, busy state.
    const forgot = page.getByRole('button', { name: 'Quên mật khẩu?' });
    await forgot.click();
    let dialog = page.getByRole('dialog');
    await dialog.getByRole('heading', { name: 'Quên mật khẩu' }).waitFor();
    assert.equal(await dialog.getByLabel('Email', { exact: true }).evaluate(node => node === document.activeElement), true);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      assert.equal(await dialog.evaluate(node => node.contains(document.activeElement) || node === document.activeElement), true);
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await forgot.evaluate(node => node === document.activeElement), true);
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    await forgot.click();
    await dialog.getByRole('button', { name: 'Gửi mã xác nhận', exact: true }).click();
    await dialog.getByRole('heading', { name: 'Tạo mật khẩu mới' }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: /Gửi lại mã/ }).isDisabled(), true);
    await dialog.getByLabel('Mã xác nhận', { exact: true }).fill('123');
    await dialog.getByLabel('Mật khẩu mới', { exact: true }).fill('ValidPassword123!');
    await dialog.getByLabel('Nhập lại mật khẩu mới', { exact: true }).fill('Different123!');
    await dialog.getByRole('button', { name: 'Đặt mật khẩu mới', exact: true }).click();
    await dialog.getByText('Mã gồm 6 chữ số.').waitFor();
    await dialog.getByText('Mật khẩu nhập lại chưa khớp.').waitFor();
    assert.equal(requests.filter(r => r.endpoint === 'reset-password').length, 0);
    await dialog.getByLabel('Mã xác nhận', { exact: true }).fill('123456');
    await dialog.getByLabel('Mật khẩu mới', { exact: true }).fill('ấ'.repeat(25));
    await dialog.getByLabel('Nhập lại mật khẩu mới', { exact: true }).fill('ấ'.repeat(25));
    await dialog.getByRole('button', { name: 'Đặt mật khẩu mới', exact: true }).click();
    await dialog.getByText('Mật khẩu không được vượt quá 72 byte UTF-8.').waitFor();
    await dialog.getByLabel('Mật khẩu mới', { exact: true }).fill('ValidPassword123!');
    await dialog.getByLabel('Nhập lại mật khẩu mới', { exact: true }).fill('ValidPassword123!');
    holdReset = true;
    await dialog.getByRole('button', { name: 'Đặt mật khẩu mới', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('dialog[aria-busy="true"]'));
    assert.equal(await dialog.getByRole('button', { name: 'Đóng hộp thoại' }).isDisabled(), true);
    await page.keyboard.press('Escape');
    assert.equal(await dialog.isVisible(), true, 'Busy dialog must stay open');
    for (let attempt = 0; !releaseReset && attempt < 100; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(typeof releaseReset, 'function', 'Reset request must reach the synthetic API');
    releaseReset();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('status').filter({ hasText: 'Đã đặt lại mật khẩu.' }).waitFor();
    assert.deepEqual(requests.find(r => r.endpoint === 'reset-password').body, { email: 'customer@example.com', code: '123456', password: 'ValidPassword123!' });

    // Persistent theme/language and responsive snapshots.
    await page.getByRole('button', { name: 'Đổi giao diện sáng tối' }).click();
    assert.equal(await page.locator('main.hr-auth').getAttribute('data-theme'), 'dark');
    await forgot.click();
    assert.equal(await dialog.evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(29, 48, 39)');
    await page.screenshot({ path: path.join(outputs, 'dialog-dark.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByRole('heading', { name: 'Welcome back.' }).waitFor();
    await page.reload();
    await page.getByRole('heading', { name: 'Welcome back.' }).waitFor();
    assert.equal(await page.locator('main.hr-auth').getAttribute('data-theme'), 'dark');
    await page.getByRole('button', { name: 'VI', exact: true }).click();
    await page.getByRole('button', { name: 'Đổi giao diện sáng tối' }).click();

    // Registration preserves order query and validates club-specific fields.
    await page.getByRole('link', { name: 'Tạo tài khoản', exact: true }).click();
    assert.ok(page.url().includes('order=VCN-DEMO'));
    await page.getByLabel('Họ và tên', { exact: true }).fill('Nguyễn Khách Hàng');
    await page.getByLabel('Email', { exact: true }).fill('new@example.com');
    await page.getByLabel('Số điện thoại', { exact: true }).fill('0901234567');
    await page.getByLabel('Loại tài khoản').selectOption('CLUB');
    await page.getByLabel('Địa chỉ', { exact: true }).fill('123 Đường Nguyễn Trãi, Hà Nội');
    await page.getByLabel('Mật khẩu', { exact: true }).fill('ValidPassword123!');
    await page.getByLabel('Nhập lại mật khẩu', { exact: true }).fill('ValidPassword123!');
    await page.getByLabel('Tôi đồng ý với điều khoản sử dụng').check();
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    await page.getByText('Nhập tên câu lạc bộ / tổ chức.', { exact: true }).waitFor();
    assert.equal(requests.filter(r => r.endpoint === 'register').length, 0);
    await page.getByLabel('Tên câu lạc bộ / tổ chức').fill('Câu lạc bộ thử nghiệm');
    await page.screenshot({ path: path.join(outputs, 'register-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByRole('heading', { name: 'Xác minh email' }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: /Gửi lại mã/ }).isDisabled(), true);
    await dialog.getByLabel('Mã xác minh', { exact: true }).fill('123456');
    await dialog.getByRole('button', { name: 'Xác minh', exact: true }).click();
    await dialog.getByRole('alert').filter({ hasText: 'Mã xác minh chưa đúng.' }).waitFor();
    assert.deepEqual(requests.find(r => r.endpoint === 'verify-email').body, { email: 'new@example.com', code: '123456' });
    await page.keyboard.press('Escape');
    for (const width of [375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await noOverflow();
      if (width === 375) await page.screenshot({ path: path.join(outputs, 'register-mobile.png'), fullPage: true });
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(base + '/staff/login');
    await page.getByRole('heading', { name: 'Sẵn sàng cho ngày mới.' }).waitFor();
    await page.screenshot({ path: path.join(outputs, 'staff-mobile.png'), fullPage: true });
    await noOverflow();
    assert.equal(await page.locator('main.hr-auth').evaluate(node => [...node.querySelectorAll('*')].some(element => [...element.classList].some(name => name.startsWith('ant' + '-') || name === 'ant' + 'icon'))), false);

    // Shared dialogs also work without an Ant provider, inside legacy workspace CSS.
    await page.goto(base + '/test/ui-foundation.html');
    const opener = page.getByRole('button', { name: 'Mở xác nhận', exact: true });
    await opener.click();
    dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Ở lại', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Kết quả: false' }).waitFor();
    assert.equal(await opener.evaluate(node => node === document.activeElement), true);
    await opener.click();
    await dialog.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Kết quả: true' }).waitFor();
    await page.getByRole('button', { name: 'Mở thông báo', exact: true }).click();
    assert.equal(await dialog.getByRole('button', { name: 'Ở lại', exact: true }).count(), 0);
    await dialog.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    await page.getByRole('button', { name: 'Mở đăng xuất', exact: true }).click();
    await dialog.getByRole('button', { name: 'Bỏ thay đổi và đăng xuất', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Kết quả: logout' }).waitFor();
    assert.deepEqual(errors, [], 'No uncaught browser errors');
    console.log('PASS auth redesign: validation, recovery, verification, role guard, themes, responsive layouts and shared dialogs');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
