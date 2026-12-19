const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { bundle } = require('./journey-fixtures.cjs');
const { snapshot } = require('./public-tracking-fixtures.cjs');
let Controller, ErrorType, api, input, Form, Overview, Welfare, handoff;
before(async () => {
  const styles = { name: 'no-css', setup(b) { b.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' })); } };
  const errors = { name: 'same-bundle-error-identity', setup(b) {
    b.onLoad({ filter: /public-tracking\.controller\.ts$/ }, ({ path: file }) => ({
      contents: fs.readFileSync(file,'utf8') + '\nexport { PublicTrackingError } from "./public-tracking.api";', loader: 'ts', resolveDir: path.dirname(file),
    }));
  } };
  const modules = await Promise.all([bundle('src/features/public-tracking/public-tracking.controller.ts', [errors]), bundle('src/features/public-tracking/public-tracking.api.ts'),
    bundle('src/features/public-tracking/lookup-input.ts'), bundle('src/features/public-tracking/PublicLookupForm.tsx'),
    bundle('src/features/public-tracking/PublicShipmentOverview.tsx'), bundle('src/features/public-tracking/PublicWelfareSummary.tsx', [styles]),
    bundle('src/features/public-tracking/public-tracking-handoff.ts')]);
  Controller = modules[0].PublicTrackingController;
  ErrorType = modules[0].PublicTrackingError;
  api = modules[1]; input = modules[2]; Form = modules[3].default; Overview = modules[4].default; Welfare = modules[5].default; handoff = modules[6];
});
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
function fixture() {
  let now = 0, serial = 0; const timers = new Map(), calls = [];
  const controller = new Controller({ now: () => now,
    later: (run, delay) => { const id = ++serial; timers.set(id, { at: now + delay, run }); return id; }, cancel: id => timers.delete(id),
    request: (pair, signal) => new Promise((resolve, reject) => calls.push({ pair, signal, resolve, reject })),
  });
  return { controller, calls, timers, async tick(ms) {
    const target = now + ms;
    while (true) {
      const due = [...timers.entries()].sort((a,b) => a[1].at-b[1].at).find(([, t]) => t.at <= target);
      if (!due) break; now = due[1].at; timers.delete(due[0]); due[1].run(); await flush();
    }
    now = target; await flush();
  }, async success(index = calls.length-1, value = snapshot()) { calls[index].resolve(value); await flush(); },
    async fail(kind, retryAfterMs = 0) { calls.at(-1).reject(new ErrorType(kind, retryAfterMs)); await flush(); } };
}

test('input contract: exact leading-zero suffix, no full-phone truncation, no Unicode/coercion or unknown normalization', () => {
  assert.deepEqual(input.validateLookup(' vcn-20261209-0001 ', '0012'), { ok: true, pair: { orderCode: 'VCN-20261209-0001', phoneLast4: '0012' } });
  for (const value of ['012', '00012', '0901230012', ' 0012', '0012 ', '٠٠١٢', 12, null]) assert.equal(input.validateLookup('VCN-X', value).ok, false);
  for (const code of ['ß', 'ſ', 'A'.repeat(21), 'WITH SPACE', 'A'.repeat(41)]) assert.equal(input.validateLookup(code, '0012').ok, false);
});

test('public API sends only POST body, omits cookies/JWT/cache/referrer and supports AbortSignal', async () => {
  let capture;
  const client = api.createPublicTrackingClient('/api/v1/', async (url, options) => {
    capture = { url, options }; return new Response(JSON.stringify(snapshot()), { headers: { 'Content-Type': 'application/json' } });
  });
  const abort = new AbortController(); const result = await client({ orderCode: 'vcn-x', phoneLast4: '0012', orderId: 'PRIVATE' }, abort.signal);
  assert.equal(capture.url, '/api/v1/public/tracking/lookup'); assert.equal(capture.options.method, 'POST');
  assert.deepEqual(JSON.parse(capture.options.body), { orderCode: 'VCN-X', phoneLast4: '0012' });
  assert.equal(capture.options.credentials, 'omit'); assert.equal(capture.options.cache, 'no-store'); assert.equal(capture.options.referrerPolicy, 'no-referrer');
  assert.equal(capture.options.signal, abort.signal); assert.deepEqual(Object.keys(capture.options.headers), ['Content-Type']);
  assert.equal(result.status, 'IN_TRANSIT');
});

test('API errors are generic without body/config/cause/credentials; retry-after seconds and HTTP date are supported', async () => {
  for (const [status, kind] of [[400,'invalid'],[404,'unavailable'],[429,'throttled'],[503,'server'],[401,'server']]) {
    const client = api.createPublicTrackingClient('/api/v1', async () => new Response('SECRET phoneLast4 SQL details', { status, headers: { 'Retry-After': '120' } }));
    await assert.rejects(client({ orderCode: 'VCN-X', phoneLast4: '0012' }, new AbortController().signal), error => {
      assert.equal(error.kind, kind); assert.equal(error.retryAfterMs, 120000);
      assert.doesNotMatch(String(error) + JSON.stringify(error), /SECRET|phoneLast4|0012|VCN-X|SQL|config|cause/); return true;
    });
  }
  assert.equal(api.retryAfterMs('Thu, 01 Jan 1970 00:02:00 GMT', 0), 120000);
  assert.equal(api.retryAfterMs('nonsense', 0), 0);
  assert.throws(() => api.readSnapshot({ message: 'SECRET' }), /Public tracking request failed/);
});

test('one polling owner: no request before submit, 60s after completion, no overlap/manual duplicates', async () => {
  const f = fixture(); assert.equal(f.calls.length, 0);
  f.controller.submit('VCN-A','0012'); assert.equal(f.calls.length, 1);
  assert.equal(f.controller.submit('VCN-A','0012'), false); assert.equal(f.controller.refresh(), false);
  await f.tick(5000); await f.success(); assert.equal(f.timers.size, 1);
  await f.tick(59999); assert.equal(f.calls.length, 1); await f.tick(1); assert.equal(f.calls.length, 2);
  await f.tick(90000); assert.equal(f.calls.length, 2); assert.equal(f.controller.refresh(), false);
  await f.success(); assert.equal(f.timers.size, 1);
  assert.equal(f.controller.refresh(), true); assert.equal(f.timers.size, 0); assert.equal(f.calls.length, 3);
});

test('only IN_TRANSIT auto-polls; ready and terminal history allow manual single-flight refresh', async () => {
  for (const status of ['APPROVED','PREPARING','READY','DELIVERED','CANCELLED','REJECTED']) {
    const f = fixture(); f.controller.submit('VCN-A','0012'); await f.success(0, snapshot(status));
    await f.tick(600000); assert.equal(f.calls.length, 1, status); assert.equal(f.timers.size, 0);
    assert.equal(f.controller.refresh(), true); assert.equal(f.controller.refresh(), false);
  }
});

test('new lookup aborts old generation, clears old snapshot and ignores late response/timer', async () => {
  const f = fixture(); f.controller.submit('VCN-A','0012'); f.controller.submit('VCN-B','0034');
  assert.equal(f.calls[0].signal.aborted, true); assert.equal(f.controller.getState().snapshot, null);
  await f.success(0); assert.equal(f.controller.getState().snapshot, null); assert.equal(f.timers.size, 0);
  await f.success(1); assert.equal(f.controller.getState().verifiedCode, 'VCN-B');
  f.controller.submit('VCN-C','0056'); assert.equal(f.controller.getState().verifiedCode, null); assert.equal(f.timers.size, 0);
});

test('dispose/pagehide cleanup and StrictMode effect replay never start duplicate requests', async () => {
  const f = fixture(); f.controller.mount(); f.controller.dispose(); f.controller.mount();
  assert.equal(f.calls.length, 0); f.controller.submit('VCN-A','0012'); f.controller.clear();
  assert.equal(f.calls[0].signal.aborted, true); assert.equal(f.controller.getState().snapshot, null);
  await f.success(0); assert.equal(f.timers.size, 0); assert.equal(f.controller.refresh(), false);
  f.controller.submit('VCN-B','0012'); await f.success(1); f.controller.dispose(); await f.tick(600000);
  assert.equal(f.calls.length, 2); assert.equal(f.timers.size, 0);
  assert.doesNotMatch(JSON.stringify(f.controller.getState()), /0012|phoneLast4/);
});

test('hidden tab pauses timers/in-flight work and visible resume schedules at most one request', async () => {
  const f = fixture(); f.controller.submit('VCN-A','0012'); await f.success();
  f.controller.setHidden(true); await f.tick(120000); assert.equal(f.calls.length, 1);
  f.controller.setHidden(false); await f.tick(0); assert.equal(f.calls.length, 2);
  f.controller.setHidden(false); assert.equal(f.calls.length, 2);
  f.controller.setHidden(true); assert.equal(f.calls[1].signal.aborted, true); await f.success(1);
  f.controller.setHidden(false); await f.tick(60000); assert.equal(f.calls.length, 3);
});

test('404 clears verified snapshot and active pair; 400 stops automatic retry', async () => {
  const f = fixture(); f.controller.submit('VCN-A','0012'); await f.success();
  f.controller.refresh(); await f.fail('unavailable');
  assert.equal(f.controller.getState().phase, 'unavailable'); assert.equal(f.controller.getState().snapshot, null);
  assert.equal(f.controller.getState().verifiedCode, null); assert.equal(f.controller.refresh(), false);
  await f.tick(600000); assert.equal(f.calls.length, 2);
  f.controller.submit('VCN-B','0012'); await f.fail('invalid'); await f.tick(600000);
  assert.equal(f.controller.getState().phase, 'invalid'); assert.equal(f.calls.length, 3);
});

test('429 observes cooldown for automatic/manual/new-code lookup; unknown initial status never auto-retries', async () => {
  const f = fixture(); f.controller.submit('VCN-A','0012'); await f.success();
  f.controller.refresh(); await f.fail('throttled', 180000);
  const kept = f.controller.getState().snapshot;
  assert.ok(kept); assert.equal(f.controller.refresh(), false); await f.tick(179999); assert.equal(f.calls.length, 2);
  await f.tick(1); assert.equal(f.calls.length, 3); await f.success();
  const initial = fixture(); initial.controller.submit('VCN-A','0012'); await initial.fail('throttled', 120000);
  initial.controller.submit('VCN-B','0034'); assert.equal(initial.calls.length, 1);
  await initial.tick(120000); assert.equal(initial.calls.length, 1); assert.equal(initial.controller.refresh(), true);
  assert.equal(initial.calls[1].pair.orderCode, 'VCN-B');
});

test('network/server errors freeze the verified generation; backoff is 60s–5min and honors longer Retry-After', async () => {
  const f = fixture(); f.controller.submit('VCN-A','0012'); await f.success();
  const kept = f.controller.getState().snapshot; f.controller.refresh();
  for (const delay of [60000,120000,240000,300000,300000]) {
    await f.fail('network'); assert.equal(f.controller.getState().snapshot, kept);
    assert.equal(f.controller.getState().verifiedCode, 'VCN-A'); assert.equal(f.controller.getState().phase, 'stale');
    const count = f.calls.length; await f.tick(delay-1); assert.equal(f.calls.length, count);
    await f.tick(1); assert.equal(f.calls.length, count+1);
  }
  await f.fail('server', 600000); const count = f.calls.length;
  await f.tick(300000); assert.equal(f.calls.length, count); await f.tick(300000); assert.equal(f.calls.length, count+1);
  const initial = fixture(); initial.controller.submit('VCN-X','0012'); await initial.fail('server');
  await initial.tick(600000); assert.equal(initial.calls.length, 1); assert.equal(initial.controller.getState().snapshot, null);
});

test('hidden/resume respects Retry-After, pagehide clears pair and terminal snapshots never acquire retry polling', async () => {
  const f = fixture(); f.controller.submit('VCN-A','0012'); await f.success(); f.controller.refresh(); await f.fail('throttled',120000);
  f.controller.setHidden(true); await f.tick(60000); f.controller.setHidden(false); await f.tick(59999);
  assert.equal(f.calls.length,2); await f.tick(1); assert.equal(f.calls.length,3);
  await f.success(2,snapshot('DELIVERED')); f.controller.refresh(); await f.fail('network'); await f.tick(600000);
  assert.equal(f.calls.length,4); f.controller.clear(); assert.equal(f.controller.refresh(),false);
});

test('form has accessible text/numeric inputs, no maxLength suffix truncation, no persistent or URL-bound values', () => {
  const html = renderToStaticMarkup(React.createElement(Form, { onLookup: () => true }));
  assert.match(html, /4 số cuối SĐT người nhận/); assert.match(html, /inputMode="numeric"/); assert.match(html, /autoComplete="off"/);
  assert.doesNotMatch(html, /maxLength="4"|type="number"|action=.*\?/);
  const files = ['public-tracking.controller.ts','public-tracking.api.ts','usePublicTracking.ts','PublicLookupForm.tsx'];
  for (const file of files) assert.doesNotMatch(fs.readFileSync(path.resolve(__dirname,'../src/features/public-tracking',file),'utf8'), /localStorage|sessionStorage|history\.state|console\.|lib\/axios|useAuth/);
});

test('form opens with the pair handed over from the landing page, and stays empty without one', () => {
  const draw = initial => renderToStaticMarkup(React.createElement(Form, { initial, onLookup: () => true }));
  const filled = draw({ orderCode: 'VCN-20261209-0001', phoneLast4: '0012' });
  assert.match(filled, /name="tracking-code"[^>]*value="VCN-20261209-0001"/); assert.match(filled, /name="tracking-suffix"[^>]*value="0012"/);
  assert.equal((draw(null).match(/value=""/g) || []).length, 2);
});

test('overview/welfare are localized public-only historical data, including missing and attention states', () => {
  const data = snapshot(); data.privateNote = 'PRIVATE';
  const overview = renderToStaticMarkup(React.createElement(Overview, { snapshot: data, orderCode: 'VCN-A', language: 'en' }));
  assert.match(overview, /Planned arrival|Actual arrival|In transit/); assert.doesNotMatch(overview, /PRIVATE|IN_TRANSIT|phoneLast4/);
  const html = renderToStaticMarkup(React.createElement(Welfare, {
    welfare: data.welfare,
    care: {
      summary: { meals: 1, waterLiters: 5, rests: 0, restMinutes: 0 },
      items: [{ key: 'care-0', activityType: 'FEED', horseName: 'Ánh Sao', detail: 'cỏ khô', performedAt: '2026-12-09T09:00:00Z' }],
      photos: [{ key: 'photo-0', url: '/public/tracking/photos/tok.sig', activityType: 'FEED', horseName: 'Ánh Sao', performedAt: '2026-12-09T09:00:00Z' }],
    },
    language: 'vi',
  }));
  assert.match(html, /Nhật ký chăm sóc ngựa/);
  assert.match(html, /Ảnh trong chuyến/);
  assert.match(html, /\/public\/tracking\/photos\/tok\.sig/);
  assert.doesNotMatch(html, /Tình trạng ngựa/);
});

test('memory handoff is consume-once, rejects invalid credentials and never touches persistent storage or URL', () => {
  assert.equal(handoff.consumePublicTrackingHandoff(), null);
  assert.equal(handoff.setPublicTrackingHandoff('VCN-20261209-0001', '0901230012'), null);
  assert.equal(handoff.setPublicTrackingHandoff('VCN-20261209-0001', ' 0012'), null);
  assert.equal(handoff.consumePublicTrackingHandoff(), null);
  const stored = handoff.setPublicTrackingHandoff(' vcn-20261209-0001 ', '0012');
  assert.deepEqual(stored, { orderCode: 'VCN-20261209-0001', phoneLast4: '0012' });
  assert.deepEqual(handoff.consumePublicTrackingHandoff(), { orderCode: 'VCN-20261209-0001', phoneLast4: '0012' });
  assert.equal(handoff.consumePublicTrackingHandoff(), null);
  handoff.setPublicTrackingHandoff('VCN-20261209-0001', '0012');
  handoff.clearPublicTrackingHandoff();
  assert.equal(handoff.consumePublicTrackingHandoff(), null);
  const src = fs.readFileSync(path.resolve(__dirname, '../src/features/public-tracking/public-tracking-handoff.ts'), 'utf8');
  assert.doesNotMatch(src, /localStorage|sessionStorage|history\.state|document\.cookie|location\./);
});

test('Landing lookup uses recipient phone labels, no maxLength suffix truncation and no private order lookup', () => {
  const markup = fs.readFileSync(path.resolve(__dirname, '../src/features/home/LandingMarkup.tsx'), 'utf8');
  const page = fs.readFileSync(path.resolve(__dirname, '../src/features/home/LandingPage.tsx'), 'utf8');
  const behavior = fs.readFileSync(path.resolve(__dirname, '../src/features/home/landing-v7.behavior.js'), 'utf8');
  assert.match(markup, /4 số cuối SĐT người nhận/);
  assert.match(markup, /VCN-20261209-0001/);
  assert.doesNotMatch(markup, /4 số cuối số điện thoại người đặt|maxLength=\{4\}/);
  assert.match(page, /setPublicTrackingHandoff/);
  assert.match(page, /navigate\('\/tracking'\)/);
  assert.doesNotMatch(page, /\/login\?order=|account\.phone|\/orders'/);
  assert.doesNotMatch(behavior, /inputs\[1\]\.value\.trim\(\)/);
});

test('Customer OrderCodeCopy provides inline copy and share helper without phone digits', () => {
  const copySrc = fs.readFileSync(path.resolve(__dirname, '../src/features/customer/OrderCodeCopy.tsx'), 'utf8');
  const detailSrc = fs.readFileSync(path.resolve(__dirname, '../src/features/customer/CustomerOrderDetail.tsx'), 'utf8');
  const workspaceSrc = fs.readFileSync(path.resolve(__dirname, '../src/features/orders/OrdersWorkspace.tsx'), 'utf8');
  assert.match(copySrc, /Chia sẻ mã đơn; người nhận dùng 4 số cuối số điện thoại người nhận để tra cứu\./);
  assert.match(copySrc, /writeText\(orderCode\)/);
  assert.doesNotMatch(copySrc, /phoneLast4|recipient_phone|recipientPhone/);
  assert.match(detailSrc, /<OrderCodeCopy orderCode=\{d\.order_code\}/);
  assert.match(workspaceSrc, /<OrderCodeCopy orderCode=\{detail\.order_code\}/);
});
