const { chromium } = require('playwright');
const { auditActionGroups } = require('./action-group-audit.cjs');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const base = process.env.AUTH_UI_TEST_URL || 'http://127.0.0.1:5193';
(async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    fs.mkdirSync('test-results/action-groups', { recursive: true });
    for (const width of [1440, 768, 600, 375, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const modal of ['', 'default', 'custom']) {
        await page.goto(base + '/test/action-groups.html' + (modal ? '?modal=' + modal : ''));
        await page.getByRole('heading', { name: 'Nhóm hành động' }).waitFor();
        await page.evaluate(() => document.fonts.ready);
        const groups = await auditActionGroups(page, `${width} ${modal}`);
        assert.ok(groups.length >= 5);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        if ([1440, 375].includes(width)) await page.screenshot({ path: `test-results/action-groups/${width}-${modal || 'groups'}.png`, fullPage: true });
      }
    }
    console.log('PASS: equal sizes, gutters, long labels, loading, compact tools and modal footers at 5 viewport widths');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
