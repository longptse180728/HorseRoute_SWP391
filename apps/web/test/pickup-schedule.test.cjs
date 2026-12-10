const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { bundle } = require('./journey-fixtures.cjs');

const webRoot = path.resolve(__dirname, '..');
const readSrc = (rel) => fs.readFileSync(path.join(webRoot, rel), 'utf8');

let ui;
let orderTypes;

before(async () => {
  [ui, orderTypes] = await Promise.all([
    bundle('src/features/orders/pickup-schedule.ui.ts'),
    bundle('src/features/orders/types.ts'),
  ]);
});

test('1. Exact 5 pickup slots and future date allows all 5 without warning', () => {
  assert.equal(ui.PICKUP_TIME_SLOTS.length, 5);
  assert.deepEqual(
    ui.PICKUP_TIME_SLOTS.map((s) => s.value),
    ['06:00 – 08:00', '08:00 – 10:00', '10:00 – 12:00', '13:00 – 15:00', '15:00 – 17:00'],
  );

  const now = new Date('2026-12-10T18:30:00+07:00');
  const res = ui.evaluateBookingSchedule('2026-12-11', '06:00 – 08:00', now);
  assert.equal(res.todayVn, '2026-12-10');
  assert.equal(res.slots.every((s) => s.selectable && s.status === 'UPCOMING'), true);
  assert.equal(res.allExpiredToday, false);
  assert.equal(res.showOngoingWarning, false);
  assert.equal(res.validationError, null);
});

test('2. Past date blocked according to Asia/Ho_Chi_Minh (UTC+7) including midnight boundary', () => {
  // 2026-12-09T17:30:00Z === 2026-12-10T00:30:00+07:00 -> VN today is 2026-12-10, so 2026-12-09 is past.
  const now = new Date('2026-12-09T17:30:00Z');
  assert.equal(ui.vietnamToday(now), '2026-12-10');
  const res = ui.evaluateBookingSchedule('2026-12-09', '08:00 – 10:00', now);
  assert.equal(res.todayVn, '2026-12-10');
  assert.equal(res.slots.every((s) => !s.selectable && s.status === 'EXPIRED'), true);
  assert.match(res.validationError, /quá khứ/i);
});

test('3. Exact boundaries for 08:00-10:00: 07:59:59, 08:00, 08:01, 09:00, 09:59, 10:00', () => {
  const date = '2026-12-10';
  const slot = '08:00 – 10:00';

  const beforeStart = ui.evaluateBookingSchedule(date, slot, new Date('2026-12-10T07:59:59+07:00'));
  assert.equal(beforeStart.slotStatus, 'UPCOMING');
  assert.equal(beforeStart.showOngoingWarning, false);
  assert.equal(beforeStart.validationError, null);

  for (const iso of [
    '2026-12-10T08:00:00+07:00',
    '2026-12-10T08:01:00+07:00',
    '2026-12-10T09:00:00+07:00',
    '2026-12-10T09:59:00+07:00',
    '2026-12-10T09:59:59.999+07:00',
  ]) {
    const ongoing = ui.evaluateBookingSchedule(date, slot, new Date(iso));
    assert.equal(ongoing.slotStatus, 'ONGOING', iso);
    assert.equal(ongoing.showOngoingWarning, true, iso);
    assert.equal(ongoing.validationError, null, iso);
    assert.equal(ongoing.slots.find((s) => s.slot.value === slot).selectable, true, iso);
  }

  const atEnd = ui.evaluateBookingSchedule(date, slot, new Date('2026-12-10T10:00:00.000+07:00'));
  assert.equal(atEnd.slotStatus, 'EXPIRED');
  assert.equal(atEnd.showOngoingWarning, false);
  assert.equal(atEnd.slots.find((s) => s.slot.value === slot).selectable, false);
  assert.equal(atEnd.validationError, ui.EXPIRED_SELECTED_SLOT_MESSAGE);
});

test('4. Lunch gap 12:00-13:00 disables morning slots and keeps afternoon slots selectable', () => {
  const now = new Date('2026-12-10T12:30:00+07:00');
  const res = ui.evaluateBookingSchedule('2026-12-10', '13:00 – 15:00', now);
  const byValue = Object.fromEntries(res.slots.map((s) => [s.slot.value, s]));
  assert.equal(byValue['06:00 – 08:00'].selectable, false);
  assert.equal(byValue['08:00 – 10:00'].selectable, false);
  assert.equal(byValue['10:00 – 12:00'].selectable, false);
  assert.equal(byValue['13:00 – 15:00'].selectable, true);
  assert.equal(byValue['15:00 – 17:00'].selectable, true);
  assert.equal(res.allExpiredToday, false);
  assert.equal(res.showOngoingWarning, false);
  assert.equal(res.validationError, null);
});

