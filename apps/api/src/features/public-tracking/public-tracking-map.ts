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

function downsample(points: [number, number][], maxPoints: number): [number, number][] {
  if (points.length <= maxPoints) return points;
  const out: [number, number][] = [points[0]];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) out.push(points[Math.round(i * step)]);
  out.push(points[points.length - 1]);
  return out;
}

function closestVertexIndex(line: [number, number][], target: [number, number]): number {
  let best = 0, bestDist = Infinity;
  for (let i = 0; i < line.length; i++) {
    const dx = line[i][0] - target[0], dy = line[i][1] - target[1];
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) { bestDist = dist; best = i; }
  }
  return best;
}

/** Project an approved trip's stored route plan and checkpoint evidence into the public map snapshot.
 * Never reads device GPS (trip_positions) and never calls external routing providers.
 */
export function projectPublicMap(data: JourneyData | null, orderId: string, tripId: string,
  origin: keyof typeof countryNames, destination: keyof typeof countryNames, now: number,
  originLabel?: string, destinationLabel?: string): MapSnapshot {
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
    savedRoute?.calculatedAt !== route.calculatedAt || timestamp(route.calculatedAt) > savedAt + 1000) return null;

  const deduped = route.geometry.coordinates
    .filter((point, index, all) => index === 0 || !same(point, all[index - 1]))
    .map(point => [point[0], point[1]] as [number, number]);
  const line = downsample(deduped, 5000);
  if (line.length < 2) return null;

  const confirmed = new Map<number, { at: string; evidence: 'MILESTONE' | 'CHECKIN' }>();
  const leg = data.legs[0].id;
  for (const event of data.evidence) {
    const at = timestamp(event.at);
    if (event.legId !== leg || !Number.isFinite(at) || at < approvedAt || at > now) continue;
    let index = -1;
    let evidence: 'MILESTONE' | 'CHECKIN' = 'MILESTONE';
    if (event.kind === 'CHECKIN') { index = plan.waypoints.findIndex(point => point.id === event.waypointId); evidence = 'CHECKIN'; }
    else if (event.kind === 'DEPARTED') index = 0;
    else if (event.kind === 'ARRIVED_AT_STOP' || event.kind === 'DELIVERED') index = plan.waypoints.length - 1;
    if (index < 0) continue;
    const time = new Date(at).toISOString();
    const existing = confirmed.get(index);
    if (!existing || time >= existing.at) confirmed.set(index, { at: time, evidence });
  }

  const safeOrigin = (originLabel?.trim() || countryNames[origin]).slice(0, 100);
  const safeDestination = (destinationLabel?.trim() || countryNames[destination]).slice(0, 100);
  const waypoints: NonNullable<MapSnapshot>['waypoints'] = [];
  plan.waypoints.forEach((point, index) => {
    if (origin === destination && point.kind === 'BORDER') return;
    let label = point.label.trim().slice(0, 100);
    if (point.kind === 'ORIGIN') label = safeOrigin;
    else if (point.kind === 'DESTINATION') label = safeDestination;
    else if (point.kind === 'BORDER' && point.gateCode) {
      const gate = Object.values(BORDER_GATES).find(item => item.code === point.gateCode);
      if (gate) {
        const sides = origin === 'VN' ? [gate.exit, gate.entry] : [gate.entry, gate.exit];
        const side = sides[point.borderStage === 'ARRIVED' ? 0 : 1];
        if (side) label = side.name.slice(0, 100);
      }
    }
    const publicPoint: NonNullable<MapSnapshot>['waypoints'][number] = {
      key: `point-${index}`, sequence: index, kind: point.kind,
      label: label || `Điểm dừng ${index + 1}`,
      lat: point.latitude, lng: point.longitude, confirmedAt: confirmed.get(index)?.at ?? null,
    };
    if (point.kind === 'BORDER' && point.borderStage) publicPoint.borderStage = point.borderStage;
    waypoints.push(publicPoint);
  });

  const plannedSegments: NonNullable<MapSnapshot>['plannedSegments'] = [{ key: 'planned-0', coordinates: line }];
  const confirmedSegments: NonNullable<MapSnapshot>['confirmedSegments'] = [];
  let furthest = -1;
  for (const [index] of confirmed) {
    if (index > furthest) furthest = index;
  }

  let position: NonNullable<MapSnapshot>['position'] = null;
  if (furthest >= 0 && furthest < plan.waypoints.length) {
    const wp = plan.waypoints[furthest];
    const hit = confirmed.get(furthest)!;
    const wpPublic = waypoints.find(item => item.sequence === furthest);
    position = {
      lat: wp.latitude, lng: wp.longitude, confirmedAt: hit.at,
      label: wpPublic?.label ?? `Vị trí hiện tại`,
    };
    if (furthest === plan.waypoints.length - 1) {
      confirmedSegments.push({ key: 'confirmed-0', coordinates: line, confirmedAt: hit.at, evidence: hit.evidence });
    } else if (furthest > 0) {
      const idx = closestVertexIndex(line, [wp.longitude, wp.latitude]);
      const slice = line.slice(0, Math.max(2, idx + 1));
      if (slice.length >= 2) {
        confirmedSegments.push({ key: 'confirmed-0', coordinates: slice, confirmedAt: hit.at, evidence: hit.evidence });
      }
    }
  }
  return { coverage: 'PUBLIC_CHECKPOINTS_ONLY', plannedSegments, confirmedSegments, waypoints, position };
}
