// Run against `vite preview`: verify the actual minified engine and chunk boundary.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { snapshot } = require('./public-tracking-fixtures.cjs');
(async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    const errors = [], engineRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/\/assets\/maplibre-gl-[^/]+\.js/.test(request.url())) engineRequests.push(request.url()); });
    await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    await page.route('**/public/tracking/lookup', route => route.fulfill({ json: snapshot(), headers: { 'Access-Control-Allow-Origin': '*' } }));
    await page.route('**/styles/positron', route => route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e7f1f1' } }] } }));
    await page.goto((process.env.PRODUCTION_TEST_URL || 'http://127.0.0.1:5195') + '/tracking');
    await page.getByLabel('Mã vận đơn', { exact: true }).waitFor();
    assert.equal(engineRequests.length, 0, 'The engine must not load before a map is requested');
    await page.getByLabel('Mã vận đơn', { exact: true }).fill('VCN-20261209-0001');
    await page.getByLabel('4 số cuối SĐT người nhận', { exact: true }).fill('0012');
    await page.getByRole('button', { name: 'Tra cứu vận đơn', exact: true }).click();
    await page.locator('.trackmap.is-ready').waitFor({ timeout: 30000 });
    assert.equal(engineRequests.length, 1);
    assert.equal(await page.locator('.maplibregl-canvas').count(), 1);
    await page.locator('.maplibregl-ctrl-zoom-in').click();
    await page.locator('.maplibregl-ctrl-zoom-out').click();
    assert.deepEqual(errors, []);
    console.log('PASS production map: engine stays lazy, minified WebGL map loads, zoom controls work and blocked fonts do not break route CSS.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
