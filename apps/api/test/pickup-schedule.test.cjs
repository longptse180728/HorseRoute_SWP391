require('reflect-metadata');
require('ts-node').register({ project: require('path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { OrdersService } = require('../src/features/orders/orders.service');
const { draftOrderSchema, orderSchema } = require('../src/features/orders/orders.validation');
const { TripsService } = require('../src/features/trips/trips.service');
const { TripsRepository } = require('../src/features/trips/trips.repository');
const { buildAutoRoutePlan } = require('../src/features/trips/trip-autoplan');
const { DEFAULT_AUTOPLAN_PARAMS } = require('../src/features/trips/route-autoplan');
const { TrackingService } = require('../src/features/tracking/tracking.service');
const { MilestoneType, LegStatus, OrderStatus, PlanStatus, CrewRole } = require('@my-project/shared');

const vn = (isoLocal) => new Date(`${isoLocal}+07:00`);
const customer = { id: '10', role: 'CUSTOMER' };
const manager = { id: '20', role: 'MANAGER' };
const coordinator = { id: '30', role: 'COORDINATOR' };
const specialist = { id: '40', role: 'SPECIALIST' };
const driver = { id: '40', role: 'DRIVER_ESCORT' };

function validBooking(pickupTime = '08:00 – 10:00') {
  return {
    sender: { name: 'A', phone: '0901234567', address: '123 Đường A', city: 'Hà Nội', ward: 'Ba Đình', identityNumber: '012345678901', country: 'VN' },
    recipient: { name: 'B', phone: '0907654321', address: '456 Đường B', city: 'TP.HCM', ward: 'Quận 1', identityNumber: '098765432109', country: 'VN' },
    pickupTime,
    vehicleClass: 'LIGHT',
    vehicleCapacity: 2,
    distanceKm: 200,
    durationDays: 1,
    insurance: 'NONE',
    feed: 'STANDARD',
    extraStall: false,
    water: 'EVERY_2_HOURS',
    waterRounds: 2,
    border: '',
    documentLanguage: '',
    customsCode: '',
    importPermit: '',
    paymentMethod: 'BANK',
    termsAccepted: true,
  };
}

function makeOrderPayload(overrides = {}) {
  return {
    originAddress: 'Trại A',
    originCountry: 'VN',
    destinationAddress: 'Trại B',
    destinationCountry: 'VN',
    desiredDepartureDate: '2026-12-10',
    specialRequirements: '',
    booking: validBooking('08:00 – 10:00'),
    horses: [{ name: 'Chiến Mã', passportNo: 'HP-001', breed: 'Arabian', sex: 'Đực' }],
    ...overrides,
  };
}

/** In-memory Orders DB mock supporting transaction rollback, audit_logs and PUT-before-submit simulations. */
function createOrderHarness({ status = 'DRAFT', payload = makeOrderPayload(), submitAudits = [], now = vn('2026-12-10T09:00:00.000') } = {}) {
  const state = {
    order: {
      id: '101',
      order_code: 'VCN-20261210-0001',
      customer_id: customer.id,
      status,
      origin_address: payload.originAddress ?? null,
      origin_country: payload.originCountry ?? null,
      destination_address: payload.destinationAddress ?? null,
      destination_country: payload.destinationCountry ?? null,
      desired_departure_date: payload.desiredDepartureDate ?? null,
      special_requirements: payload.specialRequirements ?? null,
      booking_details: payload.booking ? JSON.stringify(payload.booking) : null,
      draft_payload: JSON.stringify(payload),
    },
    audits: [...submitAudits],
    notifications: [],
    horses: [{ id: '501', order_id: '101', owner_id: customer.id, name: 'Chiến Mã', passport_no: 'HP-001', order_status: 'NORMAL' }],
    trips: [],
  };

  let currentNow = now;
  const makeExecutor = (txState) => ({
    query: async (sql, params = []) => {
      if (sql.startsWith('SELECT * FROM orders WHERE id=?')) return [{ ...txState.order }];
      if (sql.startsWith('SELECT * FROM horses WHERE order_id=?')) return txState.horses.map((h) => ({ ...h }));
      if (sql.includes("FROM audit_logs WHERE entity_type='ORDER' AND entity_id=? AND action='SUBMIT'")) {
        const latest = [...txState.audits].filter((a) => a.action === 'SUBMIT').pop();
        return latest ? [latest] : [];
      }
      if (sql.startsWith('SELECT * FROM customer_horse_profiles WHERE passport_no=?')) return [];
      if (sql.startsWith('SELECT f.id FROM customer_profile_files')) return [{ id: 1 }];
      if (sql.startsWith('INSERT INTO customer_horse_profiles')) return { insertId: 1 };
      if (sql.includes('FROM horses h JOIN orders o ON o.id=h.order_id')) return [];
      if (sql.startsWith('UPDATE horses SET')) return { affectedRows: 1 };
      if (sql.startsWith('INSERT INTO horses')) return { insertId: 502 };
      if (sql.startsWith('DELETE FROM horses')) return { affectedRows: 1 };
      if (sql.startsWith('UPDATE orders SET booking_details=?')) {
        txState.order.booking_details = params[0];
        return { affectedRows: 1 };
      }
      if (sql.startsWith('UPDATE orders SET origin_address=?')) {
        txState.order.origin_address = params[0];
        txState.order.origin_country = params[1];
        txState.order.destination_address = params[2];
        txState.order.destination_country = params[3];
        txState.order.desired_departure_date = params[4];
        txState.order.special_requirements = params[5];
        txState.order.draft_payload = params[6];
        return { affectedRows: 1 };
      }
      if (sql.startsWith("UPDATE orders SET status='PENDING'")) {
        txState.order.status = 'PENDING';
        txState.order.draft_payload = null;
        return { affectedRows: 1 };
      }
      if (sql.includes("FROM users WHERE role='MANAGER'")) return [{ id: manager.id }];
      if (sql.startsWith('INSERT INTO notifications')) {
        txState.notifications.push({ recipient: params[0], event: params[1], content: params[2] });
        return { insertId: txState.notifications.length };
      }
      if (sql.startsWith('INSERT INTO audit_logs')) {
        txState.audits.push({ id: txState.audits.length + 1, action: params[2], old_value: params[3], new_value: params[4], reason: params[5] });
        return { insertId: txState.audits.length };
      }
      // For Manager review
      if (sql.includes("role='COORDINATOR'")) return [{ id: coordinator.id }];
      if (sql.includes('FROM document_types')) {
        return [
          { id: '11', name: 'Hộ chiếu ngựa (Horse Passport)', has_expiry: 0 },
          { id: '12', name: 'Chứng nhận tiêm phòng cúm ngựa (Equine Influenza)', has_expiry: 1 },
          { id: '13', name: 'Kết quả xét nghiệm EIA (Coggins test)', has_expiry: 1 },
        ];
      }
      if (sql.startsWith('INSERT INTO documents')) return { affectedRows: 1 };
      if (sql.includes('FROM documents d JOIN horses h')) return [];
      if (sql.includes("role='SPECIALIST'")) return [{ id: specialist.id }];
      if (sql.startsWith('UPDATE orders SET requirements_snapshot=?')) return { affectedRows: 1 };
      if (sql.startsWith('INSERT INTO trips')) { txState.trips.push({ orderId: params[0], coordinatorId: params[1] }); return { insertId: 901 }; }
      if (sql.startsWith('UPDATE orders SET status=?,manager_note=?')) { txState.order.status = params[0]; return { affectedRows: 1 }; }
      if (sql.startsWith('SELECT d.*')) return [];
      if (sql.startsWith('SELECT full_name,email')) return [{ full_name: 'Khách', email: 'k@example.com', phone: '0901234567' }];
      if (sql.startsWith('SELECT a.id,a.occurred_at')) return [];
      return [];
    },
  });

  const db = {
    query: (...args) => makeExecutor(state).query(...args),
    manager: makeExecutor(state),
    transaction: async (work) => {
      // Snapshot for real rollback verification
      const clone = JSON.parse(JSON.stringify(state));
      const result = await work(makeExecutor(clone));
      Object.assign(state, clone);
      return result;
    },
  };

  const service = new OrdersService(db, undefined, () => currentNow);
  return { state, service, setNow: (d) => { currentNow = d; } };
}

test('Order submit enforces exact 09:59:59.999 (allow) vs 10:00:00.000 (reject) and UTC+7 day boundary', async () => {
  // 09:59:59.999 VN -> ONGOING -> allowed
  const ok = createOrderHarness({ now: vn('2026-12-10T09:59:59.999') });
  const res = await ok.service.submit(customer, '101');
  assert.equal(res.status, 'PENDING');
  assert.equal(ok.state.audits.filter((a) => a.action === 'SUBMIT').length, 1);

  // 10:00:00.000 VN -> EXPIRED -> rejected 400 and NO SUBMIT audit written (rollback)
  const expired = createOrderHarness({ now: vn('2026-12-10T10:00:00.000') });
  await assert.rejects(
    () => expired.service.submit(customer, '101'),
    (e) => e.getStatus() === 400 && /đã kết thúc/.test(e.getResponse().fields['booking.pickupTime']),
  );
  assert.equal(expired.state.audits.filter((a) => a.action === 'SUBMIT').length, 0);
  assert.equal(expired.state.order.status, 'DRAFT');

  // 01:00:00 VN on 2026-12-10 (still 2026-12-09T18:00:00Z in UTC):
  // Submitting 2026-12-09 MUST be rejected as past date!
  const earlyVn = createOrderHarness({
    payload: makeOrderPayload({ desiredDepartureDate: '2026-12-09', booking: validBooking('15:00 – 17:00') }),
    now: new Date('2026-12-09T18:00:00.000Z'),
  });
  await assert.rejects(
    () => earlyVn.service.submit(customer, '101'),
    (e) => e.getStatus() === 400 && Boolean(e.getResponse().fields.desiredDepartureDate),
  );
  assert.equal(earlyVn.state.audits.length, 0);
});

test('Order submit blocks invalid/non-existent dates, missing booking/pickupTime and out-of-list slots', async () => {
  // Non-existent date
  const badDate = createOrderHarness({ payload: makeOrderPayload({ desiredDepartureDate: '2026-02-30' }) });
  await assert.rejects(() => badDate.service.submit(customer, '101'), (e) => e.getStatus() === 400);

  // Direct API bypass: missing booking
  const noBooking = createOrderHarness({ payload: makeOrderPayload({ booking: undefined }) });
  await assert.rejects(
    () => noBooking.service.submit(customer, '101'),
    (e) => e.getStatus() === 400 && Boolean(e.getResponse().fields['booking.pickupTime']),
  );

  // Direct API bypass: empty pickupTime
  const emptySlot = createOrderHarness({ payload: makeOrderPayload({ booking: validBooking('') }) });
  await assert.rejects(
    () => emptySlot.service.submit(customer, '101'),
    (e) => e.getStatus() === 400 && Boolean(e.getResponse().fields['booking.pickupTime']),
  );

  // Out-of-list slot
  const fakeSlot = createOrderHarness({ payload: makeOrderPayload({ booking: validBooking('07:00 – 09:00') }) });
  await assert.rejects(
    () => fakeSlot.service.submit(customer, '101'),
    (e) => e.getStatus() === 400 && /không hợp lệ/.test(e.getResponse().fields['booking.pickupTime']),
  );

  // Client cannot inject lastSubmittedSchedule into strict DTO schemas
  assert.equal(draftOrderSchema.safeParse({ ...makeOrderPayload(), lastSubmittedSchedule: { desiredDepartureDate: '2026-12-10', pickupTime: '08:00 – 10:00' } }).success, false);
  assert.equal(orderSchema.safeParse({ ...makeOrderPayload(), lastSubmittedSchedule: { desiredDepartureDate: '2026-12-10', pickupTime: '08:00 – 10:00' } }).success, false);
});

test('NEED_INFO resubmit: allows unchanged expired schedule, blocks changes/multi-PUT bypass/missing or corrupt audit log', async () => {
  const validAudit = {
    id: 1,
    action: 'SUBMIT',
    new_value: JSON.stringify({ status: 'PENDING', desiredDepartureDate: '2026-12-10', booking: validBooking('08:00 – 10:00') }),
  };

  // 1. Unchanged schedule after slot expired (10:15 VN) -> ALLOWED, and detail() exposes lastSubmittedSchedule
  const kept = createOrderHarness({
    status: 'NEED_INFO',
    payload: makeOrderPayload({ desiredDepartureDate: '2026-12-10', booking: validBooking('08:00-10:00') }),
    submitAudits: [validAudit],
    now: vn('2026-12-10T10:15:00.000'),
  });
  const detail = await kept.service.detail(customer, '101');
  assert.deepEqual(detail.lastSubmittedSchedule, { desiredDepartureDate: '2026-12-10', pickupTime: '08:00 – 10:00' });
  const resubmitted = await kept.service.submit(customer, '101');
  assert.equal(resubmitted.status, 'PENDING');

  // 2. Multi-PUT bypass attempt: PUT twice overwriting orders table with expired 06:00-08:00, then submit -> BLOCKED via audit_logs!
  const multiPut = createOrderHarness({
    status: 'NEED_INFO',
    payload: makeOrderPayload({ desiredDepartureDate: '2026-12-10', booking: validBooking('08:00 – 10:00') }),
    submitAudits: [validAudit],
    now: vn('2026-12-10T10:15:00.000'),
  });
  await multiPut.service.save(customer, makeOrderPayload({ desiredDepartureDate: '2026-12-10', booking: validBooking('06:00 – 08:00') }), '101');
  await multiPut.service.save(customer, makeOrderPayload({ desiredDepartureDate: '2026-12-10', booking: validBooking('06:00 – 08:00') }), '101');
  await assert.rejects(
    () => multiPut.service.submit(customer, '101'),
    (e) => e.getStatus() === 400 && /đã kết thúc/.test(e.getResponse().fields['booking.pickupTime']),
  );

  // 3. Attempting to strip booking/pickupTime on NEED_INFO to bypass -> BLOCKED 400
  const stripped = createOrderHarness({
    status: 'NEED_INFO',
    payload: makeOrderPayload({ booking: undefined }),
    submitAudits: [validAudit],
    now: vn('2026-12-10T10:15:00.000'),
  });
  await assert.rejects(
    () => stripped.service.submit(customer, '101'),
    (e) => e.getStatus() === 400 && Boolean(e.getResponse().fields['booking.pickupTime']),
  );

  // 4. Missing audit log -> fail closed -> BLOCKED 400 because 08:00–10:00 is expired at 10:15
  const missingAudit = createOrderHarness({
    status: 'NEED_INFO',
    payload: makeOrderPayload({ desiredDepartureDate: '2026-12-10', booking: validBooking('08:00 – 10:00') }),
    submitAudits: [],
    now: vn('2026-12-10T10:15:00.000'),
  });
  await assert.rejects(() => missingAudit.service.submit(customer, '101'), (e) => e.getStatus() === 400);

  // 5. Corrupted audit log JSON -> fail closed -> BLOCKED 400
  const corruptAudit = createOrderHarness({
    status: 'NEED_INFO',
    payload: makeOrderPayload({ desiredDepartureDate: '2026-12-10', booking: validBooking('08:00 – 10:00') }),
    submitAudits: [{ id: 1, action: 'SUBMIT', new_value: '{broken-json' }],
    now: vn('2026-12-10T10:15:00.000'),
  });
  await assert.rejects(() => corruptAudit.service.submit(customer, '101'), (e) => e.getStatus() === 400);

  // 6. Changing to a valid upcoming slot (10:00–12:00 at 10:15 -> ONGOING) -> ALLOWED
  const changedValid = createOrderHarness({
    status: 'NEED_INFO',
    payload: makeOrderPayload({ desiredDepartureDate: '2026-12-10', booking: validBooking('10:00 – 12:00') }),
    submitAudits: [validAudit],
    now: vn('2026-12-10T10:15:00.000'),
  });
  assert.equal((await changedValid.service.submit(customer, '101')).status, 'PENDING');
});

test('Legacy NEED_INFO without pickupTime: keeps unchanged date without injecting pickupTime; changing date requires valid pickupTime', async () => {
  const legacyAudit = {
    id: 1,
    action: 'SUBMIT',
    new_value: JSON.stringify({ status: 'PENDING', desiredDepartureDate: '2026-12-08' }),
  };

  // Keeps unchanged legacy date (even though past) -> ALLOWED, booking_details stays null
  const keptLegacy = createOrderHarness({
    status: 'NEED_INFO',
    payload: makeOrderPayload({ desiredDepartureDate: '2026-12-08', booking: undefined }),
    submitAudits: [legacyAudit],
    now: vn('2026-12-10T10:15:00.000'),
  });
  assert.equal((await keptLegacy.service.submit(customer, '101')).status, 'PENDING');
  assert.equal(keptLegacy.state.order.booking_details, null);

  // Changes date on legacy NEED_INFO without providing pickupTime -> BLOCKED 400
  const changedLegacyNoSlot = createOrderHarness({
    status: 'NEED_INFO',
    payload: makeOrderPayload({ desiredDepartureDate: '2026-12-12', booking: undefined }),
    submitAudits: [legacyAudit],
    now: vn('2026-12-10T10:15:00.000'),
  });
  await assert.rejects(
    () => changedLegacyNoSlot.service.submit(customer, '101'),
    (e) => e.getStatus() === 400 && Boolean(e.getResponse().fields['booking.pickupTime']),
  );
});

test('Manager review approves valid PENDING order even after desired_departure_date and pickupTime have passed', async () => {
  const h = createOrderHarness({
    status: 'PENDING',
    payload: makeOrderPayload({ desiredDepartureDate: '2026-12-09', booking: validBooking('08:00 – 10:00') }),
    now: vn('2026-12-10T14:00:00.000'),
  });
  // Phải chọn đủ điều phối viên và thẩm định viên mới tiếp nhận được đơn.
  await assert.rejects(
    () => h.service.review(manager, '101', { decision: 'APPROVED', coordinatorId: coordinator.id }),
    (e) => e.getStatus() === 400 && Boolean(e.getResponse().fields.specialistId),
  );
  const reviewed = await h.service.review(manager, '101', { decision: 'APPROVED', coordinatorId: coordinator.id, specialistId: specialist.id });
  assert.equal(reviewed.status, 'APPROVED');
  assert.equal(h.state.trips.length, 1);
});

test('TripsService.savePlan blocks early pickup, past new schedules, invalid slot; allows legacy 00:00+07:00 and unchanged time re-save', async () => {
  const validRoutePlan = {
    version: 1,
    waypoints: [
      { id: 'wp-1', kind: 'ORIGIN', label: 'A', latitude: 21.0, longitude: 105.8, note: '' },
      { id: 'wp-2', kind: 'DESTINATION', label: 'B', latitude: 10.8, longitude: 106.7, note: '' },
    ],
    selectedRoute: {
      provider: 'osrm',
      distanceM: 100000,
      durationS: 7200,
      geometry: { type: 'LineString', coordinates: [[105.8, 21.0], [106.7, 10.8]] },
      calculatedAt: '2026-12-10T00:00:00.000Z',
      inputKey: 'a'.repeat(64),
    },
  };
  const makeTripService = ({ desiredDepartureDate, bookingDetails, previousDepartureAt = null, now }) => {
    const writes = { leg: null, trip: null };
    const row = {
      id: '9', orderId: '101', orderCode: 'VCN-1', plannedBy: coordinator.id, planStatus: 'DRAFT',
      orderStatus: 'PREPARING', plannedDepartureAt: previousDepartureAt, plannedArrivalAt: null,
      originAddress: 'A', destinationAddress: 'B', routePlan: validRoutePlan, routePlanRevision: 1,
    };
    const repo = {
      transaction: (work) => work(repo),
      orderId: async () => '101',
      lockOrder: async () => ({ status: 'PREPARING', desiredDepartureDate, bookingDetails }),
      lockTrip: async () => row,
      lockLegs: async () => [],
      hasHistory: async () => false,
      fleet: async () => [],
      find: async () => row,
      legs: async () => [],
      writeRepresentativeLeg: async (_id, _actor, _ex, dep, arr) => { writes.leg = { dep, arr }; },
      settleFleet: async () => {},
      updatePlanTimes: async (_id, dep, arr) => { writes.trip = { dep, arr }; },
      audit: async () => {},
    };
    return { service: new TripsService(repo, () => now), writes };
  };

  // 1. Regular order (08:00–10:00 VN = 01:00Z): 07:59 VN (00:59Z) -> BLOCKED
  const early = makeTripService({ desiredDepartureDate: '2026-12-10', bookingDetails: { pickupTime: '08:00 – 10:00' }, now: vn('2026-12-10T07:00:00.000') });
  await assert.rejects(
    () => early.service.savePlan(coordinator, '9', { plannedDepartureAt: '2026-12-10T00:59:00Z', plannedArrivalAt: '2026-12-11T05:00:00Z', routePlanRevision: 1 }),
    (e) => e.getStatus() === 400 && /sớm hơn/.test(e.getResponse().message),
  );

  // 2. Past new schedule (10:15 VN, trying to save 09:00 VN = 02:00Z) -> BLOCKED
  const past = makeTripService({ desiredDepartureDate: '2026-12-10', bookingDetails: { pickupTime: '08:00 – 10:00' }, now: vn('2026-12-10T10:15:00.000') });
  await assert.rejects(
    () => past.service.savePlan(coordinator, '9', { plannedDepartureAt: '2026-12-10T02:00:00Z', plannedArrivalAt: '2026-12-11T05:00:00Z', routePlanRevision: 1 }),
    (e) => e.getStatus() === 400 && /quá khứ/.test(e.getResponse().message),
  );

  // 3. Re-saving unchanged plannedDepartureAt while editing arrival/other fields -> NOT falsely blocked
  const unchanged = makeTripService({ desiredDepartureDate: '2026-12-10', bookingDetails: { pickupTime: '08:00 – 10:00' }, previousDepartureAt: new Date('2026-12-10T02:00:00Z'), now: vn('2026-12-10T10:15:00.000') });
  await unchanged.service.savePlan(coordinator, '9', { plannedDepartureAt: '2026-12-10T02:00:00Z', plannedArrivalAt: '2026-12-11T06:00:00Z', routePlanRevision: 1 });
  assert.deepEqual(unchanged.writes.leg, unchanged.writes.trip);

  // 4. Later than requested window (10:45 VN = 03:45Z) -> ALLOWED and trips/legs stay consistent
  const later = makeTripService({ desiredDepartureDate: '2026-12-10', bookingDetails: { pickupTime: '08:00 – 10:00' }, now: vn('2026-12-10T10:25:00.000') });
  await later.service.savePlan(coordinator, '9', { plannedDepartureAt: '2026-12-10T03:45:00Z', plannedArrivalAt: '2026-12-11T06:00:00Z', routePlanRevision: 1 });
  assert.deepEqual(later.writes.leg, { dep: '2026-12-10T03:45:00Z', arr: '2026-12-11T06:00:00Z' });
  assert.deepEqual(later.writes.trip, later.writes.leg);

  // 5. Legacy order without pickupTime: 23:59 yesterday (16:59Z) -> BLOCKED; 00:00 VN (17:00Z) & 06:00 VN (23:00Z) -> ALLOWED (NOT 08:00!)
  const legacyEarly = makeTripService({ desiredDepartureDate: '2026-12-12', bookingDetails: null, now: vn('2026-12-10T10:00:00.000') });
  await assert.rejects(
    () => legacyEarly.service.savePlan(coordinator, '9', { plannedDepartureAt: '2026-12-11T16:59:00Z', plannedArrivalAt: '2026-12-13T05:00:00Z', routePlanRevision: 1 }),
    (e) => e.getStatus() === 400 && /sớm hơn/.test(e.getResponse().message),
  );
  const legacyOk = makeTripService({ desiredDepartureDate: '2026-12-12', bookingDetails: {}, now: vn('2026-12-10T10:00:00.000') });
  await legacyOk.service.savePlan(coordinator, '9', { plannedDepartureAt: '2026-12-11T17:00:00Z', plannedArrivalAt: '2026-12-13T05:00:00Z', routePlanRevision: 1 });
  assert.equal(legacyOk.writes.trip.dep, '2026-12-11T17:00:00Z');

  // 6. Malformed non-empty pickupTime -> BLOCKED (no silent fallback to 00:00)
  const badSlot = makeTripService({ desiredDepartureDate: '2026-12-12', bookingDetails: { pickupTime: 'BAD_SLOT' }, now: vn('2026-12-10T10:00:00.000') });
  await assert.rejects(
    () => badSlot.service.savePlan(coordinator, '9', { plannedDepartureAt: '2026-12-12T02:00:00Z', plannedArrivalAt: '2026-12-13T05:00:00Z', routePlanRevision: 1 }),
    (e) => e.getStatus() === 409 && /không hợp lệ/.test(e.message),
  );
});

test('AutoPlan suggests max(windowStart, now) without overwriting Customer booking when slot ongoing/expired', async () => {
  const original = global.fetch;
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-autoplan-signing-key';
  global.fetch = async () => {
    const body = { code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: [[105.85, 21.02], [105.95, 20.92]] }, distance: 15000, duration: 1800, legs: [{ distance: 15000, duration: 1800 }] }], waypoints: [{ distance: 0 }, { distance: 0 }] };
    return { ok: true, status: 200, json: async () => body, body: new Response(JSON.stringify(body)).body };
  };
  try {
    const bookingDetails = { pickupTime: '08:00 – 10:00' };
    const result = await buildAutoRoutePlan('9', { origin: { latitude: 21.02, longitude: 105.85 }, destination: { latitude: 20.92, longitude: 105.95 } }, {
      source: { originAddress: 'A', destinationAddress: 'B', originCountry: 'VN', destinationCountry: 'VN', desiredDepartureDate: '2026-12-10', bookingDetails },
      params: DEFAULT_AUTOPLAN_PARAMS, catalog: [],
      now: vn('2026-12-10T10:15:30.200'),
    });
    assert.equal(result.departure.at, '2026-12-10T03:16:00.000Z'); // 10:16:00 VN (ceil to minute for HH:mm picker), NOT 08:00 VN in the past
    assert.equal(bookingDetails.pickupTime, '08:00 – 10:00'); // Never overwritten
    assert.ok(result.warnings.some((w) => /tạm gợi ý từ thời điểm hiện tại/.test(w)));
  } finally {
    global.fetch = original;
    if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret;
  }
});

