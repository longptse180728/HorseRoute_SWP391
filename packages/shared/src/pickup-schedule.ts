/**
 * Shared pickup schedule utility (Asia/Ho_Chi_Minh, UTC+7).
 * Pure functions accepting an explicit `now` parameter for deterministic testing.
 */

export const PICKUP_TIMEZONE = 'Asia/Ho_Chi_Minh' as const;
export const PICKUP_UTC_OFFSET = '+07:00' as const;

export const PICKUP_TIME_SLOTS = [
  { value: '06:00 – 08:00', start: '06:00', end: '08:00', startHour: 6, startMinute: 0, endHour: 8, endMinute: 0 },
  { value: '08:00 – 10:00', start: '08:00', end: '10:00', startHour: 8, startMinute: 0, endHour: 10, endMinute: 0 },
  { value: '10:00 – 12:00', start: '10:00', end: '12:00', startHour: 10, startMinute: 0, endHour: 12, endMinute: 0 },
  { value: '13:00 – 15:00', start: '13:00', end: '15:00', startHour: 13, startMinute: 0, endHour: 15, endMinute: 0 },
  { value: '15:00 – 17:00', start: '15:00', end: '17:00', startHour: 15, startMinute: 0, endHour: 17, endMinute: 0 },
] as const;

export type PickupTimeSlot = (typeof PICKUP_TIME_SLOTS)[number];
export type PickupTimeSlotValue = PickupTimeSlot['value'];
export type PickupSlotStatus = 'UPCOMING' | 'ONGOING' | 'EXPIRED';
export type PickupScheduleValidationStatus =
  | PickupSlotStatus
  | 'PAST_DATE'
  | 'INVALID_DATE'
  | 'INVALID_SLOT';

export interface PickupWindowBounds {
  start: Date;
  end: Date;
}

export interface PickupSlotEvaluation {
  slot: PickupTimeSlot;
  status: PickupSlotStatus;
  selectable: boolean;
  showOngoingWarning: boolean;
}

export const ONGOING_PICKUP_SLOT_WARNING =
  'Khung giờ bạn chọn đang diễn ra. Chúng tôi không đảm bảo đón đúng khung giờ mong muốn và sẽ sắp xếp đón ngựa trong thời gian sớm nhất có thể sau khi hoàn tất các thủ tục cần thiết. Lịch đón chính thức sẽ được thông báo đến bạn.';

const DATE_YMD_REGEX = /^([1-9]\d{3})-(\d{2})-(\d{2})$/;
const SLOT_RANGE_REGEX = /^(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})$/;

const VN_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: PICKUP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Validates strict YYYY-MM-DD format and ensures the calendar date actually exists. */
export function isValidCalendarDate(dateYmd: unknown): dateYmd is string {
  if (typeof dateYmd !== 'string') return false;
  const match = DATE_YMD_REGEX.exec(dateYmd);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() + 1 === month &&
    check.getUTCDate() === day
  );
}

