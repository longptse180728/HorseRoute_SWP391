const { run } = require('./harness.cjs');
const { auditActionGroups } = require('../action-group-audit.cjs');
const fs = require('node:fs');
const path = require('node:path');

run('Rà trang danh sách và bộ lọc theo role', async ({ page, db, login, base, assert }) => {
  await db.query("INSERT INTO users(email,password_hash,full_name,role,account_status,phone) SELECT 'customer@e2e.test',password_hash,'Khách E2E','CUSTOMER','ACTIVE','0901234567' FROM users WHERE email='manager@e2e.test'");
  const cases = [
    ['admin', '.adm', ['overview', 'accounts', 'revenue', 'profile']],
    ['manager', '.mgr', ['orders', 'quotes', 'revenue', 'pricing', 'notifications']],
    ['specialist', '.sp', ['waiting', 'assessments', 'locations', 'notifications']],
    ['coordinator', '.coordinator-app', ['trips', 'fleet', 'incidents', 'notifications', 'account']],
    ['driver', '.drs', ['trip', 'history', 'incident']],
    ['escort', '.drs', ['care', 'history']],
    ['customer', '.customer', ['overview', 'horses', 'orders', 'history', 'notifications', 'account']],
  ];
  const output = path.resolve(__dirname, '../../test-results/role-pages');
  fs.mkdirSync(output, { recursive: true });
  const report = [];
  for (const [role, root, views] of cases) {
    await login(`${role}@e2e.test`, role !== 'customer');
    for (const view of views) {
      const route = role === 'coordinator' ? `/coordinator/${view}` : `/dashboard?view=${view}`;
      await page.goto(base + route);
      await page.locator(root).waitFor();
      await page.waitForLoadState('networkidle');
      assert.equal(new URL(page.url()).pathname, route.split('?')[0], `Đúng trang ${role}/${view}`);
      for (const width of role === 'coordinator' && view === 'trips' ? [1920, 1440, 768, 375] : [1440, 375]) {
        await page.setViewportSize({ width, height: 1000 });
        const groups = await auditActionGroups(page, `${role}/${view}/${width}`);
        const issues = await page.evaluate(() => {
          const buttons = [...document.querySelectorAll('main .hr-btn')].filter(b => b.getClientRects().length && !b.closest('table, dialog, .hr-pagination, .hr-action-group'));
          const issues = [];
          for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) {
            const a = buttons[i], b = buttons[j];
            if (a.parentElement !== b.parentElement) continue;
            const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
            // Center-aligned buttons with different heights have different tops.
            // Compare their vertical overlap so this also catches that mismatch.
            if (Math.min(ar.bottom, br.bottom) - Math.max(ar.top, br.top) < Math.min(ar.height, br.height) / 2) continue;
            const gap = Math.max(ar.left, br.left) - Math.min(ar.right, br.right);
            const name = `${a.textContent.trim()} / ${b.textContent.trim()}`;
            if (gap < 7) issues.push(name + ': touching buttons');
            if (Math.abs(ar.height - br.height) > 2) issues.push(name + ': unequal heights');
          }
          for (const search of document.querySelectorAll('.hr-input-search')) {
            if (!search.getClientRects().length) continue;
            const actions = [...search.querySelectorAll(':scope > button')], rects = actions.map(b => b.getBoundingClientRect());
            if (rects.some(r => r.height < 44)) issues.push('search: short target');
            if (rects.length === 2 && (Math.abs(rects[0].height - rects[1].height) > 1 || Math.abs(rects[0].width - rects[1].width) > 1)) issues.push('search: unequal action sizes');
            if (actions.some(b => b.scrollHeight > b.clientHeight + 1)) issues.push('search: clipped label');
            if (search.getBoundingClientRect().right > innerWidth + 1) issues.push('search: overflow');
          }
          const fleetHeading = document.querySelector('.fleet > .portal-panel-heading');
          const fleetFilters = document.querySelector('.fleet-filters');
          if (fleetHeading && fleetFilters) {
            if (fleetFilters.getBoundingClientRect().top - fleetHeading.getBoundingClientRect().bottom < 12) issues.push('fleet: heading touches filters');
            if (innerWidth > 760 && fleetFilters.querySelector(':scope > button')?.getBoundingClientRect().width > 200) issues.push('fleet: oversized refresh');
          }
          if (document.documentElement.scrollWidth > innerWidth + 1) issues.push('page: horizontal overflow');
          return issues;
        });
        assert.deepEqual(issues, [], `${role}/${view}/${width}: ${JSON.stringify(issues)}`);
        await page.screenshot({ path: path.join(output, `${role}-${view}-${width}.png`), fullPage: true, animations: 'disabled' });
        report.push({ role, view, width, actionGroups: groups.length });
      }
      if (role === 'coordinator' && view === 'trips') {
        await page.getByRole('textbox', { name: 'Tìm chuyến theo mã, khách hàng hoặc tuyến' }).fill('VCN-20261027');
        await page.getByRole('button', { name: 'Tìm', exact: true }).click();
        await page.waitForURL(/search=VCN-20261027/);
        await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
        await page.waitForURL(/status=all/);
        assert.equal(await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).count(), 0);
        await page.getByRole('textbox', { name: 'Tìm chuyến theo mã, khách hàng hoặc tuyến' }).fill('Enter test');
        await page.getByRole('textbox', { name: 'Tìm chuyến theo mã, khách hàng hoặc tuyến' }).press('Enter');
        await page.waitForURL(/search=Enter\+test/);
      }
      console.log(`PASS ${role}/${view}`);
    }
  }
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`PASS ${report.length} role/page/viewport checks`);
});
