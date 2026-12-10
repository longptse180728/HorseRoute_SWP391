const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  PICKUP_TIMEZONE,
  PICKUP_UTC_OFFSET,
  PICKUP_TIME_SLOTS,
  ONGOING_PICKUP_SLOT_WARNING,
  isValidCalendarDate,
  vietnamCalendarDate,
  vietnamToday,
  normalizePickupTimeSlot,
  findPickupTimeSlot,
  getPickupWindowBounds,
  getEarliestAllowedPickupAt,
  classifyPickupSlot,
  isPickupSlotSelectable,
  evaluatePickupSlotsForDate,
  suggestInitialPlannedDeparture,
} = require('../dist/index.js');

const vn = (isoLocal) => new Date(`${isoLocal}+07:00`);

test('preserves exact 5 pickup slots, timezone constants and warning message', () => {
  assert.equal(PICKUP_TIMEZONE, 'Asia/Ho_Chi_Minh');
  assert.equal(PICKUP_UTC_OFFSET, '+07:00');
  assert.deepEqual(
    PICKUP_TIME_SLOTS.map((s) => s.value),
    [
      '06:00 – 08:00',
      '08:00 – 10:00',
      '10:00 – 12:00',
      '13:00 – 15:00',
      '15:00 – 17:00',
    ],
  );
  assert.equal(
    ONGOING_PICKUP_SLOT_WARNING,
    'Khung giờ bạn chọn đang diễn ra. Chúng tôi không đảm bảo đón đúng khung giờ mong muốn và sẽ sắp xếp đón ngựa trong thời gian sớm nhất có thể sau khi hoàn tất các thủ tục cần thiết. Lịch đón chính thức sẽ được thông báo đến bạn.',
  );
});

test('isValidCalendarDate rejects non-existent dates and malformed strings', () => {
  assert.equal(isValidCalendarDate('2026-12-10'), true);
  assert.equal(isValidCalendarDate('2024-02-29'), true);
  assert.equal(isValidCalendarDate('2026-02-29'), false);
  assert.equal(isValidCalendarDate('2026-02-30'), false);
  assert.equal(isValidCalendarDate('2026-04-31'), false);
  assert.equal(isValidCalendarDate('2026-13-01'), false);
  assert.equal(isValidCalendarDate('2026-00-10'), false);
  assert.equal(isValidCalendarDate('10-12-2026'), false);
  assert.equal(isValidCalendarDate('2026/12/10'), false);
  assert.equal(isValidCalendarDate('2026-12-10T08:00:00Z'), false);
  assert.equal(isValidCalendarDate(''), false);
  assert.equal(isValidCalendarDate(null), false);
  assert.equal(isValidCalendarDate(undefined), false);
});

test('vietnamToday handles UTC vs Asia/Ho_Chi_Minh day boundary (00:00–06:59 VN)', () => {
  // 00:00:00 VN on 2026-12-10 is 17:00:00 UTC on 2026-12-09
  assert.equal(vietnamToday(new Date('2026-12-09T17:00:00.000Z')), '2026-12-10');
  // 06:59:59 VN on 2026-12-10 is 23:59:59 UTC on 2026-12-09
  assert.equal(vietnamToday(new Date('2026-12-09T23:59:59.999Z')), '2026-12-10');
  // 23:59:59 VN on 2026-12-09 is 16:59:59 UTC on 2026-12-09
  assert.equal(vietnamToday(new Date('2026-12-09T16:59:59.999Z')), '2026-12-09');
  assert.equal(vietnamCalendarDate('2026-12-09T18:00:00.000Z'), '2026-12-10');
  assert.throws(() => vietnamCalendarDate(new Date('invalid')), RangeError);
});