/** Returns YYYY-MM-DD in Asia/Ho_Chi_Minh (UTC+7) for a given instant. */
export function vietnamCalendarDate(value: Date | number | string = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new RangeError('Invalid date passed to vietnamCalendarDate');
  }
  const parts = VN_DATE_FORMATTER.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${read('year')}-${read('month')}-${read('day')}`;
}

/** Returns today's calendar date (YYYY-MM-DD) in Asia/Ho_Chi_Minh (UTC+7). */
export function vietnamToday(now: Date = new Date()): string {
  return vietnamCalendarDate(now);
}

/**
 * Normalizes a raw pickup slot string (accepting hyphen, en-dash, em-dash and optional spacing)
 * to one of the 5 canonical values, or returns null if invalid/outside the 5 allowed slots.
 */
export function normalizePickupTimeSlot(raw: unknown): PickupTimeSlotValue | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = SLOT_RANGE_REGEX.exec(trimmed);
  if (!match) return null;
  const startHour = Number(match[1]);
  const startMinute = Number(match[2]);
  const endHour = Number(match[3]);
  const endMinute = Number(match[4]);
  const found = PICKUP_TIME_SLOTS.find(
    (slot) =>
      slot.startHour === startHour &&
      slot.startMinute === startMinute &&
      slot.endHour === endHour &&
      slot.endMinute === endMinute,
  );
  return found ? found.value : null;
}

/** Looks up the canonical slot definition for a raw pickup slot string. */
export function findPickupTimeSlot(raw: unknown): PickupTimeSlot | null {
  const normalized = normalizePickupTimeSlot(raw);
  if (!normalized) return null;
  return PICKUP_TIME_SLOTS.find((slot) => slot.value === normalized) ?? null;
}

/** Returns exact UTC Date bounds [start, end) for a calendar date + pickup slot in UTC+7. */
export function getPickupWindowBounds(
  dateYmd: string,
  pickupTime: unknown,
): PickupWindowBounds | null {
  if (!isValidCalendarDate(dateYmd)) return null;
  const slot = findPickupTimeSlot(pickupTime);
  if (!slot) return null;
  return {
    start: new Date(`${dateYmd}T${slot.start}:00${PICKUP_UTC_OFFSET}`),
    end: new Date(`${dateYmd}T${slot.end}:00${PICKUP_UTC_OFFSET}`),
  };
}

/**
 * Returns the earliest allowed pickup instant in UTC+7:
 * - When `pickupTime` is provided (non-empty): start of the chosen slot (null if invalid slot).
 * - When `pickupTime` is absent/empty (legacy order without pickupTime): 00:00:00+07:00 of `dateYmd`.
 */
export function getEarliestAllowedPickupAt(
  dateYmd: string,
  pickupTime?: unknown,
): Date | null {
  if (!isValidCalendarDate(dateYmd)) return null;
  const hasSlot =
    pickupTime !== undefined &&
    pickupTime !== null &&
    !(typeof pickupTime === 'string' && pickupTime.trim() === '');
  if (!hasSlot) {
    return new Date(`${dateYmd}T00:00:00${PICKUP_UTC_OFFSET}`);
  }
  const bounds = getPickupWindowBounds(dateYmd, pickupTime);
  return bounds ? bounds.start : null;
}

/**
 * Classifies a desired pickup date + time slot against `now` in Asia/Ho_Chi_Minh (UTC+7):
 * - UPCOMING: future date, or today with `now < slot.start`
 * - ONGOING:  today with `slot.start <= now < slot.end` (selectable with informational warning)
 * - EXPIRED:  today with `now >= slot.end` (not selectable)
 * - PAST_DATE / INVALID_DATE / INVALID_SLOT: invalid inputs
 */
export function classifyPickupSlot(
  dateYmd: string,
  pickupTime: unknown,
  now: Date = new Date(),
): PickupScheduleValidationStatus {
  if (!isValidCalendarDate(dateYmd)) return 'INVALID_DATE';
  const bounds = getPickupWindowBounds(dateYmd, pickupTime);
  if (!bounds) return 'INVALID_SLOT';
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) {
    throw new RangeError('Invalid now date passed to classifyPickupSlot');
  }
  const todayVn = vietnamToday(now);
  if (dateYmd < todayVn) return 'PAST_DATE';
  if (dateYmd > todayVn) return 'UPCOMING';
  if (nowMs < bounds.start.getTime()) return 'UPCOMING';
  if (nowMs < bounds.end.getTime()) return 'ONGOING';
  return 'EXPIRED';
}

/** Returns true when a classified slot is allowed to be selected and submitted. */
export function isPickupSlotSelectable(status: PickupScheduleValidationStatus): boolean {
  return status === 'UPCOMING' || status === 'ONGOING';
}

/** Evaluates all 5 pickup slots for a given date against `now` (Asia/Ho_Chi_Minh). */
export function evaluatePickupSlotsForDate(
  dateYmd: string,
  now: Date = new Date(),
): PickupSlotEvaluation[] {
  const validDate = isValidCalendarDate(dateYmd);
  const todayVn = vietnamToday(now);
  const isPastDate = !validDate || dateYmd < todayVn;
  return PICKUP_TIME_SLOTS.map((slot) => {
    if (isPastDate) {
      return { slot, status: 'EXPIRED', selectable: false, showOngoingWarning: false };
    }
    const status = classifyPickupSlot(dateYmd, slot.value, now) as PickupSlotStatus;
    return {
      slot,
      status,
      selectable: status !== 'EXPIRED',
      showOngoingWarning: status === 'ONGOING',
    };
  });
}

/**
 * Computes the initial suggested departure instant for AutoPlan:
 * `max(earliestAllowedPickupAt, ceilToMinute(now))` — never in the past and aligned to minute-precision
 * UI pickers (`HH:mm`) as well as MySQL `DATETIME(0)` so truncating seconds on the client never pushes
 * the suggested time back into the past.
 */
export function suggestInitialPlannedDeparture(
  dateYmd: string,
  pickupTime?: unknown,
  now: Date = new Date(),
): Date | null {
  const earliest = getEarliestAllowedPickupAt(dateYmd, pickupTime);
  if (!earliest) return null;
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) {
    throw new RangeError('Invalid now date passed to suggestInitialPlannedDeparture');
  }
  const roundedNowMs = Math.ceil(nowMs / 60_000) * 60_000;
  return new Date(Math.max(earliest.getTime(), roundedNowMs));
}