test('5. After 17:00 all today slots disabled with exact Vietnamese message', () => {
  const now = new Date('2026-12-10T17:00:00+07:00');
  const res = ui.evaluateBookingSchedule('2026-12-10', '15:00 – 17:00', now);
  assert.equal(res.allExpiredToday, true);
  assert.equal(res.slots.every((s) => !s.selectable), true);
  assert.equal(res.validationError, ui.ALL_SLOTS_EXPIRED_TODAY_MESSAGE);
});

test('6. Mid-form expiry & tab return transition from ONGOING (09:59) to EXPIRED (10:00) without silently changing slot', () => {
  const at0959 = ui.evaluateBookingSchedule('2026-12-10', '08:00 – 10:00', new Date('2026-12-10T09:59:00+07:00'));
  assert.equal(at0959.validationError, null);
  assert.equal(at0959.showOngoingWarning, true);

  const at1000 = ui.evaluateBookingSchedule('2026-12-10', '08:00 – 10:00', new Date('2026-12-10T10:00:00+07:00'));
  assert.equal(at1000.normalizedSlot, '08:00 – 10:00');
  assert.equal(at1000.slotStatus, 'EXPIRED');
  assert.equal(at1000.showOngoingWarning, false);
  assert.equal(at1000.validationError, ui.EXPIRED_SELECTED_SLOT_MESSAGE);

  const uiSrc = readSrc('src/features/orders/pickup-schedule.ui.ts');
  assert.match(uiSrc, /window\.setInterval/);
  assert.match(uiSrc, /visibilitychange/);
  assert.match(uiSrc, /window\.addEventListener\('focus'/);
  assert.match(uiSrc, /window\.clearInterval/);
  assert.match(uiSrc, /document\.removeEventListener\('visibilitychange'/);
  assert.match(uiSrc, /window\.removeEventListener\('focus'/);
});

test('7. DRAFT missing pickupTime is rejected on submit evaluation', () => {
  const now = new Date('2026-12-10T09:00:00+07:00');
  const res = ui.evaluateBookingSchedule('2026-12-10', '', now);
  assert.match(res.validationError, /khung giờ đón mong muốn/i);

  const malformed = ui.evaluateBookingSchedule('2026-12-10', '99:00 - 10:00', now);
  assert.match(malformed.validationError, /không hợp lệ/i);
});

test('8. NEED_INFO: keep expired, change invalid/valid, restore submitted, ignore edited draft, fail-closed on untrusted metadata', () => {
  const now = new Date('2026-12-12T11:00:00+07:00');
  const prev = { desiredDepartureDate: '2026-12-10', pickupTime: '08:00 – 10:00' };

  // Keep expired schedule -> allowed with kept note and original slot remains selectable
  const kept = ui.evaluateBookingSchedule('2026-12-10', '08:00 – 10:00', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: prev,
  });
  assert.equal(kept.isKeptNeedInfoSchedule, true);
  assert.equal(kept.isKeptExpiredNeedInfoSchedule, true);
  assert.equal(kept.allowedPastDateYmd, '2026-12-10');
  assert.equal(kept.validationError, null);
  assert.equal(kept.slots.find((s) => s.slot.value === '08:00 – 10:00').selectable, true);
  assert.equal(kept.slots.find((s) => s.slot.value === '10:00 – 12:00').selectable, false);

  // Change to another expired slot on same past date -> blocked
  const changedInvalid = ui.evaluateBookingSchedule('2026-12-10', '10:00 – 12:00', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: prev,
  });
  assert.equal(changedInvalid.isKeptNeedInfoSchedule, false);
  assert.notEqual(changedInvalid.validationError, null);

  // Change to expired slot on today -> blocked
  const changedExpiredToday = ui.evaluateBookingSchedule('2026-12-12', '08:00 – 10:00', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: prev,
  });
  assert.equal(changedExpiredToday.isKeptNeedInfoSchedule, false);
  assert.equal(changedExpiredToday.validationError, ui.EXPIRED_SELECTED_SLOT_MESSAGE);

  // Change to valid future slot -> allowed
  const changedValid = ui.evaluateBookingSchedule('2026-12-13', '13:00 – 15:00', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: prev,
  });
  assert.equal(changedValid.isKeptNeedInfoSchedule, false);
  assert.equal(changedValid.validationError, null);

  // Restore exact submitted schedule after editing -> allowed again
  const restored = ui.evaluateBookingSchedule('2026-12-10', '08:00-10:00', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: prev,
  });
  assert.equal(restored.isKeptNeedInfoSchedule, true);
  assert.equal(restored.validationError, null);

  // Previously edited draft with a different past date must NOT be exempted when it doesn't match lastSubmittedSchedule
  const editedDraftMismatch = ui.evaluateBookingSchedule('2026-12-11', '08:00 – 10:00', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: prev,
  });
  assert.equal(editedDraftMismatch.isKeptNeedInfoSchedule, false);
  assert.notEqual(editedDraftMismatch.validationError, null);

  // Missing or malformed lastSubmittedSchedule -> fail closed, no allowedPastDateYmd
  const missingMeta = ui.evaluateBookingSchedule('2026-12-10', '08:00 – 10:00', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: null,
  });
  assert.equal(missingMeta.allowedPastDateYmd, null);
  assert.notEqual(missingMeta.validationError, null);

  const corruptMeta = ui.evaluateBookingSchedule('2026-12-10', '08:00 – 10:00', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: { desiredDepartureDate: '2026-12-10', pickupTime: 'invalid-slot' },
  });
  assert.equal(corruptMeta.allowedPastDateYmd, null);
  assert.notEqual(corruptMeta.validationError, null);
});

