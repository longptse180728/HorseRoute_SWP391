import { BORDER_GATES } from '../trips/border-gates';
import { routeInputKey, routePlanSchema } from '../trips/trip-route-plan';
import type { PublicTrackingSnapshot } from './public-tracking.validation';
import type { StoredTime } from './public-tracking.repository';

export interface JourneyData {
  orderId: string; tripId: string; planStatus: string; revision: number; saveCount: number;
  routePlan: unknown; savedPlan: unknown; savedAt: StoredTime;
  approvedAt: StoredTime; approvedBy: string | null; approvalActor: string | null;
  reviewPlan: unknown; reviewAt: StoredTime;
  legs: { id: string }[];
  evidence: { legId: string; waypointId: string | null; kind: string; at: StoredTime }[];
}
type MapSnapshot = PublicTrackingSnapshot['map'];
function parsed(value: unknown): Record<string, unknown> | null {
  try { const result = typeof value === 'string' ? JSON.parse(value) : value;
    return result && typeof result === 'object' && !Array.isArray(result) ? result : null;
  } catch { return null; }
}
function timestamp(value: StoredTime): number {
  if (!value) return NaN;
  return new Date(value instanceof Date ? value : /^\d{4}-\d{2}-\d{2} /.test(value)
    ? value.replace(' ', 'T') + 'Z' : value).getTime();
}
const countryNames = { VN: 'Việt Nam', KH: 'Campuchia', CN: 'Trung Quốc' } as const;
const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];

/** Public catalog provenance is required; BORDER kind/name alone never establishes privacy.
 * Unknown geometry is NOT snapped, approximated, interpolated, joined across gaps or rebuilt.
 * A stored edge is publishable only when both its vertices are catalog-backed adjacent plan points.
 */
