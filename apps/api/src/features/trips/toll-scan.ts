import { DataSource, EntityManager } from 'typeorm';
import type { TollPassage } from '@my-project/shared';
import { TOLL_STATIONS } from '../../database/seed/toll-stations';
import { LngLat, projectOnLine } from '../tracking/trackmap.geo';
import { acrossGate, countryCode } from './trip-autoplan';
import { routeSteps } from './trip-map-provider';
import type { RoutePlan, RouteWaypoint } from './trip-route-plan';

/** `null` khi dịch vụ bản đồ lỗi: quản lý vẫn nhập phí bằng tay. */
export type TollScan = { revision: number; passages: TollPassage[] };
type Step = Awaited<ReturnType<typeof routeSteps>>[number][number];
const STATION_OFFSET_KM = 0.06, NEAR_DEG = 0.02, MIN_EXPRESSWAY_KM = 1;

/** Giải mã polyline độ chính xác 5 của OSRM. */
export function decodePolyline(text: string): LngLat[] {
  const line: LngLat[] = []; let index = 0, lat = 0, lng = 0;
  const next = () => { let shift = 0, value = 0, byte: number; do { byte = text.charCodeAt(index++) - 63; value |= (byte & 31) << shift; shift += 5; } while (byte >= 32); return value & 1 ? ~(value >> 1) : value >> 1; };
  while (index < text.length) { lat += next(); lng += next(); line.push([lng / 1e5, lat / 1e5]); }
  return line;
}
/** Số hiệu cao tốc: Việt Nam CT.*, Trung Quốc G hoặc S kèm 1–2 số, G kèm 4 số. G321 là quốc lộ nên không tính. */
export function expressway(ref: string | undefined, country: string): string | null {
  const codes = (ref ?? '').split(/[;,]/).map(code => code.trim());
  return codes.find(code => country === 'VN' ? /^CT\.?\s?\d/.test(code) : country === 'CN' && /^(G|S)\d{1,2}$|^G\d{4}$/.test(code)) ?? null;
}
/** Nhiều đoạn cao tốc trên bản đồ chỉ có tên, thiếu số hiệu ("南友高速"). 高速 đứng cuối mới là cao tốc; đường nhánh có thêm chữ phía sau. */
const namedExpressway = (name: string | undefined, country: string) => !!name && (country === 'CN' ? /高速(公路)?$/.test(name) : country === 'VN' && /^(Đường )?cao tốc /i.test(name));

/** Nước của từng chặng giữa hai điểm liền nhau: đổi sau mỗi điểm đã qua cửa khẩu. */
export function legCountries(waypoints: RouteWaypoint[], origin: string): string[] {
  let country = origin;
  return waypoints.slice(0, -1).map(point => {
    if (point.borderStage === 'CLEARED') country = acrossGate(point.gateCode, country);
    return country;
  });
}
/** Nước trên tuyến mà hệ thống chưa có dữ liệu cao tốc và trạm thu phí (Campuchia): quản lý phải nhập tay. */
export async function manualTollCountries(db: DataSource | EntityManager, tripId: string): Promise<string[]> {
  const [trip] = await db.query('SELECT t.route_plan routePlan,o.origin_country origin FROM trips t JOIN orders o ON o.id=t.order_id WHERE t.id=?', [tripId]);
  const waypoints = json<RoutePlan>(trip?.routePlan)?.waypoints ?? [];
  return [...new Set(legCountries(waypoints, countryCode(trip?.origin) ?? 'VN'))].filter(country => country !== 'VN' && country !== 'CN');
}
function stationsOn(step: Step): string[] {
  const line = decodePolyline(step.geometry);
  if (line.length < 2) return [];
  const lngs = line.map(p => p[0]), lats = line.map(p => p[1]);
  const west = Math.min(...lngs) - NEAR_DEG, east = Math.max(...lngs) + NEAR_DEG, south = Math.min(...lats) - NEAR_DEG, north = Math.max(...lats) + NEAR_DEG;
  return TOLL_STATIONS.filter(([, booths]) => booths.some(([lat, lng]) => lat > south && lat < north && lng > west && lng < east
    && projectOnLine(line, [lng, lat]).offsetKm <= STATION_OFFSET_KM)).map(([name]) => name);
}
/**
 * Cao tốc cộng km theo từng tuyến có tên. Trạm BOT chỉ tính khi nằm trên đường có số hiệu không phải cao tốc:
 * trạm ở nhánh ra vào cao tốc đã nằm trong phí theo km, không tính hai lần.
 */