test('normalizePickupTimeSlot normalizes allowed dash/spacing variants and rejects unknown slots', () => {
  assert.equal(normalizePickupTimeSlot('06:00-08:00'), '06:00 – 08:00');
  assert.equal(normalizePickupTimeSlot('08:00 – 10:00'), '08:00 – 10:00');
  assert.equal(normalizePickupTimeSlot('  10:00 - 12:00  '), '10:00 – 12:00');
  assert.equal(normalizePickupTimeSlot('13:00—15:00'), '13:00 – 15:00');
  assert.equal(normalizePickupTimeSlot('15:00–17:00'), '15:00 – 17:00');
  assert.equal(normalizePickupTimeSlot('6:00-8:00'), '06:00 – 08:00');
  assert.equal(findPickupTimeSlot('08:00-10:00')?.end, '10:00');

  for (const invalid of [
    '',
    '   ',
    'ASAP',
    '07:00 – 09:00',
    '12:00 – 13:00',
    '17:00 – 19:00',
    '08:00',
    '08:00 – 10:00 extra',
    null,
    undefined,
    810,
  ]) {
    assert.equal(normalizePickupTimeSlot(invalid), null);
    assert.equal(findPickupTimeSlot(invalid), null);
  }
});

test('classifyPickupSlot enforces exact millisecond boundaries for 08:00–10:00 on today', () => {
  const date = '2026-12-10';
  const slot = '08:00 – 10:00';

  const cases = [
    ['2026-12-10T07:59:00.000', 'UPCOMING', true],
    ['2026-12-10T07:59:59.999', 'UPCOMING', true],
    ['2026-12-10T08:00:00.000', 'ONGOING', true],
    ['2026-12-10T08:01:00.000', 'ONGOING', true],
    ['2026-12-10T09:00:00.000', 'ONGOING', true],
    ['2026-12-10T09:30:00.000', 'ONGOING', true],
    ['2026-12-10T09:59:00.000', 'ONGOING', true],
    ['2026-12-10T09:59:59.999', 'ONGOING', true],
    ['2026-12-10T10:00:00.000', 'EXPIRED', false],
    ['2026-12-10T10:01:00.000', 'EXPIRED', false],
  ];

  for (const [isoLocal, expectedStatus, expectedSelectable] of cases) {
    const status = classifyPickupSlot(date, slot, vn(isoLocal));
    assert.equal(status, expectedStatus, `Failed at ${isoLocal}`);
    assert.equal(isPickupSlotSelectable(status), expectedSelectable, `Selectable failed at ${isoLocal}`);
  }
});

test('classifyPickupSlot handles past dates (including 00:00–06:59 VN), future dates and invalid inputs', () => {
  // 01:00 VN on 2026-12-10 (still 2026-12-09 in UTC) -> 2026-12-09 MUST be PAST_DATE
  const earlyMorningVn = new Date('2026-12-09T18:00:00.000Z');
  assert.equal(classifyPickupSlot('2026-12-09', '15:00 – 17:00', earlyMorningVn), 'PAST_DATE');
  assert.equal(classifyPickupSlot('2026-12-10', '06:00 – 08:00', earlyMorningVn), 'UPCOMING');

  // Future date -> all 5 slots UPCOMING even late at night today
  const lateToday = vn('2026-12-10T23:30:00.000');
  for (const s of PICKUP_TIME_SLOTS) {
    assert.equal(classifyPickupSlot('2026-12-11', s.value, lateToday), 'UPCOMING');
  }

  // Invalid date / slot
  assert.equal(classifyPickupSlot('2026-02-30', '08:00 – 10:00', lateToday), 'INVALID_DATE');
  assert.equal(classifyPickupSlot('2026-12-11', '07:00 – 09:00', lateToday), 'INVALID_SLOT');
  assert.equal(classifyPickupSlot('2026-12-11', '', lateToday), 'INVALID_SLOT');
});