test('9. Legacy NEED_INFO without pickupTime: keep date allowed, change date without pickupTime blocked, preserves booking fields & strips lastSubmittedSchedule', () => {
  const now = new Date('2026-12-12T11:00:00+07:00');
  const legacyPrev = { desiredDepartureDate: '2026-12-10', pickupTime: null };

  const keptLegacy = ui.evaluateBookingSchedule('2026-12-10', '', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: legacyPrev,
  });
  assert.equal(keptLegacy.isKeptLegacySchedule, true);
  assert.equal(keptLegacy.isKeptExpiredNeedInfoSchedule, true);
  assert.equal(keptLegacy.validationError, null);

  const changedDateNoSlot = ui.evaluateBookingSchedule('2026-12-13', '', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: legacyPrev,
  });
  assert.equal(changedDateNoSlot.isKeptLegacySchedule, false);
  assert.match(changedDateNoSlot.validationError, /khung giờ đón mong muốn/i);

  const addedInvalidSlot = ui.evaluateBookingSchedule('2026-12-10', '08:00 – 10:00', now, {
    isNeedInfo: true,
    lastSubmittedSchedule: legacyPrev,
  });
  assert.equal(addedInvalidSlot.isKeptLegacySchedule, false);
  assert.notEqual(addedInvalidSlot.validationError, null);

  // draftFrom preserves other booking fields, does NOT auto-assign 08:00-10:00 for legacy, and strips lastSubmittedSchedule
  const legacyOrder = {
    id: '1',
    order_code: 'VCN-LEGACY',
    status: 'NEED_INFO',
    origin_country: 'VN',
    destination_country: 'VN',
    origin_address: 'A',
    destination_address: 'B',
    desired_departure_date: '2026-12-10',
    special_requirements: '',
    manager_note: null,
    booking_details: JSON.stringify({ sender: { name: 'A' }, vehicleClass: 'LIGHT' }),
    draft: null,
    lastSubmittedSchedule: legacyPrev,
    customer: { full_name: 'C', email: 'c@example.com', phone: null },
    customer_name: 'C',
    horses: [],
    documents: [],
    history: [],
  };
  const draft = orderTypes.draftFrom(legacyOrder);
  assert.equal(draft.booking.vehicleClass, 'LIGHT');
  assert.equal(draft.booking.pickupTime, undefined);
  assert.equal('lastSubmittedSchedule' in draft, false);

  const stripped = ui.stripReadOnlyOrderFields({
    desiredDepartureDate: '2026-12-10',
    lastSubmittedSchedule: legacyPrev,
  });
  assert.equal('lastSubmittedSchedule' in stripped, false);
  assert.equal(stripped.desiredDepartureDate, '2026-12-10');
});

