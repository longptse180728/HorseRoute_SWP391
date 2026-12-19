const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { bundle, now, customerCases, publicMap } = require('./journey-fixtures.cjs');
process.env.TZ = 'Asia/Ho_Chi_Minh';

// Execute the actual renderer with provider/control doubles: no WebGL, external services or private APIs.
const maps = { name: 'map-provider-test-double', setup(build) {
  build.onResolve({ filter: /^react$/, namespace: 'journey-double' }, () => ({ path: 'react', external: true }));
  build.onResolve({ filter: /^react-map-gl\/maplibre$/ }, () => ({ path: 'provider', namespace: 'journey-double' }));
  build.onResolve({ filter: /^\.\/BaseMap$/ }, () => ({ path: 'base', namespace: 'journey-double' }));
  build.onLoad({ filter: /.*/, namespace: 'journey-double' }, ({ path: kind }) => ({
    loader: 'js', contents: kind === 'provider' ? `
      const React=require('react');
      exports.Source=({children,...p})=>{globalThis.__journeyCapture.sources.push(p);return React.createElement(React.Fragment,null,children)};
      exports.Layer=p=>{globalThis.__journeyCapture.layers.push(p);return null};
      exports.Marker=({children,...p})=>{globalThis.__journeyCapture.markers.push(p);return React.createElement('span',null,children)};
    ` : `
      const React=require('react');
      module.exports=React.forwardRef(function Base({children,onLoad,...p},ref){
        const c=globalThis.__journeyCapture;c.base=p;
        ref.current={getContainer:()=>({clientWidth:700,clientHeight:470}),jumpTo:p=>c.view={kind:'point',...p},
          fitBounds:(bounds,options)=>c.view={kind:'bounds',bounds,options}};
        onLoad?.({target:{getLayer:()=>undefined}});return React.createElement('div',null,children);
      });
    `,
  }));
} };
const styles = { name: 'ignore-css-in-node', setup(build) {
  build.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' }));
} };
const icons = { name: 'ignore-icons-in-node', setup(build) {
  build.onResolve({ filter: /^@phosphor-icons\/react(\/.*)?$/ }, () => ({ path: 'icons', namespace: 'journey-icons' }));
  build.onLoad({ filter: /^icons$/, namespace: 'journey-icons' }, () => ({ loader: 'js', contents: 'module.exports = new Proxy({}, { get: () => () => null });' }));
} };
let adapter, customerAdapter, renderer, customerMap, customerTimeline, publicTimeline, publicMapView;
before(async () => {
  [adapter, customerAdapter, renderer, customerMap, customerTimeline, publicTimeline, publicMapView] = await Promise.all([
    bundle('src/features/journey/public-journey-adapter.ts'), bundle('src/features/journey/customer-map-adapter.ts'),
    bundle('src/features/trackmap/JourneyRouteMap.tsx', [maps]), bundle('src/features/trackmap/CustomerRouteMap.tsx', [maps]),
    bundle('src/features/tracking/customer/CustomerJourneyTimeline.tsx', [styles, icons]),
    bundle('src/features/journey/PublicJourneyTimeline.tsx', [styles]),
    bundle('src/features/journey/PublicJourneyMap.tsx', [styles, maps]),
  ]);
});
function draw(Component, props) {
  globalThis.__journeyCapture = { sources: [], layers: [], markers: [] };
  const html = renderToStaticMarkup(React.createElement(Component, props));
  return { ...globalThis.__journeyCapture, html };
}
function timeline() {
  return { international: true, plannedDepartureAt: '2026-12-10T02:00:00Z', actualDepartureAt: null,
    plannedArrivalAt: '2026-12-10T10:00:00Z', actualArrivalAt: null, deliveredAt: null, eventsTruncated: false,
    events: [{ key: 'unused-private-id', kind: 'DEPARTED', title: 'PRIVATE_STAFF_NAME', at: '2026-12-09T08:00:00Z', note: 'RAW_NOTE' },
      { key: 'checkpoint', kind: 'WAYPOINT_CHECKIN', title: 'PRIVATE_NOTE', at: '2026-12-09T09:00:00Z' },
      { key: 'customs', kind: 'CUSTOMS_CLEARED', title: 'CUSTOMS', at: '2026-12-09T10:00:00Z' }] };
}

