import { useEffect, useState } from 'react';
import {
  ONGOING_PICKUP_SLOT_WARNING,
  PICKUP_TIME_SLOTS,
  classifyPickupSlot,
  evaluatePickupSlotsForDate,
  isValidCalendarDate,
  normalizePickupTimeSlot,
  vietnamToday,
  type PickupScheduleValidationStatus,
  type PickupSlotEvaluation,
  type PickupTimeSlotValue,
} from '@my-project/shared';

export type LastSubmittedSchedule = {
  desiredDepartureDate: string;
  pickupTime: string | null;
};

export const PICKUP_SLOT_LABEL = 'Khung giờ đón mong muốn';
export const PICKUP_TIMEZONE_NOTE = 'Giờ Việt Nam (UTC+7)';
export const ALL_SLOTS_EXPIRED_TODAY_MESSAGE =
  'Tất cả khung giờ đón hôm nay đã kết thúc. Vui lòng chọn ngày đón khác.';
export const EXPIRED_SELECTED_SLOT_MESSAGE =
  'Khung giờ đón mong muốn bạn chọn đã kết thúc. Vui lòng chọn khung giờ hợp lệ khác.';
export const NEED_INFO_KEPT_SCHEDULE_NOTE =
  'Bạn đang giữ nguyên lịch đón mong muốn đã gửi trước đó. Đơn vị vận chuyển sẽ tiếp tục xử lý và sắp xếp thời gian đón phù hợp.';
export const MANAGER_SCHEDULE_OVERDUE_WARNING =
  'Lịch đón theo kế hoạch đã qua. Vui lòng kiểm tra khả năng vận chuyển trước khi xác nhận sẵn sàng. Nếu tiếp tục, khách hàng sẽ được thông báo rằng đơn vị vận chuyển sẽ sắp xếp đón ngựa trong thời gian sớm nhất có thể.';

export { ONGOING_PICKUP_SLOT_WARNING, PICKUP_TIME_SLOTS, vietnamToday };

export interface EvaluatedBookingSchedule {
  todayVn: string;
  slots: PickupSlotEvaluation[];
  allExpiredToday: boolean;
  normalizedSlot: PickupTimeSlotValue | null;
  slotStatus: PickupScheduleValidationStatus | null;
  isKeptNeedInfoSchedule: boolean;
  isKeptExpiredNeedInfoSchedule: boolean;
  isKeptLegacySchedule: boolean;
  allowedPastDateYmd: string | null;
  showOngoingWarning: boolean;
  validationError: string | null;
}

/**
 * Pure UI schedule evaluator backed exclusively by @my-project/shared helpers.
 * Handles new orders (DRAFT) and NEED_INFO resubmissions using Backend's read-only lastSubmittedSchedule.
 */