test('Driver DEPARTED blocks early departure on leg 1 (serverNow & occurredAt), allows exact start/late, ignores leg 2 and preserves READY/blockers', async () => {
  function makeTracking({ seqNo = 1, orderStatus = OrderStatus.READY, planStatus = PlanStatus.APPROVED, blockers = [], desiredDepartureDate = '2026-12-10', bookingDetails = { pickupTime: '08:00 – 10:00' }, now }) {
    let departedAt = null;
    const leg = {
      id: seqNo === 1 ? '1' : '2', tripId: '9', seqNo, status: LegStatus.NOT_STARTED,
      fromLocationId: '1', toLocationId: '2', toLocationType: 'STABLE', vehicleId: '3',
      actualDepartureAt: null, actualArrivalAt: null, orderId: '101', orderCode: 'VCN-1',
      orderStatus, planStatus, plannedBy: coordinator.id, customerId: customer.id,
      desiredDepartureDate, bookingDetails,
    };
    const repo = {
      transaction: (work) => work(repo),
      getMaxRetroactiveMinutes: async () => 120,
      lockLegForUpdate: async () => leg,
      getDriverAssignment: async () => ({ role: CrewRole.DRIVER }),
      hasMilestone: async () => false,
      lockAllTripLegs: async () => seqNo === 1
        ? [{ id: '1', seqNo: 1, status: LegStatus.NOT_STARTED, toLocationType: 'STABLE', actualDepartureAt: null, actualArrivalAt: null }]
        : [
          { id: '1', seqNo: 1, status: LegStatus.COMPLETED, toLocationType: 'REST_STOP', actualDepartureAt: vn('2026-12-10T08:00:00.000'), actualArrivalAt: vn('2026-12-10T10:00:00.000') },
          { id: '2', seqNo: 2, status: LegStatus.NOT_STARTED, toLocationType: 'STABLE', actualDepartureAt: null, actualArrivalAt: null },
        ],
      getDepartureBlockers: async () => blockers,
      updateOrderStatus: async () => {},
      audit: async () => {},
      updateLegDeparture: async (_id, at) => { departedAt = at; },
      insertMilestone: async () => '77',
      insertAttachmentRecord: async () => '1',
      notify: async () => {},
      findLatestTripNotifications: async () => [],
    };
    const noopRealtime = { emitToTrip: () => {}, emitToUsers: () => {} };
    const service = new TrackingService(repo, {}, noopRealtime, () => now);
    return { service, getDepartedAt: () => departedAt };
  }

  // Note: tracking.validation checks input.occurredAt against real Date.now() when parsing schema,
  // so use relative dates around Date.now() for schema-valid timestamps while testing serverNow & occurredAt!
  const todayVnDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const tomorrowVnDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() + 86400000));
  const yesterdayVnDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() - 86400000));
  const nowIso = new Date().toISOString();

  // 1. Leg 1 before requested window start (order is for tomorrow 08:00–10:00, serverNow is today) -> BLOCKED 409
  const tooEarly = makeTracking({ desiredDepartureDate: tomorrowVnDate, bookingDetails: { pickupTime: '08:00 – 10:00' }, now: new Date() });
  await assert.rejects(
    () => tooEarly.service.recordMilestone(driver, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: nowIso }),
    (e) => e.getStatus() === 409 && /Chưa đến thời điểm bắt đầu khung giờ đón mong muốn/.test(e.message),
  );

  // 2. Client tries to bypass with occurredAt >= windowStart while serverNow < windowStart -> STILL BLOCKED 409
  const exactStart = new Date(`${todayVnDate}T08:00:00+07:00`);
  const fakeEarlyServer = makeTracking({ desiredDepartureDate: todayVnDate, bookingDetails: { pickupTime: '08:00 – 10:00' }, now: new Date(exactStart.getTime() - 60_000) });
  await assert.rejects(
    () => fakeEarlyServer.service.recordMilestone(driver, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: nowIso }),
    (e) => e.getStatus() === 409 && /Chưa đến thời điểm bắt đầu/.test(e.message),
  );

  // 2b. Client backdates occurredAt < windowStart (using legacy 00:00+07:00 = midnight today, occurredAt = 1 min before midnight, within 120m retroactive window)
  // Tested via explicit exact-boundary check: legacy order for today (earliest = today 00:00+07:00) vs exact start
  const legacyExact = makeTracking({ desiredDepartureDate: yesterdayVnDate, bookingDetails: null, now: new Date(`${yesterdayVnDate}T00:00:00+07:00`) });
  const samplePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const proofPhoto = [{ buffer: samplePng, originalname: 'depart.png', size: samplePng.length }];
  // When serverNow === earliest and occurredAt >= earliest -> ALLOWED
  const resExact = await legacyExact.service.recordMilestone(driver, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: nowIso }, proofPhoto);
  assert.equal(resExact.legStatus, LegStatus.MOVING);

  // 2c. Backdated occurredAt before earliest (occurredAt = now - 60min, desiredDepartureDate = today with slot starting after occurredAt)
  const backdated = new Date(Date.now() - 60 * 60_000);
  const backdateLeg = makeTracking({ desiredDepartureDate: tomorrowVnDate, bookingDetails: null, now: new Date(`${tomorrowVnDate}T01:00:00+07:00`) });
  await assert.rejects(
    () => backdateLeg.service.recordMilestone(driver, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: backdated.toISOString() }, proofPhoto),
    (e) => e.getStatus() === 409 && /Chưa đến thời điểm bắt đầu/.test(e.message),
  );

  // 3. Leg 1 at/after windowStart (past requested date = yesterday, simulating departing after window ended) -> ALLOWED
  const afterEnd = makeTracking({ desiredDepartureDate: yesterdayVnDate, bookingDetails: { pickupTime: '08:00 – 10:00' }, now: new Date() });
  const resAfter = await afterEnd.service.recordMilestone(driver, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: nowIso }, proofPhoto);
  assert.equal(resAfter.legStatus, LegStatus.MOVING);
  assert.equal(afterEnd.getDepartedAt(), nowIso);

  // 4. Leg 1 still blocks when not READY or has blockers
  const notReady = makeTracking({ orderStatus: OrderStatus.PREPARING, desiredDepartureDate: yesterdayVnDate, now: new Date() });
  await assert.rejects(() => notReady.service.recordMilestone(driver, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: nowIso }), (e) => e.getStatus() === 409);

  const hasBlocker = makeTracking({ blockers: [{ code: 'HORSE_FLAGGED', message: 'Ngựa bị đánh dấu' }], desiredDepartureDate: yesterdayVnDate, now: new Date() });
  await assert.rejects(() => hasBlocker.service.recordMilestone(driver, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: nowIso }), (e) => e.getStatus() === 409);

  // 5. Leg 2 (subsequent leg) is NOT blocked by leg 1 requested pickup window
  const leg2 = makeTracking({ seqNo: 2, desiredDepartureDate: tomorrowVnDate, bookingDetails: { pickupTime: '15:00 – 17:00' }, now: new Date() });
  const resLeg2 = await leg2.service.recordMilestone(driver, '2', { milestoneType: MilestoneType.DEPARTED, occurredAt: nowIso });
  assert.equal(resLeg2.legStatus, LegStatus.MOVING);
});