test('public adapter preserves disconnected planned/confirmed features and publishes only explicit coordinates', () => {
  const data = publicMap(); data.privateRoute = [[90, 9], [91, 9]]; data.phoneLast4 = '0012'; data.orderCode = 'SECRET-CODE';
  const model = adapter.publicMapModel(data);
  const view = draw(renderer.default, { model });
  assert.equal(view.sources[0].data.features.length, 2); assert.equal(view.sources[1].data.features.length, 1);
  assert.deepEqual(view.sources[0].data.features.map(f => f.geometry.coordinates), data.plannedSegments.map(s => s.coordinates));
  assert.deepEqual(view.sources[1].data.features[0].geometry.coordinates, data.confirmedSegments[0].coordinates);
  assert.notEqual(view.layers[1].paint['line-color'], view.layers[2].paint['line-color']);
  assert.equal(view.markers.length, 2, 'null origin coordinates must not become a marker');
  assert.deepEqual(view.view.bounds, [[106.14, 11.077], [107.01, 12.01]]);
  assert.equal(view.base.scrollZoom, false); assert.equal(view.base.dragRotate, false);
  assert.doesNotMatch(JSON.stringify(view), /SECRET-CODE|0012|privateRoute|origin_address|safe-1|confirmed-1/);
  assert.match(view.html, /crm-truck/);
  assert.doesNotMatch(view.html, /Live GPS/);
});

test('no segment concatenation, fallback geometry or synthetic confirmation', () => {
  const data = publicMap(); data.confirmedSegments = []; data.position = null;
  const model = adapter.publicMapModel(data); const view = draw(renderer.default, { model });
  assert.equal(view.sources[0].data.features.length, 2); assert.equal(view.sources[1].data.features.length, 0);
  assert.equal(model.position, null); assert.equal(model.confirmed.length, 0);
  data.plannedSegments[0].coordinates.splice(1, 0, [NaN, 1]);
  assert.equal(adapter.publicMapModel(data).planned.length, 1, 'drop malformed whole segment, never bridge missing vertex');
});

test('single checkpoint centers existing viewport with no polyline or missing-position substitute', () => {
  const data = publicMap(); data.plannedSegments = []; data.confirmedSegments = []; data.position = null;
  const model = adapter.publicMapModel(data); const view = draw(renderer.default, { model });
  assert.equal(view.sources[0].data.features.length, 0); assert.equal(view.markers.length, 1);
  assert.deepEqual(view.view.center, [106.149, 11.077]); assert.equal(view.view.zoom, 10);
  assert.equal(model.position, null);
});

test('checkpoint marker and viewport remain stable with unchanged evidence, update with new checkpoint', () => {
  const data = publicMap(); const original = adapter.publicMapModel(data);
  data.fetchedAt = new Date(now + 3600000).toISOString();
  const same = adapter.publicMapModel(data);
  assert.deepEqual(same.position, original.position); assert.equal(same.fitKey, original.fitKey);
  data.position = { lat: 12.01, lng: 107.01, label: 'Mốc công khai mới', confirmedAt: '2026-12-09T11:00:00Z' };
  const updated = adapter.publicMapModel(data); assert.notDeepEqual(updated.position, original.position);
  assert.notEqual(updated.fitKey, original.fitKey);
});

