import type { PublicTrackingSnapshot } from '@my-project/shared';
import { apiBaseUrl } from '../../lib/api-base';
import { validateLookup, type LookupPair } from './lookup-input';

export type TrackingFailureKind = 'invalid' | 'unavailable' | 'throttled' | 'network' | 'server' | 'protocol' | 'aborted';
/** Deliberately excludes native error, request/config, input and response-body references. */
export class PublicTrackingError extends Error {
  constructor(readonly kind: TrackingFailureKind, readonly retryAfterMs = 0) { super('Public tracking request failed'); }
}
export function retryAfterMs(value: string | null, now = Date.now()): number {
  if (!value) return 0;
  if (/^[0-9]+$/.test(value.trim())) return Math.min(Number(value.trim()) * 1000, 2147483647000);
  const until = Date.parse(value); return Number.isFinite(until) ? Math.max(0, until - now) : 0;
}
const statuses = ['APPROVED', 'PREPARING', 'READY', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'REJECTED'];
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
/** Lightweight transport guard, not a duplicate of backend Zod authorization/privacy schemas. */
export function readSnapshot(value: unknown): PublicTrackingSnapshot {
  if (!object(value) || value.schemaVersion !== 1 || !statuses.includes(String(value.status)) ||
    !object(value.origin) || !object(value.destination) || !object(value.progress) || !object(value.welfare) ||
    !object(value.refresh) || value.refresh.intervalSeconds !== 60 || typeof value.refresh.enabled !== 'boolean' ||
    typeof value.international !== 'boolean' || !Array.isArray(value.events) || typeof value.eventsTruncated !== 'boolean' ||
    !Number.isInteger(value.horseCount) || Number(value.horseCount) < 0 ||
    !['VN', 'KH', 'CN'].includes(String(value.origin.country)) || !['VN', 'KH', 'CN'].includes(String(value.destination.country)) ||
    typeof value.origin.label !== 'string' || typeof value.destination.label !== 'string' ||
    !Number.isInteger(value.progress.step) || Number(value.progress.step) < 0 || Number(value.progress.step) > 4 || typeof value.progress.label !== 'string' ||
    !['NOT_REPORTED', 'REPORTED_STABLE', 'ATTENTION', 'PARTIAL'].includes(String(value.welfare.state)) ||
    !['reportedCount', 'notReportedCount', 'attentionCount'].every(key => Number.isInteger(value.welfare && (value.welfare as Record<string, unknown>)[key]) && Number((value.welfare as Record<string, unknown>)[key]) >= 0)) {
    throw new PublicTrackingError('protocol');
  }
  const date = (entry: unknown): entry is string | null => entry === null || (typeof entry === 'string' && Number.isFinite(Date.parse(entry)));
  const map = value.map;
  const segment = (entry: unknown) => object(entry) && Array.isArray(entry.coordinates);
  if (map !== null && (!object(map) || !Array.isArray(map.plannedSegments) || !Array.isArray(map.confirmedSegments) ||
    !map.plannedSegments.every(segment) || !map.confirmedSegments.every(segment) || !Array.isArray(map.waypoints) ||
    !map.waypoints.every(point => object(point) && typeof point.label === 'string' &&
      (point.lat === null || typeof point.lat === 'number') && (point.lng === null || typeof point.lng === 'number')) ||
    (map.position !== null && (!object(map.position) || typeof map.position.lat !== 'number' || typeof map.position.lng !== 'number' || typeof map.position.label !== 'string')))) {
    throw new PublicTrackingError('protocol');
  }
  if (!['plannedDepartureAt', 'actualDepartureAt', 'plannedArrivalAt', 'actualArrivalAt', 'deliveredAt', 'lastTrackingUpdateAt']
    .every(key => date(value[key])) || typeof value.fetchedAt !== 'string' || !date(value.fetchedAt) || !date(value.welfare.lastReportedAt) ||
    !value.events.every(event => object(event) && typeof event.key === 'string' && typeof event.title === 'string' &&
      (event.detail === undefined || event.detail === null || typeof event.detail === 'string') &&
      typeof event.at === 'string' && date(event.at) && ['DEPARTED', 'ARRIVED_AT_STOP', 'CUSTOMS_CLEARED', 'DELIVERED', 'WAYPOINT_CHECKIN'].includes(String(event.kind))) ||
    (value.delay !== null && (!object(value.delay) || value.delay.kind !== 'SCHEDULE_OVERDUE' || typeof value.delay.since !== 'string' || !date(value.delay.since))) ||
    (value.map !== null && (!object(value.map) || value.map.coverage !== 'PUBLIC_CHECKPOINTS_ONLY' ||
      !Array.isArray(value.map.plannedSegments) || !Array.isArray(value.map.confirmedSegments) || !Array.isArray(value.map.waypoints)))) {
    throw new PublicTrackingError('protocol');
  }
  // Backend owns strict outbound validation. Copy the public top-level allowlist, never spread a transport object.
  const data = value as unknown as PublicTrackingSnapshot;
  return { schemaVersion: 1, status: data.status, international: data.international,
    origin: { country: data.origin.country, label: data.origin.label }, destination: { country: data.destination.country, label: data.destination.label },
    horseCount: data.horseCount, plannedDepartureAt: data.plannedDepartureAt, actualDepartureAt: data.actualDepartureAt,
    plannedArrivalAt: data.plannedArrivalAt, actualArrivalAt: data.actualArrivalAt, deliveredAt: data.deliveredAt,
    lastTrackingUpdateAt: data.lastTrackingUpdateAt, fetchedAt: data.fetchedAt, map: data.map,
    progress: { step: data.progress.step, label: data.progress.label }, events: data.events, eventsTruncated: data.eventsTruncated,
    welfare: { state: data.welfare.state, reportedCount: data.welfare.reportedCount, notReportedCount: data.welfare.notReportedCount,
      attentionCount: data.welfare.attentionCount, lastReportedAt: data.welfare.lastReportedAt },
    ...(object(value.care) && object(value.care.summary) && Array.isArray(value.care.items) ? { care: data.care } : {}),
    delay: data.delay && { kind: 'SCHEDULE_OVERDUE', since: data.delay.since }, refresh: { enabled: data.refresh.enabled, intervalSeconds: 60 } };
}
export function createPublicTrackingClient(baseUrl = apiBaseUrl || '/api/v1', transport: typeof fetch = fetch) {
  return async (pair: LookupPair, signal: AbortSignal): Promise<PublicTrackingSnapshot> => {
    const parsed = validateLookup(pair.orderCode, pair.phoneLast4);
    if (!parsed.ok) throw new PublicTrackingError('invalid');
    let response: Response;
    try {
      response = await transport(baseUrl.replace(/\/+$/, '') + '/public/tracking/lookup', {
        method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderCode: parsed.pair.orderCode, phoneLast4: parsed.pair.phoneLast4 }),
      });
    } catch { throw new PublicTrackingError(signal.aborted ? 'aborted' : 'network'); }
    const wait = retryAfterMs(response.headers.get('Retry-After'));
    if (!response.ok) throw new PublicTrackingError(response.status === 404 ? 'unavailable' : response.status === 400 ? 'invalid'
      : response.status === 429 ? 'throttled' : 'server', wait);
    try { return readSnapshot(await response.json()); }
    catch { throw new PublicTrackingError('protocol', wait); }
  };
}
export const lookupPublicTracking = createPublicTrackingClient();