test('notifyOrderReady formats official planned_departure_at (future) vs overdue wording vs missing time without fake timestamps', async () => {
  const inserted = [];
  const makeRepo = (plannedDepartureAt) => new TripsRepository({
    query: async (sql, params) => {
      if (sql.includes('SELECT planned_departure_at')) return [{ plannedDepartureAt }];
      if (sql.includes('SELECT o.order_code')) return [{ orderCode: 'VCN-20261210-0001' }];
      if (sql.startsWith('INSERT INTO notifications')) { inserted.push(params[0]); return { affectedRows: 1 }; }
      return [];
    },
  });

  // 1. Future planned_departure_at: 2026-12-10T03:45:00.000Z (10:45 VN) when now is 10:30 VN -> official pickup time included
  await makeRepo(new Date('2026-12-10T03:45:00.000Z')).notifyOrderReady('101', '9', vn('2026-12-10T10:30:00.000'));
  assert.match(inserted[0], /Lịch đón chính thức: 10:45 10\/12\/2026 \(giờ Việt Nam, UTC\+7\)/);

  // 2. Cross-day UTC->VN future: 2026-12-09T17:30:00.000Z (00:30 10/12 VN) when now is 00:10 10/12 VN
  await makeRepo(new Date('2026-12-09T17:30:00.000Z')).notifyOrderReady('101', '9', vn('2026-12-10T00:10:00.000'));
  assert.match(inserted[1], /Lịch đón chính thức: 00:30 10\/12\/2026 \(giờ Việt Nam, UTC\+7\)/);

  // 3. Overdue planned_departure_at: 10:45 VN when now is 10:46 VN -> overdue wording, NO past timestamp
  await makeRepo(new Date('2026-12-10T03:45:00.000Z')).notifyOrderReady('101', '9', vn('2026-12-10T10:46:00.000'));
  assert.match(inserted[2], /Đơn hàng đã sẵn sàng vận chuyển\. Do lịch đón dự kiến đã qua, chúng tôi sẽ phối hợp với bạn để đón ngựa trong thời gian sớm nhất có thể\./);
  assert.doesNotMatch(inserted[2], /10:45/);

  // 4. Missing planned_departure_at -> safe fallback without fake time
  await makeRepo(null).notifyOrderReady('101', '9', vn('2026-12-10T10:46:00.000'));
  assert.match(inserted[3], /sẵn sàng vận chuyển/);
  assert.doesNotMatch(inserted[3], /Lịch đón chính thức:/);
  assert.ok(inserted.every((msg) => msg.length <= 500));
});

