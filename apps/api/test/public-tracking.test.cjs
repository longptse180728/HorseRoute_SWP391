const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { performance } = require('node:perf_hooks');
const path = require('node:path');
require('reflect-metadata');
require('ts-node').register({ project: path.resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const { lookupSchema, snapshotSchema, normalizeRecipientPhone, officialRecipientPhone } = require('../src/features/public-tracking/public-tracking.validation');
const { PublicTrackingService, approvalEligible, encryptCheckinPhotoToken, decryptCheckinPhotoToken } = require('../src/features/public-tracking/public-tracking.service');
const { PublicTrackingRepository } = require('../src/features/public-tracking/public-tracking.repository');
const { RedisTrackingLimiter, TrackingThrottle } = require('../src/features/public-tracking/public-tracking-limiter');
const { createApp } = require('../src/app');
const { TokenService } = require('../src/shared/utils/jwt.util');
const { routeInputKey } = require('../src/features/trips/trip-route-plan');
const { BORDER_GATES } = require('../src/features/trips/border-gates');

const now = Date.parse('2026-12-09T12:00:00Z');
const approvedAt = '2026-12-08T00:00:00Z';
const input = { orderCode: 'VCN-20261209-0001', phoneLast4: '0012' };
function fixture() {
  const state = {
    order: { id: '11', status: 'IN_TRANSIT', recipientPhone: '+84 (90) 123-0012', bookingPhone: '84901230012',
      originCountry: 'VN', destinationCountry: 'KH', reviewedBy: '2', reviewedAt: approvedAt,
      tripId: '22', plannedBy: '4', plannedDepartureAt: '2026-12-09T01:00:00Z', plannedArrivalAt: '2026-12-09T10:00:00Z' },
    approvals: [{ actorId: '2', occurredAt: approvedAt, oldValue: '{"status":"PENDING"}',
      newValue: '{"status":"APPROVED","coordinatorId":"4"}' }],
    overview: { horseCount: 2, actualDepartureAt: '2026-12-09T01:02:00Z', actualArrivalAt: null,
      deliveredAt: null, lastMilestoneAt: '2026-12-09T02:00:00Z', privateNote: 'PRIVATE_NOTE' },
    events: [{ kind: 'DEPARTED', at: '2026-12-09T01:02:00Z', privateName: 'PRIVATE_PERSON' }],
    welfare: [{ conditionStatus: 'STABLE', loggedAt: '2026-12-09T02:00:00Z' }, { conditionStatus: null, loggedAt: null }],
    journey: null,
  };
  const calls = [];
  const reader = {};
  for (const name of ['order', 'approvals', 'overview', 'events', 'welfare', 'journey']) reader[name] = async (...args) => {
    calls.push([name, ...args]);
    if (name === 'order' && args[0] !== input.orderCode) return null;
    return structuredClone(state[name]);
  };
  const service = new PublicTrackingService({ read: work => work(reader) }, () => now);
  return { state, calls, service };
}

test('strict lookup contract: canonical ASCII code, exact suffix and no internal IDs', () => {
  assert.deepEqual(lookupSchema.parse({ orderCode: ' vcn-20261209-0001 ', phoneLast4: '0012' }), input);
  for (const phoneLast4 of [12, null, undefined, '012', '00012', ' 0012', '0012 ', '٠٠١٢', '0901230012', '0012\n']) {
    assert.equal(lookupSchema.safeParse({ orderCode: input.orderCode, phoneLast4 }).success, false);
  }
  for (const extra of ['orderId', 'tripId', 'customerId', 'phone', 'filters', '__proto__']) {
    const value = JSON.parse(JSON.stringify(input).slice(0, -1) + ',"' + extra + '":"11"}');
    assert.equal(lookupSchema.safeParse(value).success, false);
  }
  for (const orderCode of ['', 'ß', 'ſ', "VCN' OR 1=1", 'A'.repeat(21)]) {
    assert.equal(lookupSchema.safeParse({ orderCode, phoneLast4: '0012' }).success, false);
  }
});

test('recipient normalization rejects extensions/text and preserves zero suffix', () => {
  assert.equal(normalizeRecipientPhone('+84 (90) 123-0012'), '84901230012');
  for (const value of ['0901230012 ext 8', '0901230012x9', 'call 0901230012', '０９０１２３００１２',
    '(0901230012', '090)1230012', '09+01230012', '090()1230012', '0012', ' '.repeat(20), 901230012]) {
    assert.equal(normalizeRecipientPhone(value), null);
  }
  assert.equal(officialRecipientPhone('84901230012', '+84 (90) 123-0012'), '84901230012');
  assert.equal(officialRecipientPhone('0901230012', '0904560012'), null, 'same suffix does not excuse a full-number conflict');
  assert.equal(officialRecipientPhone('invalid', '0901230012'), null);
  assert.equal(officialRecipientPhone('   ', '0901230012'), null);
  assert.equal(officialRecipientPhone(null, '0901230012'), '0901230012');
  assert.equal(officialRecipientPhone('', '0901230012'), '0901230012');
});

test('eligible pair yields a safe, explicitly constructed snapshot; country-only labels, no geometry', async () => {
  const f = fixture(); const result = await f.service.lookup(input);
  assert.equal(result.status, 'IN_TRANSIT'); assert.equal(result.map, null);
  assert.equal(result.origin.label, 'Việt Nam'); assert.equal(result.destination.label, 'Campuchia');
  assert.deepEqual(result.refresh, { enabled: true, intervalSeconds: 60 });
  assert.equal(result.welfare.state, 'PARTIAL'); assert.equal(result.welfare.notReportedCount, 1);
  assert.equal(result.delay.kind, 'SCHEDULE_OVERDUE'); assert.equal(result.actualArrivalAt, null);
  assert.ok(snapshotSchema.safeParse(result).success);
  const json = JSON.stringify(result);
  assert.doesNotMatch(json, /PRIVATE|recipient|phone|tripId|horseId|customerId|notes|latitude|longitude/);
  assert.equal(snapshotSchema.safeParse({ ...result, recipientPhone: '***0012' }).success, false);
  assert.equal(snapshotSchema.safeParse({ ...result, welfare: { ...result.welfare, note: 'secret' } }).success, false);
  assert.deepEqual(f.calls.slice(2).map(call => call.slice(0, 3)), [
    ['overview', '11', '22'], ['events', '11', '22'], ['welfare', '11', '22'], ['journey', '11', '22'],
  ]);
});

test('well-formed failures use the same lookup/audit query pattern and never project data', async () => {
  for (const mutate of [f => { f.state.order = null; }, f => { f.state.order.recipientPhone = 'invalid'; },
    f => { f.state.order.status = 'PENDING'; }, f => { f.state.approvals = []; },
    f => { f.state.order.recipientPhone = '84901239999'; f.state.order.bookingPhone = '84901239999'; },
    f => { f.state.order.bookingPhone = '84909990012'; }]) {
    const f = fixture(); mutate(f);
    assert.equal(await f.service.lookup(input), null);
    assert.deepEqual(f.calls.map(call => call[0]), ['order', 'approvals']);
  }
  const f = fixture();
  assert.equal(await f.service.lookup({ ...input, orderCode: 'NONEXISTENT' }), null);
  assert.deepEqual(f.calls, [['order', 'NONEXISTENT'], ['approvals', '0']]);
});

test('phone changes invalidate old pairs on next request; JSON-only legacy is allowed', async () => {
  const f = fixture();
  assert.ok(await f.service.lookup(input));
  f.state.order.bookingPhone = '84901230034';
  assert.equal(await f.service.lookup(input), null, 'conflict must fail closed');
  f.state.order.recipientPhone = null;
  assert.equal(await f.service.lookup(input), null);
  assert.ok(await f.service.lookup({ ...input, phoneLast4: '0034' }));
});

test('approval policy requires coherent explicit approval; legacy/terminal do not bypass it', async () => {
  const delayed = fixture(); delayed.state.approvals[0].occurredAt = '2026-12-08T00:00:04Z';
  assert.ok(await delayed.service.lookup(input), 'audit insertion follows review and notification within the transaction');
  for (const status of ['APPROVED', 'PREPARING', 'READY', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'REJECTED']) {
    const f = fixture(); f.state.order.status = status;
    const result = await f.service.lookup(input); assert.ok(result, status);
    assert.equal(result.refresh.enabled, status === 'IN_TRANSIT');
    f.state.approvals = []; assert.equal(await f.service.lookup(input), null, status);
  }
  for (const status of ['DRAFT', 'PENDING', 'NEED_INFO', 'UNKNOWN']) {
    const f = fixture(); f.state.order.status = status; assert.equal(await f.service.lookup(input), null);
  }
  for (const mutate of [
    f => { f.state.approvals[0].newValue = 'broken json'; },
    f => { f.state.approvals[0].newValue = '{"status":"REJECTED"}'; },
    f => { f.state.approvals[0].oldValue = '{"status":"DRAFT"}'; },
    f => { f.state.approvals[0].actorId = '99'; },
    f => { f.state.approvals[0].occurredAt = '2026-12-10T00:00:00Z'; },
    f => { f.state.order.plannedBy = '99'; },
    f => { f.state.order.tripId = null; },
    f => { f.state.approvals.push(f.state.approvals[0]); },
    f => { f.state.approvals = Array(101).fill(f.state.approvals[0]); },
  ]) {
    const f = fixture(); mutate(f); assert.equal(approvalEligible(f.state.order, f.state.approvals, now), false);
  }
});

test('fixture failure timing sampling (does not certify live database timing)', async t => {
  for (const kind of ['missing-code', 'wrong-suffix', 'ineligible']) {
    const f = fixture(); const request = { ...input };
    if (kind === 'missing-code') request.orderCode = 'NONEXISTENT';
    if (kind === 'wrong-suffix') request.phoneLast4 = '9999';
    if (kind === 'ineligible') f.state.order.status = 'PENDING';
    const timings = [];
    for (let i = 0; i < 60; i++) {
      const start = performance.now(); assert.equal(await f.service.lookup(request), null);
      if (i >= 10) timings.push(performance.now() - start);
    }
    timings.sort((a,b) => a-b);
    t.diagnostic(`${kind}: fixture p50=${timings[25].toFixed(3)}ms p95=${timings[47].toFixed(3)}ms`);
  }
});

test('scope of five country routes, safe events, truncation and published welfare coverage', async () => {
  for (const [originCountry, destinationCountry] of [['VN','VN'], ['VN','KH'], ['KH','VN'], ['VN','CN'], ['CN','VN']]) {
    const f = fixture(); Object.assign(f.state.order, { originCountry, destinationCountry });
    const result = await f.service.lookup(input); assert.ok(result);
    assert.equal(result.international, originCountry !== destinationCountry);
    assert.equal(f.calls.find(call => call[0] === 'events')[3], originCountry !== destinationCountry);
  }
  const f = fixture(); f.state.order.destinationCountry = 'US'; assert.equal(await f.service.lookup(input), null);
  f.state.order.destinationCountry = 'KH'; f.state.events = [];
  f.state.welfare = [{ conditionStatus: null, loggedAt: null }, { conditionStatus: null, loggedAt: null }];
  let result = await f.service.lookup(input);
  assert.equal(result.map, null); assert.deepEqual(result.events, []); assert.equal(result.welfare.state, 'NOT_REPORTED');
  f.state.welfare = Array(2).fill({ conditionStatus: 'STABLE', loggedAt: approvedAt });
  assert.equal((await f.service.lookup(input)).welfare.state, 'REPORTED_STABLE');
  f.state.welfare[0] = { conditionStatus: 'OFF_FEED', loggedAt: approvedAt };
  result = await f.service.lookup(input); assert.equal(result.welfare.state, 'ATTENTION'); assert.equal(result.welfare.attentionCount, 1);
  f.state.events = Array(201).fill({ kind: 'WAYPOINT_CHECKIN', at: approvedAt });
  result = await f.service.lookup(input); assert.equal(result.events.length, 200); assert.equal(result.eventsTruncated, true);
});

test('repository uses bound exact lookup and scopes every projection; never reads device GPS or writes', async () => {
  const calls = []; const row = fixture().state.order;
  const db = { transaction: async (isolation, work) => {
    assert.equal(isolation, 'REPEATABLE READ');
    return work({ query: async (sql, params) => { calls.push({ sql, params }); return [{ ...row, bookingPhone: '"84901230012"' }]; } });
  } };
  await new PublicTrackingRepository(db).read(async reader => {
    const order = await reader.order("x' OR 1=1"); assert.equal(order.bookingPhone, '84901230012');
    await reader.approvals('11'); await reader.overview('11', '22');
    await reader.events('11', '22', false); await reader.welfare('11', '22');
  });
  assert.match(calls[0].sql, /o\.order_code=\? LIMIT 1/); assert.doesNotMatch(calls[0].sql, /OR 1=1/);
  assert.deepEqual(calls[0].params, ["x' OR 1=1"]);
  for (const { sql } of calls) assert.doesNotMatch(sql, /trip_positions|\b(?:UPDATE|INSERT|DELETE)\b|SELECT \*|full_name|body_temp|customer_note|storage_path/i);
  assert.deepEqual(calls[3].params, ['22','11',0,'22','11',0]);
  assert.match(calls[3].sql, /p\.kind<>'BORDER'/); assert.match(calls[3].sql, /t\.plan_status='APPROVED'/);
  assert.match(calls[4].sql, /report_status='SENT'/); assert.match(calls[4].sql, /send_to_customer=1/);
  assert.match(calls[4].sql, /ROW_NUMBER\(\) OVER/); assert.match(calls[4].sql, /corrects_log_id/);
});

test('Redis adapter fails closed and keeps normalized code and suffix out of stored keys', async () => {
  const missing = new RedisTrackingLimiter(); await assert.rejects(missing.total('127.0.0.1'), /unavailable/);
  const errors = new RedisTrackingLimiter({ status: 'ready', eval: async () => { throw new Error('secretRedisURL'); } });
  await assert.rejects(errors.total('127.0.0.1'), error => error.message === 'Public lookup limiter unavailable');
  const calls = [];
  const limiter = new RedisTrackingLimiter({ status: 'ready', eval: async (...args) => {
    calls.push(args); return args[3] === 'admit' ? [1, '[["i1",123]]'] : [1];
  } });
  await limiter.total('127.0.0.1'); const ticket = await limiter.admit('127.0.0.1', input.orderCode); await limiter.settle(ticket, true);
  assert.doesNotMatch(JSON.stringify(calls.map(call => call.slice(1))), /VCN-|phoneLast4|127\.0\.0\.1/);
  const specs = JSON.parse(calls[1][4]); assert.deepEqual(specs.map(spec => spec.slice(1)), [[10,60000],[5,900000],[5,900000]]);
  assert.equal(calls[2][5], '1'); assert.match(calls[2][6], /^s\d+$/);
  const throttled = new RedisTrackingLimiter({ status: 'ready', eval: async () => [0, 42] });
  await assert.rejects(throttled.total('ip'), error => error instanceof TrackingThrottle && error.retryAfter === 42);
});

test('HTTP public endpoint: exact contract, generic failures/headers, parser privacy, limiter and private guard', async () => {
  const f = fixture(); const logs = []; const prior = console.log; console.log = line => logs.push(String(line));
  const limiterCalls = []; let mode = 'ok';
  const limiter = {
    total: async ip => { limiterCalls.push(['total', ip]); if (mode === 'down') throw new Error('RedisSecret'); if (mode === 'throttle') throw new TrackingThrottle(31); },
    admit: async (ip, code) => { limiterCalls.push(['admit', ip, code]); return 'ticket'; },
    settle: async (ticket, success) => { limiterCalls.push(['settle', ticket, success]); },
  };
  const tokens = new TokenService('synthetic-public-tracking-test-secret-long-enough');
  const app = createApp({ services: { users: { getById: async () => null }, publicTracking: { service: f.service, limiter } }, tokens,
    corsOrigin: 'http://localhost:5173', production: true, requestLimit: 1000 });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const send = (body, headers = {}) => fetch(url + '/api/v1/public/tracking/lookup', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  try {
    let response = await send(input); assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store'); assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    const expected = { code: 'TRACKING_UNAVAILABLE', message: 'Không tìm thấy vận đơn hoặc thông tin tra cứu không chính xác.' };
    for (const body of [{ ...input, orderCode: 'UNKNOWN' }, { ...input, phoneLast4: '9999' }]) {
      response = await send(body); assert.equal(response.status, 404); assert.deepEqual(await response.json(), expected);
    }
    f.state.order.status = 'PENDING'; response = await send(input); assert.equal(response.status, 404); assert.deepEqual(await response.json(), expected);
    f.state.order.status = 'IN_TRANSIT';
    for (const body of ['{"phoneLast4":"SECRET', { ...input, orderId: '11' }, { ...input, phoneLast4: 12 }, '[' + '1,'.repeat(2000) + '0]']) {
      response = await send(body); assert.equal(response.status, 400); assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.doesNotMatch(await response.text(), /SECRET|phoneLast4|orderId|stack|SQL/i);
    }
    await send(input, { 'X-Forwarded-For': '8.8.8.8' });
    await send(input, { 'X-Forwarded-For': '1.1.1.1' });
    assert.equal(new Set(limiterCalls.filter(call => call[0] === 'total').map(call => call[1])).size, 1);
    mode = 'throttle'; response = await send(input); assert.equal(response.status, 429); assert.equal(response.headers.get('retry-after'), '31');
    mode = 'down'; response = await send(input); assert.equal(response.status, 503); assert.doesNotMatch(await response.text(), /RedisSecret/);
    mode = 'ok';
    assert.equal((await fetch(url + '/api/v1/orders')).status, 401);
    assert.equal((await fetch(url + '/api/v1/public/tracking/lookup')).status, 401, 'no public GET lookup');
    assert.equal((await fetch(url + '/api/v1/public/tracking/another')).status, 401);
    f.service.lookup = async () => ({ recipientPhone: 'PRIVATE_PHONE' });
    response = await send(input); assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /PRIVATE_PHONE|recipientPhone/);
    assert.doesNotMatch(logs.join('\n'), /VCN-|0012|9999|SECRET|phoneLast4|recipientPhone/);
  } finally {
    console.log = prior;
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  }
});

function safeJourney() {
  const gate = BORDER_GATES.MOC_BAI;
  const waypoint = (id, kind, latitude, longitude, extra = {}) => ({ id, kind, latitude, longitude,
    label: 'PRIVATE_LABEL', note: 'PRIVATE_NOTE', ...extra });
  const waypoints = [waypoint('origin', 'ORIGIN', 10, 105), waypoint('private-stop', 'REST_STOP', 10.5, 105.5),
    waypoint('exit', 'BORDER', gate.exit.latitude, gate.exit.longitude, { gateCode: gate.code, borderStage: 'ARRIVED' }),
    waypoint('entry', 'BORDER', gate.entry.latitude, gate.entry.longitude, { gateCode: gate.code, borderStage: 'CLEARED' }),
    waypoint('destination', 'DESTINATION', 12, 107)];
  const selectedRoute = { geometry: { type: 'LineString', coordinates: waypoints.map(p => [p.longitude, p.latitude]) },
    distanceM: 100000, durationS: 7200, provider: 'osrm', calculatedAt: '2026-12-07T00:00:00Z', inputKey: routeInputKey(waypoints) };
  return { orderId: '11', tripId: '22', planStatus: 'APPROVED', revision: 1, saveCount: 1,
    routePlan: { version: 1, waypoints, selectedRoute },
    savedPlan: { version: 1, waypoints, selectedRoute: { inputKey: selectedRoute.inputKey, calculatedAt: selectedRoute.calculatedAt,
      provider: selectedRoute.provider, distanceM: selectedRoute.distanceM, durationS: selectedRoute.durationS } },
    savedAt: '2026-12-07T00:01:00Z', approvedAt, approvedBy: '2', approvalActor: '2', reviewAt: approvedAt,
    reviewPlan: { planStatus: 'APPROVED', approvedAt, approvedBy: '2' }, legs: [{ id: '33' }],
    evidence: [{ legId: '33', waypointId: null, kind: 'DEPARTED', at: '2026-12-09T01:00:00Z' },
      { legId: '33', waypointId: 'exit', kind: 'CHECKIN', at: '2026-12-09T02:00:00Z' },
      { legId: '33', waypointId: 'entry', kind: 'CHECKIN', at: '2026-12-09T03:00:00Z' }],
  };
}

test('public map: approved stored route geometry, checkpoints and safe origin/destination labels', async () => {
  const f = fixture(); f.state.journey = safeJourney();
  f.state.order.originCity = 'Tỉnh Lâm Đồng'; f.state.order.destinationCity = 'Phnom Penh';
  const snapshot = await f.service.lookup(input); const map = snapshot.map;
  assert.ok(map); assert.equal(snapshotSchema.safeParse(snapshot).success, true);
  assert.equal(map.coverage, 'PUBLIC_CHECKPOINTS_ONLY');
  assert.equal(map.plannedSegments.length, 1); assert.equal(map.confirmedSegments.length, 1);
  assert.equal(map.confirmedSegments[0].evidence, 'CHECKIN');
  assert.equal(map.waypoints.length, 5);
  assert.equal(map.waypoints[0].label, 'Lâm Đồng'); assert.equal(map.waypoints[4].label, 'Phnom Penh');
  assert.equal(map.position.confirmedAt, '2026-12-09T03:00:00.000Z');
  assert.doesNotMatch(JSON.stringify(map), /PRIVATE-ORIGIN|PRIVATE-DEST|origin_address|waypointId|legId|tripId/);
  assert.ok(map.plannedSegments[0].coordinates.length >= 2);
});

test('map fails closed on missing/unapproved/mismatched revision, audit, scope or unsupported route version', async () => {
  for (const mutate of [
    f => { f.state.journey = null; }, f => { f.state.journey.routePlan = null; },
    f => { f.state.journey.planStatus = 'DRAFT'; }, f => { f.state.journey.revision = 2; },
    f => { f.state.journey.routePlan.version = 2; }, f => { f.state.journey.tripId = 'OTHER'; },
    f => { f.state.journey.orderId = 'OTHER'; }, f => { f.state.journey.approvalActor = 'OTHER'; },
    f => { f.state.journey.savedPlan = null; }, f => { f.state.journey.reviewPlan = 'invalid'; },
    f => { f.state.journey.savedAt = '2026-12-09T01:00:00Z'; },
    f => { f.state.journey.routePlan.selectedRoute.inputKey = '0'.repeat(64); },
    f => { f.state.journey.legs.push({ id: 'OTHER' }); },
  ]) {
    const f = fixture(); f.state.journey = safeJourney(); mutate(f);
    assert.equal((await f.service.lookup(input)).map, null);
  }
});

test('map marker changes only after valid checkpoint evidence, upcoming point stays unconfirmed', async () => {
  const f = fixture(); f.state.journey = safeJourney();
  f.state.journey.evidence.pop();
  const before = (await f.service.lookup(input)).map;
  assert.equal(before.confirmedSegments.length, 1);
  assert.equal(before.waypoints.find(p => p.borderStage === 'CLEARED').confirmedAt, null);
  assert.equal(before.position.lat, BORDER_GATES.MOC_BAI.exit.latitude);
  assert.deepEqual((await f.service.lookup(input)).map, before, 'same evidence must produce identical map');
  f.state.journey.evidence.push({ legId: 'OTHER', waypointId: 'entry', kind: 'CHECKIN', at: '2026-12-09T03:00:00Z' });
  assert.deepEqual((await f.service.lookup(input)).map, before, 'foreign leg cannot move marker');
  f.state.journey.evidence.push({ legId: '33', waypointId: 'entry', kind: 'CHECKIN', at: '2026-12-07T03:00:00Z' });
  assert.deepEqual((await f.service.lookup(input)).map, before, 'old plan evidence cannot move marker');
  f.state.journey.evidence.push({ legId: '33', waypointId: 'entry', kind: 'CHECKIN', at: '2026-12-09T03:00:00Z' });
  const after = (await f.service.lookup(input)).map;
  assert.equal(after.position.lat, BORDER_GATES.MOC_BAI.entry.latitude);
  assert.ok(after.confirmedSegments[0].coordinates.length >= before.confirmedSegments[0].coordinates.length);
});

test('approved route preserves intermediate road vertices and border gate metadata', async () => {
  const f = fixture(); f.state.journey = safeJourney();
  const line = f.state.journey.routePlan.selectedRoute.geometry.coordinates;
  line.splice(3, 0, [106.145, 11.080]);
  const map = (await f.service.lookup(input)).map;
  assert.ok(map);
  assert.equal(map.plannedSegments.length, 1);
  assert.ok(map.plannedSegments[0].coordinates.some(c => c[0] === 106.145 && c[1] === 11.080));
  assert.equal(map.waypoints.filter(p => p.kind === 'BORDER').length, 2);
});

test('duplicate stored vertices do not duplicate segments; JSON key ordering is not an audit mismatch', async () => {
  const f = fixture(); f.state.journey = safeJourney();
  const line = f.state.journey.routePlan.selectedRoute.geometry.coordinates;
  line.splice(3, 0, [...line[2]]);
  f.state.journey.routePlan.waypoints = f.state.journey.routePlan.waypoints.map(p => Object.fromEntries(Object.entries(p).reverse()));
  const map = (await f.service.lookup(input)).map;
  assert.ok(map); assert.equal(map.plannedSegments.length, 1); assert.equal(map.confirmedSegments.length, 1);
});

test('domestic approved trips project route map without border waypoints; delivered/cancelled retain history', async () => {
  const f = fixture(); f.state.journey = safeJourney(); f.state.order.destinationCountry = 'VN';
  const domestic = (await f.service.lookup(input)).map;
  assert.ok(domestic);
  assert.equal(domestic.plannedSegments.length, 1);
  assert.equal(domestic.waypoints.some(p => p.kind === 'BORDER'), false);
  f.state.order.destinationCountry = 'KH';
  for (const status of ['DELIVERED', 'CANCELLED']) {
    f.state.order.status = status; const snapshot = await f.service.lookup(input);
    assert.ok(snapshot.map); assert.equal(snapshot.refresh.enabled, false);
  }
});

test('journey repository scopes plan, audit and evidence queries without route cache/providers/device positions', async () => {
  const calls = []; const source = safeJourney();
  const db = { transaction: async (_isolation, work) => work({ query: async (sql, params) => {
    calls.push({ sql, params });
    return calls.length === 1 ? [source] : calls.length === 2 ? source.legs : source.evidence;
  } }) };
  const data = await new PublicTrackingRepository(db).read(reader => reader.journey('11', '22'));
  assert.equal(data.tripId, '22'); assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.match(call.sql, /t\.id=\? AND t\.order_id=\?/);
    assert.doesNotMatch(call.sql, /trip_positions|location_routes|UPDATE|INSERT|DELETE/);
    assert.deepEqual(call.params.slice(0, 2), ['22', '11']);
  }
  assert.match(calls[0].sql, /route_plan_revision/); assert.match(calls[0].sql, /SAVE_ROUTE_PLAN/);
  assert.match(calls[0].sql, /REVIEW_PLAN/);
});

test('transport IP normalization supports direct IPv4, mapped IPv4 and IPv6 /56 budgets', () => {
  const { ipKeyGenerator } = require('express-rate-limit');
  assert.equal(ipKeyGenerator('::ffff:127.0.0.1', 56), ipKeyGenerator('127.0.0.1', 56));
  assert.equal(ipKeyGenerator('2001:db8:1234:5600::1', 56), ipKeyGenerator('2001:db8:1234:56ff::2', 56));
  assert.notEqual(ipKeyGenerator('2001:db8:1234:5600::1', 56), ipKeyGenerator('2001:db8:1234:5700::1', 56));
});

test('repository exception and aborted HTTP request settle their own reservation after work completes', async () => {
  const express = require('express');
  const { publicTrackingRoutes } = require('../src/features/public-tracking/public-tracking.routes');
  const pending = new Set(); const outcomes = []; let serial = 0; let notifySettled;
  const limiter = { total: async () => {}, admit: async () => { const ticket = String(++serial); pending.add(ticket); return ticket; },
    settle: async (ticket, success) => { assert.ok(pending.delete(ticket)); outcomes.push(success); notifySettled?.(); } };
  const service = { lookup: async () => { throw new Error('PRIVATE_SQL_ERROR'); } };
  const server = express().use('/api/v1/public/tracking', publicTrackingRoutes({ service, limiter })).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const send = signal => fetch(`http://127.0.0.1:${server.address().port}/api/v1/public/tracking/lookup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal,
  });
  try {
    const response = await send(); assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /PRIVATE_SQL_ERROR/); assert.equal(pending.size, 0); assert.deepEqual(outcomes, [false]);
    let entered; let complete;
    const started = new Promise(resolve => { entered = resolve; });
    const settled = new Promise(resolve => { notifySettled = resolve; });
    service.lookup = () => { entered(); return new Promise(resolve => { complete = resolve; }); };
    const abort = new AbortController(); const request = send(abort.signal);
    await started; assert.equal(pending.size, 1); abort.abort();
    await assert.rejects(request, { name: 'AbortError' });
    complete(null); await settled;
    assert.equal(pending.size, 0); assert.deepEqual(outcomes, [false, false]);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});

test('encrypted v2 check-in photo tokens: round-trip, unique IV, no plaintext IDs, tampering and expiry return null', () => {
  const t1 = encryptCheckinPhotoToken('9007199254740993', '11', '22', now);
  const t2 = encryptCheckinPhotoToken('9007199254740993', '11', '22', now);
  assert.notEqual(t1, t2, 'each token must use a fresh random IV');
  assert.match(t1, /^v2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  for (const seg of t1.split('.')) {
    const plain = Buffer.from(seg, 'base64url').toString('utf8');
    assert.equal(plain.includes('9007199254740993'), false);
    assert.equal(plain.includes('CHECKIN'), false);
  }
  assert.deepEqual(decryptCheckinPhotoToken(t1, now + 60_000), { a: '9007199254740993', o: '11', t: '22' });
  assert.equal(decryptCheckinPhotoToken(t1, now + 15 * 60 * 1000 + 1), null, 'expired token rejected');

  const flipChar = s => (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
  const [ver, iv, ct, tag] = t1.split('.');
  assert.equal(decryptCheckinPhotoToken(`v1.${iv}.${ct}.${tag}`, now), null);
  assert.equal(decryptCheckinPhotoToken(`${ver}.${flipChar(iv)}.${ct}.${tag}`, now), null);
  assert.equal(decryptCheckinPhotoToken(`${ver}.${iv}.${flipChar(ct)}.${tag}`, now), null);
  assert.equal(decryptCheckinPhotoToken(`${ver}.${iv}.${ct}.${flipChar(tag)}`, now), null);
  assert.equal(decryptCheckinPhotoToken(`${iv}.${ct}`, now), null);
});

test('public check-in photos: exact sourceKind/sourceId mapping, max 5 limit, and CARE/CHECKIN scope isolation', async () => {
  const f = fixture();
  f.state.events = [
    { kind: 'DELIVERED', at: '2026-12-09T05:00:00Z', sourceKind: 'MILESTONE', sourceId: '10' },
    { kind: 'WAYPOINT_CHECKIN', at: '2026-12-09T03:00:00Z', waypointLabel: 'Trạm nghỉ 1', waypointKind: 'REST_STOP', sourceKind: 'WAYPOINT_CHECKIN', sourceId: '10' },
    { kind: 'DEPARTED', at: '2026-12-09T01:02:00Z', sourceKind: 'MILESTONE', sourceId: '9' },
  ];
  const checkinRows = [
    { attachmentId: '101', sourceKind: 'MILESTONE', sourceId: '9', uploadedAt: '2026-12-09T01:02:00Z' },
    { attachmentId: '102', sourceKind: 'WAYPOINT_CHECKIN', sourceId: '10', uploadedAt: '2026-12-09T03:00:00Z' },
    ...[1, 2, 3, 4, 5, 6].map(i => ({ attachmentId: String(200 + i), sourceKind: 'MILESTONE', sourceId: '10', uploadedAt: '2026-12-09T05:00:00Z' })),
  ];
  const carePhotoRows = [{ attachmentId: '501', activityType: 'FEED', horseName: 'H1', performedAt: '2026-12-09T02:00:00Z' }];
  const fileCalls = [];
  const reader = {
    order: async () => structuredClone(f.state.order),
    orderById: async () => structuredClone(f.state.order),
    approvals: async () => structuredClone(f.state.approvals),
    overview: async () => structuredClone(f.state.overview),
    events: async () => structuredClone(f.state.events),
    welfare: async () => structuredClone(f.state.welfare),
    care: async () => [],
    carePhotos: async () => carePhotoRows,
    checkinPhotos: async () => checkinRows,
    journey: async () => null,
    carePhotoFile: async (...args) => { fileCalls.push(['care', ...args]); return null; },
    checkinPhotoFile: async (...args) => { fileCalls.push(['checkin', ...args]); return null; },
  };
  const service = new PublicTrackingService({ read: work => work(reader) }, () => now);
  const snap = await service.lookup(input);
  assert.ok(snap);
  assert.ok(snapshotSchema.safeParse(snap).success);
  // reverse() puts DEPARTED at index 0, WAYPOINT_CHECKIN(10) at 1, DELIVERED(10) at 2
  assert.equal(snap.events[0].photos.length, 1);
  assert.equal(snap.events[1].photos.length, 1);
  assert.equal(snap.events[2].photos.length, 5, 'capped at 5 photos per event');
  assert.notEqual(snap.events[1].photos[0].key, snap.events[2].photos[0].key);

  // Both border sides and legacy customs evidence stay attached to their own source event.
  for (const [sourceId, borderStage] of [['31', 'ARRIVED'], ['32', 'CLEARED']]) {
    f.state.events.push({ kind: 'WAYPOINT_CHECKIN', at: '2026-12-09T06:00:00Z', waypointLabel: 'Mộc Bài', waypointKind: 'BORDER', borderStage, sourceKind: 'WAYPOINT_CHECKIN', sourceId });
    checkinRows.push({ attachmentId: `8${sourceId}`, sourceKind: 'WAYPOINT_CHECKIN', sourceId, uploadedAt: '2026-12-09T06:00:00Z' });
  }
  f.state.events.push({ kind: 'CUSTOMS_CLEARED', at: '2026-12-09T07:00:00Z', sourceKind: 'MILESTONE', sourceId: '33' });
  checkinRows.push({ attachmentId: '833', sourceKind: 'MILESTONE', sourceId: '33', uploadedAt: '2026-12-09T07:00:00Z' });
  const borderSnapshot = await service.lookup(input);
  assert.ok(snapshotSchema.safeParse(borderSnapshot).success);
  for (const [title, attachmentId] of [['Đã đến cửa khẩu Mộc Bài', '831'], ['Đã qua cửa khẩu Mộc Bài', '832'], ['Đã hoàn tất thông quan', '833']]) {
    const event = borderSnapshot.events.find(e => e.title === title);
    assert.equal(event.photos.length, 1);
    const token = event.photos[0].url.split('/').pop();
    assert.equal(decryptCheckinPhotoToken(token, now).a, attachmentId);
  }

  const checkinToken = snap.events[0].photos[0].url.split('/').pop();
  const careToken = snap.care.photos[0].url.split('/').pop();
  await service.photo(checkinToken);
  await service.photo(careToken);
  assert.deepEqual(fileCalls, [
    ['checkin', '101', '11', '22'],
    ['care', '501', '11', '22'],
  ], 'strict scope isolation: never fallback across CARE and CHECKIN branches');

  // Re-verify order eligibility at retrieval time: revoked approval must reject valid v2 token
  f.state.approvals = [];
  assert.equal(await service.photo(checkinToken), null);
});

test('public check-in repository SQL enforces order/trip scope, eligible milestones, and single-parent isolation', async () => {
  const queries = [];
  const db = { transaction: async (_iso, work) => work({ query: async (sql, params) => { queries.push({ sql, params }); return []; } }) };
  const repo = new PublicTrackingRepository(db);
  await repo.read(async r => {
    await r.checkinPhotos('11', '22');
    await r.checkinPhotoFile('99', '11', '22');
  });
  assert.equal(queries.length, 2);
  for (const q of queries) {
    assert.match(q.sql, /a\.file_type IN \('JPG','PNG'\)/);
    assert.match(q.sql, /a\.horse_log_id IS NULL AND a\.incident_id IS NULL AND a\.care_activity_id IS NULL/);
    assert.match(q.sql, /m\.milestone_type='DEPARTED' AND l\.seq_no=1/);
    assert.match(q.sql, /p\.kind IN \('REST_STOP','BORDER'\)/);
    assert.match(q.sql, /dest\.location_type IN \('REST_STOP','BORDER'\)/);
    assert.match(q.sql, /m\.milestone_type='CUSTOMS_CLEARED' AND dest\.location_type='BORDER'/);
  }
});

test('HTTP GET /public/tracking/photos/:token serves valid encrypted check-in photo and rejects tampered/missing with 404', async () => {
  const fs = require('fs');
  const os = require('os');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-checkin-photo-'));
  const fileKey = '11111111-2222-3333-4444-555555555555';
  const jpgPath = path.join(tmpDir, fileKey);
  fs.writeFileSync(jpgPath, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
  const prevStorage = process.env.DOCUMENT_STORAGE_DIR;
  process.env.DOCUMENT_STORAGE_DIR = tmpDir;
  const f = fixture();
  const reader = {
    orderById: async id => (id === '11' ? structuredClone(f.state.order) : null),
    approvals: async () => structuredClone(f.state.approvals),
    checkinPhotoFile: async (attId, ordId, tripId) => (attId === '777' && ordId === '11' && tripId === '22'
      ? { storagePath: fileKey, fileType: 'JPG' } : null),
  };
  const service = new PublicTrackingService({ read: work => work(reader) }, () => now);
  const limiter = { total: async () => {}, admit: async () => 't', settle: async () => {} };
  const tokens = new TokenService('synthetic-public-tracking-test-secret-long-enough');
  const app = createApp({ services: { users: { getById: async () => null }, publicTracking: { service, limiter } }, tokens,
    corsOrigin: 'http://localhost:5173', production: true, requestLimit: 1000 });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const validToken = encryptCheckinPhotoToken('777', '11', '22', now);
    const okRes = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/public/tracking/photos/${validToken}`);
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('content-type'), 'image/jpeg');
    assert.equal(okRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(okRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(okRes.headers.get('x-content-type-options'), 'nosniff');

    const badOrderToken = encryptCheckinPhotoToken('777', '999', '22', now);
    assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/v1/public/tracking/photos/${badOrderToken}`)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/v1/public/tracking/photos/v2.bad.token.here`)).status, 404);
  } finally {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    if (prevStorage === undefined) delete process.env.DOCUMENT_STORAGE_DIR;
    else process.env.DOCUMENT_STORAGE_DIR = prevStorage;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