export function evaluateBookingSchedule(
  dateYmd: string,
  pickupTime: string | null | undefined,
  now: Date = new Date(),
  options: { isNeedInfo?: boolean; lastSubmittedSchedule?: LastSubmittedSchedule | null } = {},
): EvaluatedBookingSchedule {
  const todayVn = vietnamToday(now);
  const validDate = isValidCalendarDate(dateYmd);
  const rawPickup = typeof pickupTime === 'string' ? pickupTime : '';
  const hasNonEmptyPickup = rawPickup.trim() !== '';
  const normalizedSlot = hasNonEmptyPickup ? normalizePickupTimeSlot(rawPickup) : null;

  const prev =
    options.isNeedInfo &&
    options.lastSubmittedSchedule &&
    isValidCalendarDate(options.lastSubmittedSchedule.desiredDepartureDate)
      ? {
          desiredDepartureDate: options.lastSubmittedSchedule.desiredDepartureDate,
          pickupTime: options.lastSubmittedSchedule.pickupTime
            ? normalizePickupTimeSlot(options.lastSubmittedSchedule.pickupTime)
            : null,
          valid:
            options.lastSubmittedSchedule.pickupTime === null ||
            normalizePickupTimeSlot(options.lastSubmittedSchedule.pickupTime) !== null,
        }
      : null;

  const trustedPrev = prev && prev.valid ? prev : null;
  const keptRegular = Boolean(
    trustedPrev &&
      trustedPrev.pickupTime !== null &&
      dateYmd === trustedPrev.desiredDepartureDate &&
      normalizedSlot === trustedPrev.pickupTime,
  );
  const keptLegacy = Boolean(
    trustedPrev &&
      trustedPrev.pickupTime === null &&
      dateYmd === trustedPrev.desiredDepartureDate &&
      !hasNonEmptyPickup,
  );
  const isKeptNeedInfoSchedule = keptRegular || keptLegacy;

  const baseSlots = validDate
    ? evaluatePickupSlotsForDate(dateYmd, now)
    : PICKUP_TIME_SLOTS.map((slot) => ({
        slot,
        status: 'UPCOMING' as const,
        selectable: true,
        showOngoingWarning: false,
      }));

  // Allow keeping or restoring the exact previously submitted NEED_INFO slot on its original date.
  const slots: PickupSlotEvaluation[] = baseSlots.map((item) => {
    if (
      trustedPrev &&
      trustedPrev.pickupTime === item.slot.value &&
      dateYmd === trustedPrev.desiredDepartureDate
    ) {
      return { ...item, selectable: true };
    }
    return item;
  });

  const allExpiredToday = Boolean(
    validDate &&
      dateYmd === todayVn &&
      !isKeptNeedInfoSchedule &&
      baseSlots.every((item) => !item.selectable),
  );

  const slotStatus =
    validDate && normalizedSlot ? classifyPickupSlot(dateYmd, normalizedSlot, now) : null;

  const isKeptExpiredNeedInfoSchedule = Boolean(
    isKeptNeedInfoSchedule &&
      (dateYmd < todayVn || (slotStatus !== null && slotStatus === 'EXPIRED')),
  );

  const showOngoingWarning = slotStatus === 'ONGOING';

  let validationError: string | null = null;
  if (!isKeptNeedInfoSchedule) {
    if (!dateYmd || !validDate) {
      validationError = 'Vui lòng chọn ngày đón mong muốn hợp lệ.';
    } else if (dateYmd < todayVn) {
      validationError = 'Ngày đón mong muốn không được ở quá khứ (Giờ Việt Nam, UTC+7).';
    } else if (allExpiredToday) {
      validationError = ALL_SLOTS_EXPIRED_TODAY_MESSAGE;
    } else if (!hasNonEmptyPickup) {
      validationError = 'Vui lòng chọn khung giờ đón mong muốn.';
    } else if (!normalizedSlot) {
      validationError = 'Khung giờ đón mong muốn không hợp lệ.';
    } else if (slotStatus === 'EXPIRED') {
      validationError = EXPIRED_SELECTED_SLOT_MESSAGE;
    }
  }

  return {
    todayVn,
    slots,
    allExpiredToday,
    normalizedSlot,
    slotStatus,
    isKeptNeedInfoSchedule,
    isKeptExpiredNeedInfoSchedule,
    isKeptLegacySchedule: keptLegacy,
    allowedPastDateYmd: trustedPrev ? trustedPrev.desiredDepartureDate : null,
    showOngoingWarning,
    validationError,
  };
}

/** Strips read-only metadata before sending an order payload to save/submit APIs. */
export function stripReadOnlyOrderFields<T extends Record<string, unknown>>(payload: T): Omit<T, 'lastSubmittedSchedule'> {
  const { lastSubmittedSchedule: _ignored, ...rest } = payload;
  return rest;
}

/** Keeps the UI clock fresh periodically and on tab visibility / window focus changes without polling any API. */
export function usePickupClock(intervalMs = 15_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = window.setInterval(refresh, intervalMs);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', refresh);
    };
  }, [intervalMs]);
  return now;
}