export function projectPublicMap(data: JourneyData | null, orderId: string, tripId: string,
  origin: keyof typeof countryNames, destination: keyof typeof countryNames, now: number): MapSnapshot {
  if (!data || data.orderId !== orderId || data.tripId !== tripId || data.planStatus !== 'APPROVED' ||
    !Number.isInteger(data.revision) || data.revision < 1 || Number(data.saveCount) !== data.revision || data.legs.length !== 1) return null;
  const decoded = parsed(data.routePlan);
  const result = routePlanSchema.safeParse(decoded);
  if (!result.success || !result.data.selectedRoute) return null;
  const plan = result.data, route = plan.selectedRoute!;
  const saved = parsed(data.savedPlan), savedRoute = parsed(saved?.selectedRoute);
  const savedWaypoints = routePlanSchema.safeParse({ version: saved?.version, waypoints: saved?.waypoints, selectedRoute: null });
  const review = parsed(data.reviewPlan);
  const approvedAt = timestamp(data.approvedAt), savedAt = timestamp(data.savedAt), reviewAt = timestamp(data.reviewAt);
  if (![approvedAt, savedAt, reviewAt].every(Number.isFinite) || savedAt > approvedAt || approvedAt > now ||
    reviewAt < approvedAt || reviewAt - approvedAt > 300000 ||
    !data.approvedBy || data.approvalActor !== data.approvedBy || review?.planStatus !== 'APPROVED' ||
    review.approvedBy !== data.approvedBy || timestamp(review.approvedAt as StoredTime) !== approvedAt ||
    route.inputKey !== routeInputKey(plan.waypoints) || saved?.version !== plan.version ||
    savedRoute?.inputKey !== route.inputKey || !savedWaypoints.success ||
    JSON.stringify(savedWaypoints.data.waypoints) !== JSON.stringify(plan.waypoints) ||
    savedRoute?.provider !== route.provider || savedRoute?.distanceM !== route.distanceM || savedRoute?.durationS !== route.durationS ||
    savedRoute?.calculatedAt !== route.calculatedAt || timestamp(route.calculatedAt) > savedAt) return null;

  const safe = new Map<number, { label: string; point: [number, number] }>();
  if (origin !== destination) plan.waypoints.forEach((point, index) => {
    if (point.kind !== 'BORDER' || !point.gateCode) return;
    const gate = Object.values(BORDER_GATES).find(gate => gate.code === point.gateCode);
    if (!gate) return;
    const sides = origin === 'VN' ? [gate.exit, gate.entry] : [gate.entry, gate.exit];
    if (sides[0].country !== countryNames[origin] || sides[1].country !== countryNames[destination]) return;
    const side = sides[point.borderStage === 'ARRIVED' ? 0 : 1];
    if (point.latitude === side.latitude && point.longitude === side.longitude) {
      safe.set(index, { label: side.name, point: [side.longitude, side.latitude] });
    }
  });
  if (safe.size === 0) return null; // No domestic public anchor catalog exists in the current source.

  const confirmed = new Map<number, string>();
  const leg = data.legs[0].id;
  for (const event of data.evidence) {
    const at = timestamp(event.at);
    if (event.legId !== leg || !Number.isFinite(at) || at < approvedAt || at > now) continue;
    let index = -1;
    if (event.kind === 'CHECKIN') index = plan.waypoints.findIndex(point => point.id === event.waypointId);
    else if (event.kind === 'DEPARTED') index = 0;
    else if (event.kind === 'DELIVERED') index = plan.waypoints.length - 1;
    if (index < 0) continue;
    const time = new Date(at).toISOString();
    if (confirmed.has(index) && confirmed.get(index) !== time) return null;
    confirmed.set(index, time);
  }
  const waypoints: NonNullable<MapSnapshot>['waypoints'] = [];
  plan.waypoints.forEach((point, index) => {
    const known = safe.get(index);
    if (!known && point.kind !== 'ORIGIN' && point.kind !== 'DESTINATION') return;
    const publicPoint: NonNullable<MapSnapshot>['waypoints'][number] = {
      key: `point-${index}`, sequence: index, kind: point.kind,
      label: known?.label ?? (point.kind === 'ORIGIN' ? `Điểm gửi (${countryNames[origin]})` : `Điểm nhận (${countryNames[destination]})`),
      lat: known?.point[1] ?? null, lng: known?.point[0] ?? null, confirmedAt: confirmed.get(index) ?? null,
    };
    if (known && point.borderStage) publicPoint.borderStage = point.borderStage;
    waypoints.push(publicPoint);
  });

  const plannedSegments: NonNullable<MapSnapshot>['plannedSegments'] = [];
  const confirmedSegments: NonNullable<MapSnapshot>['confirmedSegments'] = [];
  const seen = new Set<number>();
  const line = route.geometry.coordinates.filter((point, index, all) => index === 0 || !same(point, all[index - 1]));
  for (let i = 1; i < line.length; i++) {
    const from = Array.from(safe).find(([, value]) => same(value.point, line[i - 1]));
    const to = Array.from(safe).find(([, value]) => same(value.point, line[i]));
    if (!from || !to || to[0] !== from[0] + 1 || seen.has(from[0])) continue;
    seen.add(from[0]);
    const coordinates: [number, number][] = [[line[i - 1][0], line[i - 1][1]], [line[i][0], line[i][1]]];
    plannedSegments.push({ key: `segment-${from[0]}`, coordinates });
    const start = confirmed.get(from[0]), end = confirmed.get(to[0]);
    if (start && end && start <= end) confirmedSegments.push({
      key: `confirmed-${from[0]}`, coordinates, confirmedAt: end, evidence: 'CHECKIN',
    });
  }
  let position: NonNullable<MapSnapshot>['position'] = null;
  for (const [index, known] of safe) {
    const at = confirmed.get(index);
    if (at && (!position || at >= position.confirmedAt)) position = {
      lat: known.point[1], lng: known.point[0], confirmedAt: at, label: `Mốc công khai: ${known.label}`,
    };
  }
  return { coverage: 'PUBLIC_CHECKPOINTS_ONLY', plannedSegments, confirmedSegments, waypoints, position };
}
