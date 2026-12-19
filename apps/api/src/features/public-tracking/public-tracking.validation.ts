import { z } from 'zod';

export const lookupSchema = z.object({
  orderCode: z.string().max(40).transform(value => value.trim())
    .pipe(z.string().min(1).max(20).regex(/^[A-Za-z0-9-]+$/)).transform(value => value.toUpperCase()),
  phoneLast4: z.string().length(4).regex(/^[0-9]{4}$/),
}).strict();
export type LookupInput = z.infer<typeof lookupSchema>;

/** Validate the entire stored value before removing known formatting. Never accept extensions. */
export function normalizeRecipientPhone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) return null;
  const phone = value.trim();
  if (!/^\+?[0-9 ()-]+$/.test(phone)) return null;
  let depth = 0;
  for (const char of phone) {
    if (char === '(' && ++depth > 1) return null;
    if (char === ')' && --depth < 0) return null;
  }
  if (depth !== 0 || /\( *\)/.test(phone)) return null;
  const digits = phone.replace(/^\+/, '').replace(/[ ()-]/g, '');
  return /^[0-9]{8,15}$/.test(digits) ? digits : null;
}

export function officialRecipientPhone(column: unknown, booking: unknown): string | null {
  const primaryAbsent = column === null || column === undefined || column === '';
  if (primaryAbsent) return normalizeRecipientPhone(booking);
  const primary = normalizeRecipientPhone(column);
  if (!primary) return null;
  const secondary = normalizeRecipientPhone(booking);
  // Existing reader priority is preserved, but stale dual writes must never grant either number access.
  return secondary !== null && secondary !== primary ? null : primary;
}

const time = z.string().datetime().nullable();
const country = z.enum(['VN', 'KH', 'CN']);
const coordinate = z.tuple([z.number().finite().min(-180).max(180), z.number().finite().min(-90).max(90)]);
const key = z.string().max(40).regex(/^[a-z0-9-]+$/);
export const snapshotSchema = z.object({
  schemaVersion: z.literal(1),
  status: z.enum(['APPROVED', 'PREPARING', 'READY', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'REJECTED']),
  international: z.boolean(),
  origin: z.object({ country, label: z.string().trim().min(1).max(100) }).strict(),
  destination: z.object({ country, label: z.string().trim().min(1).max(100) }).strict(),
  horseCount: z.number().int().nonnegative(),
  plannedDepartureAt: time, actualDepartureAt: time,
  plannedArrivalAt: time, actualArrivalAt: time, deliveredAt: time,
  lastTrackingUpdateAt: time, fetchedAt: z.string().datetime(),
  map: z.object({
    coverage: z.literal('PUBLIC_CHECKPOINTS_ONLY'),
    plannedSegments: z.array(z.object({ key, coordinates: z.array(coordinate).max(5000) }).strict()).max(25),
    confirmedSegments: z.array(z.object({ key, coordinates: z.array(coordinate).max(5000),
      confirmedAt: z.string().datetime(), evidence: z.enum(['MILESTONE', 'CHECKIN']) }).strict()).max(25),
    waypoints: z.array(z.object({ key, sequence: z.number().int().nonnegative(),
      kind: z.enum(['ORIGIN', 'REST_STOP', 'BORDER', 'DESTINATION']), label: z.string().max(100),
      lat: z.number().finite().min(-90).max(90).nullable(), lng: z.number().finite().min(-180).max(180).nullable(),
      confirmedAt: time, borderStage: z.enum(['ARRIVED', 'CLEARED']).optional() }).strict()).max(25),
    position: z.object({ lat: z.number().finite().min(-90).max(90), lng: z.number().finite().min(-180).max(180),
      confirmedAt: z.string().datetime(), label: z.string().max(100) }).strict().nullable(),
  }).strict().nullable(),
  progress: z.object({ step: z.number().int().min(0).max(4), label: z.enum([
    'Đã duyệt', 'Đang chuẩn bị', 'Sẵn sàng', 'Đang vận chuyển', 'Đã giao', 'Đã hủy', 'Đã từ chối',
  ]) }).strict(),
  events: z.array(z.object({ key, at: z.string().datetime(),
    title: z.string().trim().min(1).max(200),
    detail: z.string().trim().max(300).nullable().optional(),
    kind: z.enum(['DEPARTED', 'ARRIVED_AT_STOP', 'CUSTOMS_CLEARED', 'DELIVERED', 'WAYPOINT_CHECKIN']),
    photos: z.array(z.object({
      key,
      url: z.string().regex(/^\/public\/tracking\/photos\/[A-Za-z0-9._-]+$/).max(400),
      takenAt: z.string().datetime(),
    }).strict()).max(5).optional(),
  }).strict()).max(200),
  eventsTruncated: z.boolean(),
  welfare: z.object({ state: z.enum(['NOT_REPORTED', 'REPORTED_STABLE', 'ATTENTION', 'PARTIAL']),
    reportedCount: z.number().int().nonnegative(), notReportedCount: z.number().int().nonnegative(),
    attentionCount: z.number().int().nonnegative(), lastReportedAt: time }).strict(),
  care: z.object({
    summary: z.object({
      meals: z.number().int().nonnegative(),
      waterLiters: z.number().nonnegative(),
      rests: z.number().int().nonnegative(),
      restMinutes: z.number().int().nonnegative(),
    }).strict(),
    items: z.array(z.object({
      key, activityType: z.enum(['FEED', 'WATER', 'REST']),
      horseName: z.string().max(100).nullable(),
      detail: z.string().max(300).nullable(),
      performedAt: z.string().datetime(),
    }).strict()).max(100),
    photos: z.array(z.object({
      key, url: z.string().regex(/^\/public\/tracking\/photos\/[A-Za-z0-9._-]+$/).max(400),
      activityType: z.enum(['FEED', 'WATER', 'REST']),
      horseName: z.string().max(100).nullable(),
      performedAt: z.string().datetime(),
    }).strict()).max(30).optional(),
  }).strict().optional(),
  delay: z.object({ kind: z.literal('SCHEDULE_OVERDUE'), since: z.string().datetime() }).strict().nullable(),
  refresh: z.object({ enabled: z.boolean(), intervalSeconds: z.literal(60) }).strict(),
}).strict();
export type PublicTrackingSnapshot = z.infer<typeof snapshotSchema>;