test('public map null/empty/disabled-WebGL fallback is independent and coverage notice is VI/EN', () => {
  assert.equal(adapter.publicMapModel(null), null);
  const empty = publicMap(); empty.plannedSegments = []; empty.confirmedSegments = []; empty.waypoints = []; empty.position = null;
  for (const map of [null, empty]) {
    const html = draw(publicMapView.default, { map }).html;
    assert.match(html, /Chưa có dữ liệu bản đồ được phép công bố/);
    assert.doesNotMatch(html, /chưa khởi hành|sẵn sàng|SECRET/);
  }
  const vi = draw(publicMapView.default, { map: publicMap() }).html;
  const en = draw(publicMapView.default, { map: publicMap(), language: 'en' }).html;
  assert.ok(vi.includes(adapter.coverageNotice.vi)); assert.ok(en.includes(adapter.coverageNotice.en));
  assert.match(vi, /WebGL 2/); assert.doesNotMatch(vi, /Live GPS/);
});

test('React marker labels escape backend text, public keys never enter the provider unchanged', () => {
  const data = publicMap(); data.waypoints[1].label = '<img src=x onerror=alert(1)>';
  data.waypoints[1].key = 'PRIVATE_INTERNAL_ID';
  const view = draw(renderer.default, { model: adapter.publicMapModel(data) });
  assert.match(view.html, /&lt;img/);
  // Ảnh duy nhất được phép là icon xe của ứng dụng; nhãn từ backend không được thành thẻ thật.
  const images = view.html.match(/<img[^>]*>/g) || [];
  assert.equal(images.length, 1); assert.match(images[0], /^<img src="\/brand\/truck-marker\.png" alt="" aria-hidden="true"/);
  assert.doesNotMatch(view.html, /PRIVATE_INTERNAL_ID/);
});

test('Customer renderer keeps original layer IDs, complete-leg colors, stop icons, truck and viewport policy', () => {
  const map = { tripId: 'trip-private', orderStatus: 'IN_TRANSIT', legs: [
    { id: 'leg-a', coordinates: [[106,10],[107,11]], status: 'COMPLETED', mode: 'ROAD' },
    { id: 'leg-b', coordinates: [[107,11],[108,12]], status: 'AT_STOP', mode: 'AIR' },
    { id: 'leg-c', coordinates: [[108,12],[109,13]], status: 'MOVING', mode: 'STRAIGHT' },
  ], stops: [{ locationId: 'a', name: 'Điểm A', lng: 106, lat: 10 }, { locationId: 'b', name: 'Điểm B', lng: 109, lat: 13 }],
    position: { source: 'ESTIMATED', lng: 108.5, lat: 12.5, label: 'Mốc của khách' } };
  const view = draw(customerMap.default, { map }); const model = customerAdapter.customerMapModel(map);
  assert.deepEqual(view.sources.map(s => s.id), ['customer-route', 'customer-route-done']);
  assert.deepEqual(view.sources[0].data.features.map(f => f.properties.id), ['leg-a','leg-b','leg-c']);
  assert.deepEqual(view.sources[1].data.features.map(f => f.properties.id), ['leg-a','leg-b','leg-c']);
  const progressed = view.sources[1].data.features[2].geometry.coordinates;
  assert.deepEqual(progressed[0], [108,12]);
  assert.ok(Math.abs(progressed[1][0] - 108.5) < 1e-8 && Math.abs(progressed[1][1] - 12.5) < 1e-8, 'active route is confirmed through the latest driver checkpoint');
  assert.deepEqual(view.layers.map(l => l.paint['line-color']), ['#0b3b42','#ffffff','#f7d98b','#f7d98b','#0b3b42','#d18e12','#d18e12']);
  assert.deepEqual(view.layers.slice(2,4).map(l => l.filter), [['==',['get','mode'],'ROAD'],['!=',['get','mode'],'ROAD']], 'road and estimated/air legs use different strokes');
  assert.match(view.html, /drm-stop is-start/); assert.match(view.html, /drm-stop is-end/); assert.match(view.html, /Điểm A · điểm gửi/);
  assert.match(view.html, /drm-vehicle crm-truck is-running is-estimated/);
  assert.equal(view.base.scrollZoom, true); assert.deepEqual(view.view.bounds, [[106,10],[109,13]]);
  const moved = structuredClone(map); moved.position.lng = 110;
  assert.equal(customerAdapter.customerMapModel(moved).fitKey, model.fitKey, 'Customer marker change does not force viewport refit');
});