test('evaluatePickupSlotsForDate matches business example at 09:00, 17:00, future and past dates', () => {
  const at0900 = evaluatePickupSlotsForDate('2026-12-10', vn('2026-12-10T09:00:00.000'));
  assert.deepEqual(
    at0900.map((item) => [item.slot.value, item.status, item.selectable, item.showOngoingWarning]),
    [
      ['06:00 – 08:00', 'EXPIRED', false, false],
      ['08:00 – 10:00', 'ONGOING', true, true],
      ['10:00 – 12:00', 'UPCOMING', true, false],
      ['13:00 – 15:00', 'UPCOMING', true, false],
      ['15:00 – 17:00', 'UPCOMING', true, false],
    ],
  );

  // At 17:00:00.000 today, all 5 slots are EXPIRED
  const at1700 = evaluatePickupSlotsForDate('2026-12-10', vn('2026-12-10T17:00:00.000'));
  assert.equal(at1700.every((i) => i.status === 'EXPIRED' && !i.selectable && !i.showOngoingWarning), true);

  // Future date -> all 5 UPCOMING, selectable, no warning
  const tomorrow = evaluatePickupSlotsForDate('2026-12-11', vn('2026-12-10T17:00:00.000'));
  assert.equal(tomorrow.every((i) => i.status === 'UPCOMING' && i.selectable && !i.showOngoingWarning), true);

  // Past or invalid date -> all 5 EXPIRED, not selectable
  const past = evaluatePickupSlotsForDate('2026-12-09', vn('2026-12-10T09:00:00.000'));
  assert.equal(past.every((i) => i.status === 'EXPIRED' && !i.selectable), true);
  const bad = evaluatePickupSlotsForDate('2026-02-30', vn('2026-12-10T09:00:00.000'));
  assert.equal(bad.every((i) => i.status === 'EXPIRED' && !i.selectable), true);
});

test('getPickupWindowBounds and getEarliestAllowedPickupAt support regular and legacy (00:00+07:00) orders', () => {
  const bounds = getPickupWindowBounds('2026-12-10', '08:00-10:00');
  assert.ok(bounds);
  assert.equal(bounds.start.toISOString(), '2026-12-10T01:00:00.000Z');
  assert.equal(bounds.end.toISOString(), '2026-12-10T03:00:00.000Z');
  assert.equal(getPickupWindowBounds('2026-02-30', '08:00-10:00'), null);
  assert.equal(getPickupWindowBounds('2026-12-10', 'invalid'), null);

  // With pickupTime -> slot start in UTC+7
  assert.equal(
    getEarliestAllowedPickupAt('2026-12-10', '08:00 – 10:00')?.toISOString(),
    '2026-12-10T01:00:00.000Z',
  );

  // Legacy order without pickupTime -> exact 00:00:00+07:00 (2026-12-09T17:00:00.000Z), NOT 08:00
  for (const empty of [undefined, null, '', '   ']) {
    assert.equal(
      getEarliestAllowedPickupAt('2026-12-10', empty)?.toISOString(),
      '2026-12-09T17:00:00.000Z',
    );
  }

  // Non-empty invalid slot string -> null
  assert.equal(getEarliestAllowedPickupAt('2026-12-10', '07:00-09:00'), null);
  assert.equal(getEarliestAllowedPickupAt('2026-02-30', undefined), null);
});

test('suggestInitialPlannedDeparture returns max(earliestAllowedPickupAt, ceilToMinute(now))', () => {
  // Slot has not started yet -> returns slot start (08:00 VN = 01:00Z)
  assert.equal(
    suggestInitialPlannedDeparture('2026-12-10', '08:00 – 10:00', vn('2026-12-10T07:30:00.000'))?.toISOString(),
    '2026-12-10T01:00:00.000Z',
  );

  // Slot is ongoing (09:15:35.250 VN) -> rounds up to whole minute 09:16:00.000 VN (02:16:00.000Z)
  // so minute-precision datetime-local/TimePicker inputs never truncate back into the past.
  const midMinute = suggestInitialPlannedDeparture('2026-12-10', '08:00 – 10:00', vn('2026-12-10T09:15:35.250'));
  assert.equal(midMinute?.toISOString(), '2026-12-10T02:16:00.000Z');
  assert.equal(midMinute?.getUTCSeconds(), 0);
  assert.equal(midMinute?.getUTCMilliseconds(), 0);

  // Exact whole minute (10:30:00.000 VN) -> stays 10:30:00.000 VN (03:30:00.000Z) without adding extra buffer
  assert.equal(
    suggestInitialPlannedDeparture('2026-12-10', '08:00 – 10:00', vn('2026-12-10T10:30:00.000'))?.toISOString(),
    '2026-12-10T03:30:00.000Z',
  );

  // Legacy order without pickupTime on future date -> 00:00:00+07:00
  assert.equal(
    suggestInitialPlannedDeparture('2026-12-11', null, vn('2026-12-10T10:30:00.000'))?.toISOString(),
    '2026-12-10T17:00:00.000Z',
  );
});
