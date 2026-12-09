// Requires an already-running local Vite server; ALL API requests are synthetic and intercepted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { snapshot } = require('./public-tracking-fixtures.cjs');
const base = process.env.PUBLIC_TRACKING_TEST_URL || 'http://127.0.0.1:5189';
const outputs = path.resolve(__dirname, '../test-results');
const waitFor = async predicate => { for (let i = 0; i < 100; i++) { if (predicate()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error('Fixture request did not start'); };
(async () => {
  fs.mkdirSync(outputs, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [], calls = [], privateRequests = [];
  let mode = 'ok', held = false, release;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    await context.addInitScript(() => { localStorage.setItem('accessToken', 'synthetic-stale-session'); localStorage.setItem('hr-theme','light'); });
    await context.route('**/api/v1/**', route => {
      privateRequests.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 401, json: { message: 'Synthetic private response' }, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    await context.route('**/public/tracking/lookup', async route => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' } });
      assert.equal(request.method(), 'POST'); assert.equal(request.headers().authorization, undefined); assert.equal(request.headers().cookie, undefined);
      const body = request.postDataJSON(); assert.deepEqual(Object.keys(body).sort(), ['orderCode','phoneLast4']);
      assert.equal(body.phoneLast4, '0012'); calls.push({ code: body.orderCode, url: request.url() });
      if (held) await new Promise(resolve => { release = resolve; });
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Retry-After', 'Cache-Control': 'no-store', 'Retry-After': mode === '429' ? '2' : '120' };
      if (mode === '404') return route.fulfill({ status: 404, headers, json: { code: 'TRACKING_UNAVAILABLE', message: 'Synthetic generic response' } });
      if (mode === '429' || mode === '503') return route.fulfill({ status: Number(mode), headers, json: { message: 'Synthetic generic response' } });
      const data = snapshot();
      data.map.plannedSegments = data.map.plannedSegments.slice(0,1);
      if (mode === 'null-map') data.map = null;
      return route.fulfill({ headers, json: data });
    });
    // A local empty style isolates WebGL/renderer behavior without external tiles or private geometry.
    await context.route('**/styles/positron', route => route.fulfill({ json: {
      version: 8, sources: {}, layers: [{ id: 'fixture-background', type: 'background', paint: { 'background-color': '#e7f1f1' } }],
    } }));
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/tracking'); await page.getByLabel('Mã vận đơn', { exact: true }).waitFor();
    assert.equal(calls.length, 0); assert.equal(privateRequests.length, 0);
    let code = page.getByLabel('Mã vận đơn', { exact: true }), phone = page.getByLabel('4 số cuối SĐT người nhận', { exact: true });
    await code.fill('vcn-20261209-0001'); await phone.fill('0901230012'); await phone.press('Enter');
    await page.getByRole('alert').filter({ hasText: 'đúng 4 chữ số' }).waitFor(); assert.equal(calls.length, 0);
    assert.equal(await phone.inputValue(), '0901230012', 'full phone must not be silently truncated');
    await phone.fill('0012'); held = true; await phone.press('Enter'); await waitFor(() => calls.length === 1);
    await phone.press('Enter'); assert.equal(calls.length, 1); held = false; release();
    await page.getByRole('heading', { name: 'VCN-20261209-0001', exact: true }).waitFor();
    await page.locator('.trackmap.is-ready').waitFor({ timeout: 30000 });
    assert.equal(privateRequests.length, 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('accessToken')), 'synthetic-stale-session');
    const zoom = await page.evaluate(() => window.__wdpMap.getZoom());
    await page.locator('.maplibregl-ctrl-zoom-in').click();
    await page.waitForFunction(zoom => window.__wdpMap.getZoom() > zoom, zoom);
    const before = await page.evaluate(() => window.__wdpMap.getCenter().toArray());
    const box = await page.locator('.maplibregl-canvas').boundingBox();
    await page.mouse.move(box.x + box.width/2, box.y + box.height/2); await page.mouse.down();
    await page.mouse.move(box.x + box.width/2 + 80, box.y + box.height/2 + 30, { steps: 8 }); await page.mouse.up();
    const after = await page.evaluate(() => window.__wdpMap.getCenter().toArray()); assert.notDeepEqual(after,before);
    await page.evaluate(() => window.__wdpMap.fitBounds([[106.14,11.077],[106.149,11.083]],{padding:28,maxZoom:12,duration:0}));
    await page.waitForTimeout(200);
    await page.evaluate(() => { const badge = document.createElement('div'); badge.textContent = 'SYNTHETIC FIXTURE · DỮ LIỆU THỬ NGHIỆM · LOCAL STYLE';
      badge.style.cssText='background:#f4b942;color:#0b3b42;padding:10px;text-align:center;font:700 14px sans-serif'; badge.dataset.synthetic='true'; document.body.prepend(badge); });
    await page.screenshot({ path: path.join(outputs,'public-tracking-desktop.png'), fullPage: true });
    await page.getByRole('radio', { name: 'EN', exact: true }).click();
    code = page.getByLabel('Order code',{exact:true}); phone=page.getByLabel('Last 4 digits of recipient phone',{exact:true});
    await page.getByRole('button', { name: 'Toggle light or dark theme' }).click();
    assert.equal(await page.locator('.tracking-page').getAttribute('data-theme'),'dark');
    await page.setViewportSize({ width:390,height:844 }); await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: path.join(outputs,'public-tracking-mobile.png'), fullPage: true });
    const storage = await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), state: history.state }));
    assert.deepEqual(storage.local.sort(), ['accessToken','hr-lang','hr-theme']); assert.deepEqual(storage.session,[]);
    assert.doesNotMatch(JSON.stringify(storage.state), /0012|VCN-/); assert.equal(new URL(page.url()).search,''); assert.equal(new URL(page.url()).hash,'');
    await code.fill('VCN-DRAFT-CHANGE'); assert.equal(await page.getByRole('heading',{name:'VCN-20261209-0001',exact:true}).count(),1);
    await page.bringToFront();
    mode='404'; await page.getByRole('button',{name:'Refresh',exact:true}).click();
    await page.getByText('Shipment unavailable or lookup information is incorrect.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('heading',{name:'VCN-20261209-0001',exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('accessToken')),'synthetic-stale-session');
    await code.fill('VCN-20261209-0001'); mode='429'; await phone.press('Enter');
    await page.getByText('Please wait before trying again.',{exact:false}).waitFor(); const count=calls.length;
    assert.equal(await page.getByRole('button',{name:'Track shipment',exact:true}).isDisabled(),true);
    await page.waitForTimeout(2300); assert.equal(calls.length,count,'initial 429 has no automatic lookup');
    mode='ok'; await page.getByRole('button',{name:'Retry',exact:true}).click();
    await page.getByRole('heading',{name:'VCN-20261209-0001',exact:true}).waitFor();
    mode='503'; await page.getByRole('button',{name:'Refresh',exact:true}).click();
    await page.getByText(/Unable to update/).waitFor(); assert.equal(await page.getByRole('heading',{name:'VCN-20261209-0001',exact:true}).count(),1);
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await page.waitForFunction(()=>document.querySelector('input[name="tracking-code"]')?.value==='');
    assert.equal(await page.getByRole('heading',{name:'VCN-20261209-0001',exact:true}).count(),0);
    await page.reload(); await page.getByLabel('Order code',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Order code',{exact:true}).inputValue(),''); assert.equal(await page.getByLabel('Last 4 digits of recipient phone',{exact:true}).inputValue(),'');
    assert.equal(await page.getByRole('heading',{name:'VCN-20261209-0001',exact:true}).count(),0);

    // Separate no-WebGL context: the surrounding overview/timeline must keep working.
    const fallback = await browser.newContext({ viewport:{width:390,height:844} });
    await fallback.addInitScript(() => { const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:original.call(this,type,...args)}; });
    await fallback.route('**/public/tracking/lookup', route=>route.fulfill({json:snapshot(),headers:{'Access-Control-Allow-Origin':'*'}}));
    const fp=await fallback.newPage();fp.on('pageerror',e=>errors.push(e.message));await fp.goto(base+'/tracking');
    await fp.getByLabel('Mã vận đơn',{exact:true}).fill('VCN-20261209-0001');await fp.getByLabel('4 số cuối SĐT người nhận',{exact:true}).fill('0012');
    await fp.getByRole('button',{name:'Tra cứu vận đơn',exact:true}).click(); await fp.getByText(/không hỗ trợ WebGL 2/).waitFor();
    await fp.getByRole('heading',{name:'Lịch sử hành trình',exact:true}).waitFor();await fallback.close();
    const guest=await browser.newContext();const gp=await guest.newPage(); await gp.goto(base+'/dashboard');
    await gp.waitForURL('**/login'); await guest.close();
    // Phase 5: Landing #lf hands off to /tracking via consume-once memory (no login redirect, no URL/storage persistence).
    const landing = await browser.newContext();
    const landingPrivate = [], landingLookups = [];
    await landing.route('**/api/v1/**', route => {
      const url = new URL(route.request().url()).pathname;
      if (url.endsWith('/pricing/current')) return route.fulfill({ status: 503, json: { message: 'Synthetic pricing unavailable' } });
      landingPrivate.push(url);
      return route.fulfill({ status: 401, json: { message: 'Synthetic private response' } });
    });
    await landing.route('**/public/tracking/lookup', route => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' } });
      landingLookups.push(req.postDataJSON());
      return route.fulfill({ json: snapshot(), headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
    });
    await landing.route('**/styles/positron', route => route.fulfill({ json: {
      version: 8, sources: {}, layers: [{ id: 'fixture-background', type: 'background', paint: { 'background-color': '#e7f1f1' } }],
    } }));
    const lp = await landing.newPage(); lp.on('pageerror', e => errors.push(e.message)); await lp.goto(base + '/');
    await lp.locator('#lf input').first().fill('vcn-20261209-0001');
    await lp.locator('#lf input').nth(1).fill('0901230012');
    await lp.locator('#lf button[type="submit"]').click();
    await lp.locator('#res').filter({ hasText: '4 chữ số cuối' }).waitFor();
    assert.equal(await lp.locator('#lf input').nth(1).inputValue(), '0901230012');
    assert.equal(landingLookups.length, 0);
    await lp.locator('#lf input').nth(1).fill('0012');
    await lp.locator('#lf button[type="submit"]').click();
    await lp.waitForURL('**/tracking');
    await lp.getByRole('heading', { name: 'VCN-20261209-0001', exact: true }).waitFor();
    assert.equal(landingPrivate.length, 0);
    assert.equal(landingLookups.length, 1);
    assert.deepEqual(landingLookups[0], { orderCode: 'VCN-20261209-0001', phoneLast4: '0012' });
    const handoffStorage = await lp.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), state: history.state, search: location.search, hash: location.hash }));
    assert.deepEqual(handoffStorage.session, []);
    assert.equal(handoffStorage.search, ''); assert.equal(handoffStorage.hash, '');
    assert.doesNotMatch(JSON.stringify(handoffStorage.state), /0012|VCN-/);
    assert.doesNotMatch(JSON.stringify(handoffStorage.local), /0012|VCN-/);
    await lp.reload();
    await lp.getByLabel('Mã vận đơn', { exact: true }).waitFor();
    assert.equal(await lp.getByRole('heading', { name: 'VCN-20261209-0001', exact: true }).count(), 0);
    await landing.close();
    assert.deepEqual(errors,[]);
    console.log('PASS actual /tracking + Landing handoff: strict form/Enter, duplicate prevention, stale account isolation, WebGL zoom/pan, mobile, VI/EN, light/dark, 404/429/503, memory handoff & reset and private guard.');
    console.log('Screenshots: test-results/public-tracking-desktop.png; test-results/public-tracking-mobile.png (SYNTHETIC FIXTURE).');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