test('Customer timeline HTML matches five reviewed baselines including ETA and border semantics', () => {
  const golden = JSON.parse(fs.readFileSync(path.join(__dirname, 'customer-journey-baseline.json'), 'utf8'));
  for (const [name, data] of Object.entries(customerCases())) {
    assert.equal(draw(customerTimeline.default, { timeline: data, now }).html, golden[name], name);
  }
});

test('public actual milestones/check-ins retain timestamps and omit private staff, notes and input titles', () => {
  const data = timeline(); const html = draw(publicTimeline.default, { timeline: data }).html;
  assert.match(html, /Đã khởi hành/); assert.match(html, /Đã xác nhận điểm hành trình/); assert.match(html, /Đã thông quan/);
  for (const event of data.events) assert.ok(html.includes(`dateTime="${event.at}"`));
  assert.doesNotMatch(html, /PRIVATE|RAW_NOTE|unused-private-id/);
  const events = adapter.publicJourneyEvents(data, 'vi');
  assert.equal(events[0].at, '2026-12-09T10:00:00Z'); assert.equal(events.every(e => e.detail === null), true);
});

test('public planned/actual times stay distinct: no extra ETA day or milestones inferred from planned time', () => {
  const data = timeline(); data.events = [];
  let html = draw(publicTimeline.default, { timeline: data }).html;
  assert.match(html, /Khởi hành dự kiến/); assert.match(html, /Đến dự kiến/);
  assert.doesNotMatch(html, /Đến thực tế|Khởi hành thực tế|2026-12-11/);
  assert.equal(adapter.publicJourneyEvents(data, 'vi').length, 0);
  data.actualArrivalAt = '2026-12-10T11:00:00Z';
  html = draw(publicTimeline.default, { timeline: data }).html;
  assert.match(html, /Đến thực tế/); assert.ok(html.includes(data.actualArrivalAt));
});

test('public domestic, international, empty and terminal history render independently of map availability', () => {
  const data = timeline(); data.international = false;
  assert.doesNotMatch(draw(publicTimeline.default, { timeline: data }).html, /Đã thông quan/);
  data.international = true;
  assert.match(draw(publicTimeline.default, { timeline: data, language: 'en' }).html, /Customs cleared|Journey checkpoint confirmed/);
  data.events = []; assert.match(draw(publicTimeline.default, { timeline: data }).html, /Chưa có mốc hành trình được phép công bố/);
  data.events = [{ kind: 'DELIVERED', key: 'terminal', title: 'DELIVERED', at: '2026-12-09T11:30:00Z' }];
  data.deliveredAt = data.events[0].at; data.eventsTruncated = true;
  const html = draw(publicTimeline.default, { timeline: data }).html;
  assert.match(html, /Đã giao/); assert.match(html, /các mốc gần nhất/);
});

test('public component dependency graphs contain no private fetch/auth, backend runtime or public lookup state', () => {
  for (const module of [publicMapView, publicTimeline]) {
    assert.doesNotMatch(module.__inputs.join('\n'), /tracking\.api|customer-map-adapter|CustomerTripMap|AuthProvider|lib[\\/]axios|apps[\\/]api|public-tracking\.api/);
  }
  const file = fs.readFileSync(path.resolve(__dirname, '../src/features/customer/CustomerTripMap.tsx'), 'utf8');
  assert.match(file, /trackingApi\.customerOrderMap\(orderId\)/); assert.match(file, /60_000/);
});