test('10. CustomerJourney & OrdersWorkspace source contracts: backend rejection, no lastSubmittedSchedule sent, fresh clock on submit', () => {
  const cj = readSrc('src/features/customer/CustomerJourney.tsx');
  assert.match(cj, /fields\?\.\['booking\.pickupTime'\]\|\|fields\?\.desiredDepartureDate/);
  assert.match(cj, /setScheduleServerError\(fieldMsg\)/);
  assert.match(cj, /evaluateBookingSchedule\(draft\.date,b\.pickupTime,new Date\(\)\)/);
  assert.match(cj, /ONGOING_PICKUP_SLOT_WARNING/);
  assert.match(cj, /savedId\?api\.put\('\/orders\/'\+savedId,payload\):api\.post\('\/orders',payload\)/);

  const ow = readSrc('src/features/orders/OrdersWorkspace.tsx');
  assert.match(ow, /stripReadOnlyOrderFields\(draft\)/);
  assert.match(ow, /schedule\.allowedPastDateYmd/);
  assert.match(ow, /NEED_INFO_KEPT_SCHEDULE_NOTE/);
  assert.match(ow, /ONGOING_PICKUP_SLOT_WARNING/);
  assert.match(ow, /if\(submit\)\{\s*const fresh=evaluateBookingSchedule/);
});

test('11. ManagerTripPlanActions: scheduleOverdue shows warning without disabling READY, keeps blockers intact', () => {
  const mgr = readSrc('src/features/manager/ManagerTripPlanActions.tsx');
  assert.match(mgr, /scheduleOverdue\?: boolean/);
  assert.match(mgr, /readiness\.data\?\.scheduleOverdue && <Alert[^>]*MANAGER_SCHEDULE_OVERDUE_WARNING/);
  assert.match(mgr, /refetchOnWindowFocus:\s*true/);
  assert.match(mgr, /window\.setTimeout\(\(\) => \{\s*void readiness\.refetch\(\);\s*\}, delay\)/);
  assert.match(mgr, /if \(!data\.canStart\)/);
  // Ensure READY button is not disabled by scheduleOverdue
  assert.doesNotMatch(mgr, /disabled=\{[^}]*scheduleOverdue/);
  assert.match(mgr, /Chuyển chuyến cho tổ lái/);
  assert.equal(
    ui.MANAGER_SCHEDULE_OVERDUE_WARNING,
    'Lịch đón theo kế hoạch đã qua. Vui lòng kiểm tra khả năng vận chuyển trước khi xác nhận sẵn sàng. Nếu tiếp tục, khách hàng sẽ được thông báo rằng đơn vị vận chuyển sẽ sắp xếp đón ngựa trong thời gian sớm nhất có thể.',
  );
});

test('12. Synchronized UI labels & UTC+7 across Customer and internal screens without renaming planned/actual labels; AutoPlan uses Backend time & warnings', () => {
  const bc = readSrc('src/features/customer/BookingContacts.tsx');
  assert.match(bc, /Ngày đón mong muốn/);
  assert.match(bc, /vietnamToday\(now\)/);
  assert.match(bc, /PICKUP_TIMEZONE_NOTE/);

  assert.equal(ui.PICKUP_SLOT_LABEL, 'Khung giờ đón mong muốn');
  assert.equal(ui.PICKUP_TIMEZONE_NOTE, 'Giờ Việt Nam (UTC+7)');

  const cod = readSrc('src/features/customer/CustomerOrderDetail.tsx');
  assert.match(cod, /PICKUP_SLOT_LABEL/);
  assert.match(cod, /PICKUP_TIMEZONE_NOTE/);

  const oid = readSrc('src/features/manager/OrderIntakeDetail.tsx');
  assert.match(oid, /khung giờ đón mong muốn/i);
  assert.match(oid, /UTC\+7/);

  const tos = readSrc('src/modules/coordinator/pages/TripOrderSidebar.tsx');
  assert.match(tos, /Khung giờ đón mong muốn/);
  assert.match(tos, /UTC\+7/);

  const ctp = readSrc('src/modules/coordinator/pages/CoordinatorTripsPage.tsx');
  assert.match(ctp, /Ngày đón mong muốn/);
  assert.match(ctp, /Khung giờ đón mong muốn/);
  assert.match(ctp, /\(UTC\+7\)/);

  const app = readSrc('src/modules/coordinator/maps/AutoPlanPanel.tsx');
  assert.match(app, /khung giờ đón mong muốn/i);
  assert.match(app, /Giờ xuất phát theo kế hoạch \(Giờ Việt Nam, UTC\+7\)/);
  assert.match(app, /source\.at/);
  assert.match(app, /result\?\.warnings/);
  // AutoPlan frontend does not mutate customer requested schedule or recalculate from slot start
  assert.doesNotMatch(app, /08:00 – 10:00/);
});