export function tollPassages(legs: Step[][], countries: string[]): TollPassage[] {
  const roads = new Map<string, TollPassage & { km: number }>(), stations = new Map<string, TollPassage>();
  let last = '';
  // Đoạn thiếu số hiệu lấy theo số hiệu của đoạn cùng tên, để không tách một cao tốc thành hai dòng.
  const codeOf = new Map<string, string>();
  legs.forEach((steps, i) => { for (const step of steps) { const code = expressway(step.ref, countries[i]); if (code && step.name && !codeOf.has(step.name)) codeOf.set(step.name, code); } });
  legs.forEach((steps, i) => {
    const country = countries[i];
    if (country !== 'VN' && country !== 'CN') return;
    for (const step of steps) {
      const code = expressway(step.ref, country) ?? (namedExpressway(step.name, country) ? codeOf.get(step.name!) ?? step.name! : null);
      if (code) {
        // Trung Quốc gộp theo số hiệu vì tên đoạn chỉ có chữ Hán và đổi liên tục.
        // Hầm, cầu, nhánh nối và đường dẫn trên cao tốc Việt Nam cộng vào đoạn vừa đi, không tách thành dòng riêng.
        const named = country === 'VN' && step.name?.replace(/–/g, '-').match(/^(?:Đường )?(?:dẫn )?(cao tốc .+)$/i)?.[1];
        const name = named ? named[0].toUpperCase() + named.slice(1) : country === 'VN' && last || `Cao tốc ${code}`;
        if (country === 'VN') last = name;
        const road = roads.get(country + name) ?? { kind: 'EXPRESSWAY' as const, country, name, km: 0 };
        road.km += step.distance / 1000;
        roads.set(country + name, road);
      } else if (country === 'VN' && step.ref) {
        for (const name of stationsOn(step)) if (!stations.has(name)) stations.set(name, { kind: 'STATION', country, name: `Trạm ${name}` });
      }
    }
  });
  return [...[...roads.values()].map(road => ({ ...road, km: Math.round(road.km) })).filter(road => road.km >= MIN_EXPRESSWAY_KM), ...stations.values()];
}

const json = <T>(value: unknown): T | null => (typeof value === 'string' ? JSON.parse(value) : value ?? null) as T | null;
/** Cầu đường của tuyến đang lưu; quét một lần cho mỗi phiên bản tuyến rồi giữ trong `trips.toll_scan`. */
export async function tollScan(db: DataSource | EntityManager, tripId: string, fetchImpl: typeof fetch = fetch): Promise<TollScan | null> {
  const [trip] = await db.query(`SELECT t.route_plan routePlan,t.route_plan_revision revision,t.toll_scan scan,o.origin_country origin
    FROM trips t JOIN orders o ON o.id=t.order_id WHERE t.id=?`, [tripId]);
  const plan = json<RoutePlan>(trip?.routePlan), revision = Number(trip?.revision), saved = json<TollScan>(trip?.scan);
  if (!plan?.selectedRoute) return null;
  if (saved?.revision === revision) return saved;
  try {
    const legs = await routeSteps(plan.waypoints, fetchImpl);
    const scan: TollScan = { revision, passages: tollPassages(legs, legCountries(plan.waypoints, countryCode(trip.origin) ?? 'VN')) };
    await db.query('UPDATE trips SET toll_scan=? WHERE id=? AND route_plan_revision=?', [JSON.stringify(scan), tripId, revision]);
    return scan;
  } catch { return null; }
}