test('Decision A & A+: Driver may depart before planned_departure_at inside requested window; readiness exposes scheduleOverdue without blocking READY and releaseToDriver re-checks server time', async () => {
  // Decision A: Customer requested 08:00–10:00, planned 09:30, Driver departs at 08:30 -> ALLOWED (only requested window start 08:00 enforced)
  const yesterdayVnDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() - 86400000));
  let departedAt = null;
  const legA = {
    id: '1', tripId: '9', seqNo: 1, status: LegStatus.NOT_STARTED,
    fromLocationId: '1', toLocationId: '2', toLocationType: 'STABLE', vehicleId: '3',
    actualDepartureAt: null, actualArrivalAt: null, orderId: '101', orderCode: 'VCN-1',
    orderStatus: OrderStatus.READY, planStatus: PlanStatus.APPROVED, plannedBy: coordinator.id, customerId: customer.id,
    desiredDepartureDate: yesterdayVnDate, bookingDetails: { pickupTime: '08:00 – 10:00' },
  };
  const trackRepo = {
    transaction: (work) => work(trackRepo),
    getMaxRetroactiveMinutes: async () => 120,
    lockLegForUpdate: async () => legA,
    getDriverAssignment: async () => ({ role: CrewRole.DRIVER }),
    hasMilestone: async () => false,
    lockAllTripLegs: async () => [{ id: '1', seqNo: 1, status: LegStatus.NOT_STARTED, toLocationType: 'STABLE', actualDepartureAt: null, actualArrivalAt: null }],
    getDepartureBlockers: async () => [],
    updateOrderStatus: async () => {},
    audit: async () => {},
    updateLegDeparture: async (_id, at) => { departedAt = at; },
    insertMilestone: async () => '88',
    insertAttachmentRecord: async () => '1',
    notify: async () => {},
    findLatestTripNotifications: async () => [],
  };
  const nowIso = new Date().toISOString();
  const samplePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const trackService = new TrackingService(trackRepo, {}, { emitToTrip: () => {}, emitToUsers: () => {} }, () => new Date());
  const departRes = await trackService.recordMilestone(driver, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: nowIso }, [{ buffer: samplePng, originalname: 'depart.png', size: samplePng.length }]);
  assert.equal(departRes.legStatus, LegStatus.MOVING);
  assert.equal(departedAt, nowIso);

  // Decision A+: readiness scheduleOverdue (future vs overdue vs missing) + releaseToDriver re-checks fresh server time
  let currentNow = vn('2026-12-10T10:30:00.000');
  const notifyCalls = [];
  const makeReadyHarness = (plannedDepartureAt) => {
    const legRow = plannedDepartureAt ? [{
      id: '1', seqNo: 1, fromLocationId: '1', fromLocationName: 'A', toLocationId: '2', toLocationName: 'B',
      vehicleId: null, vehicleCode: null, vehicleStatus: null,
      plannedDepartureAt, plannedArrivalAt: new Date('2026-12-11T05:00:00.000Z'), status: 'NOT_STARTED',
      actualDepartureAt: null, actualArrivalAt: null,
    }] : [];
    const tripRow = {
      id: '9', orderId: '101', orderCode: 'VCN-1', planStatus: 'APPROVED', plannedBy: coordinator.id,
      plannedDepartureAt, plannedArrivalAt: plannedDepartureAt ? new Date('2026-12-11T05:00:00.000Z') : null,
      orderStatus: 'PREPARING', approvedBy: manager.id, approvedAt: new Date('2026-12-10T02:00:00.000Z'),
      returnReason: null, originAddress: 'A', destinationAddress: 'B', routePlan: null, routePlanRevision: 0,
    };
    const repo = {
      transaction: (work) => work(repo),
      orderId: async () => '101',
      lockOrder: async () => ({ status: 'PREPARING', desiredDepartureDate: '2026-12-10', bookingDetails: { pickupTime: '08:00 – 10:00' } }),
      lockTrip: async () => tripRow,
      lockLegs: async () => legRow,
      hasHistory: async () => false,
      find: async () => tripRow,
      legs: async () => legRow,
      lockLocation: async () => true,
      lockTransportHorses: async () => {},
      fleet: async () => [{ id: '1', vehicleId: '5', plateNumber: '29A', capacityStalls: 2, horseCount: 1 }],
      assignments: async () => [
        { id: '1', tripVehicleId: '1', userId: '40', fullName: 'D', role: 'DRIVER', assignedBy: '30', assignedAt: new Date(), crewType: 'DRIVER', workStatus: 'RESERVED', accountRole: 'DRIVER_ESCORT', accountStatus: 'ACTIVE' },
        { id: '2', tripVehicleId: '1', userId: '41', fullName: 'E', role: 'ESCORT', assignedBy: '30', assignedAt: new Date(), crewType: 'ESCORT', workStatus: 'RESERVED', accountRole: 'DRIVER_ESCORT', accountStatus: 'ACTIVE' },
      ],
      lockAvailableVehicle: async () => true,
      vehicleStillOperating: async () => false,
      vehicleCapacity: async () => 2,
      vehicleOverlaps: async () => false,
      normalHorseCount: async () => 1,
      lockCrewUser: async (uid) => ({ id: uid, role: 'DRIVER_ESCORT', accountStatus: 'ACTIVE', crewType: uid === '40' ? 'DRIVER' : 'ESCORT', workStatus: 'RESERVED' }),
      crewAvailable: async () => true,
      crewOverlaps: async () => false,
      depositStatus: async () => ({ deposit: 1000, paid: 1000 }),
      customsStatus: async () => ({ international: false, customsCode: '', importPermit: '', border: '' }),
      // F-01, F-13: hồ sơ đã được chuyên viên duyệt, giấy thông quan đủ.
      assessmentGate: async () => ({ status: 'APPROVED', badDocuments: 0 }),
      clearanceProblems: async () => [],
      markOrderReady: async () => { tripRow.orderStatus = 'READY'; return true; },
      auditOrderReady: async () => {},
      notifyOrderReady: async (oid, tid, at) => { notifyCalls.push({ oid, tid, at }); },
    };
    return new TripsService(repo, () => currentNow);
  };

  // Future plannedDepartureAt (10:45 VN, now 10:30 VN) -> scheduleOverdue = false, canStart = true
  const svcFuture = makeReadyHarness(new Date('2026-12-10T03:45:00.000Z'));
  const rFuture = await svcFuture.readiness(manager, '9');
  assert.equal(rFuture.scheduleOverdue, false);
  assert.equal(rFuture.canStart, true);
  assert.equal(rFuture.blockers.length, 0);

  // Clock moves past 10:45 VN -> 10:50 VN: scheduleOverdue = true, STILL canStart = true and NOT in blockers
  currentNow = vn('2026-12-10T10:50:00.000');
  const rOverdue = await svcFuture.readiness(manager, '9');
  assert.equal(rOverdue.scheduleOverdue, true);
  assert.equal(rOverdue.canStart, true);
  assert.equal(rOverdue.blockers.length, 0);

  // releaseToDriver passes fresh server time (10:50 VN) to notifyOrderReady and succeeds despite overdue planned time
  const released = await svcFuture.releaseToDriver(manager, '9', {});
  assert.equal(released.orderStatus, 'READY');
  assert.equal(notifyCalls.length, 1);
  assert.equal(notifyCalls[0].at.getTime(), vn('2026-12-10T10:50:00.000').getTime());

  // Missing plannedDepartureAt -> scheduleOverdue = false, no extra scheduleOverdue blocker
  const svcMissing = makeReadyHarness(null);
  const rMissing = await svcMissing.readiness(manager, '9');
  assert.equal(rMissing.scheduleOverdue, false);
  assert.equal(rMissing.blockers.some((b) => /scheduleOverdue/i.test(b.code)), false);
});
