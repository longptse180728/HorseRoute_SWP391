import { DataSource, EntityManager } from 'typeorm';
import { MAP_REQUEST_HEADERS, routingUrl } from '../../shared/config/map-services';
import { countryCode } from './trip-autoplan';
import { distanceM } from './route-autoplan';

type DB = DataSource | EntityManager;
export type Point = { latitude: number; longitude: number };
export type Garage = Point & { id: string; name: string; country: string };
export type Drive = { km: number; minutes: number };
const ROAD_FACTOR = 1.3, EMPTY_KMH = 50, TRUCK_FACTOR = 1.25, MAX_CACHE = 2_000;

/** Quãng đường chạy rỗng giữa gara và điểm lấy/giao. Có sẵn kết quả đường bộ thì dùng, chưa có thì ước tính từ khoảng cách thẳng. */
const cache = new Map<string, Drive>();
const key = (a: Point, b: Point) => [a.latitude, a.longitude, b.latitude, b.longitude].map(v => v.toFixed(4)).join(',');
export function drive(a: Point, b: Point): Drive {
  const known = cache.get(key(a, b));
  if (known) return known;
  const km = distanceM([a.longitude, a.latitude], [b.longitude, b.latitude]) * ROAD_FACTOR / 1000;
  return { km: Math.round(km), minutes: Math.round(km / EMPTY_KMH * 60) };
}
/** Hỏi OSRM một lần cho mọi cặp gara ↔ điểm. Gọi ngoài transaction; lỗi thì bỏ qua và dùng ước tính. */
export async function warmDrives(garages: Garage[], points: Point[]): Promise<void> {
  const base = routingUrl();
  const missing = points.filter(p => garages.some(g => !cache.has(key(g, p)) || !cache.has(key(p, g))));
  if (!base.includes('/route/v1/') || !garages.length || !missing.length) return;
  const all: Point[] = [...garages, ...missing];
  const url = `${base.replace('/route/v1/', '/table/v1/')}${all.map(p => `${p.longitude},${p.latitude}`).join(';')}?annotations=distance,duration`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(6_000), headers: MAP_REQUEST_HEADERS });
    const data = await response.json() as { code?: string; distances?: (number | null)[][]; durations?: (number | null)[][] };
    if (data.code !== 'Ok' || !data.distances || !data.durations) return;
    if (cache.size > MAX_CACHE) cache.clear();
    const save = (i: number, j: number) => {
      const metres = data.distances![i]?.[j], seconds = data.durations![i]?.[j];
      if (typeof metres === 'number' && typeof seconds === 'number') cache.set(key(all[i], all[j]), { km: Math.round(metres / 1000), minutes: Math.round(seconds * TRUCK_FACTOR / 60) });
    };
    for (let g = 0; g < garages.length; g++) for (let p = garages.length; p < all.length; p++) { save(g, p); save(p, g); }
  } catch { /* bản đồ lỗi: dùng ước tính */ }
}

export async function loadGarages(db: DB): Promise<Garage[]> {
  const rows: Record<string, string>[] = await db.query(`SELECT CAST(id AS CHAR) id,name,country,latitude,longitude FROM locations
    WHERE location_type='GARAGE' AND latitude IS NOT NULL ORDER BY id`);
  return rows.map(r => ({ id: r.id, name: r.name, country: r.country, latitude: Number(r.latitude), longitude: Number(r.longitude) }));
}
/** Gara gần điểm giao nhất trong cùng nước, để xe rỗng không phải qua lại cửa khẩu. Nước đó chưa có gara thì lấy gara gần nhất. */
export function returnGarage(garages: Garage[], point: Point, country: string | null): Garage | undefined {
  const local = garages.filter(g => g.country === country);
  return [...(local.length ? local : garages)].sort((a, b) => drive(point, a).km - drive(point, b).km)[0];
}

export type TripEnds = { pickup: Point; delivery: Point; deliveryCountry: string | null };
const toPoint = (raw: unknown): Point | null => {
  const value = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<Point> | null;
  return value && Number.isFinite(value.latitude) && Number.isFinite(value.longitude) ? { latitude: value.latitude!, longitude: value.longitude! } : null;
};
export const ENDS = `JSON_EXTRACT(t.route_plan,'$.waypoints[0]') pickup,JSON_EXTRACT(t.route_plan,'$.waypoints[last]') delivery,o.destination_country destinationCountry`;
export function tripEnds(row: { pickup?: unknown; delivery?: unknown; destinationCountry?: string | null } | undefined): TripEnds | null {
  const pickup = toPoint(row?.pickup ?? null), delivery = toPoint(row?.delivery ?? null);
  return pickup && delivery ? { pickup, delivery, deliveryCountry: countryCode(row!.destinationCountry) } : null;
}

type ChainRow = { id: string; tripId: string; orderStatus: string; returnGarageId: string | null; departure: Date | null; pickup: unknown; delivery: unknown; destinationCountry: string | null };
/** Các chuyến chưa xong của xe: chuyến đang chạy trước, rồi theo giờ đi; chuyến chưa có lịch ở cuối. */
const chainRows = (db: DB, vehicleId: string): Promise<ChainRow[]> => db.query(`SELECT CAST(tv.id AS CHAR) id,CAST(t.id AS CHAR) tripId,o.status orderStatus,
  CAST(tv.return_garage_id AS CHAR) returnGarageId,t.planned_departure_at departure,${ENDS}
  FROM trip_vehicles tv JOIN trips t ON t.id=tv.trip_id JOIN orders o ON o.id=t.order_id
  WHERE tv.vehicle_id=? AND o.status NOT IN ('DELIVERED','CANCELLED') ORDER BY (o.status='IN_TRANSIT') DESC,t.planned_departure_at IS NULL,t.planned_departure_at,t.id`, [vehicleId]);
async function parkedGarage(db: DB, vehicleId: string): Promise<string | null> {
  const [vehicle] = await db.query('SELECT CAST(current_garage_id AS CHAR) garageId FROM vehicles WHERE id=?', [vehicleId]);
  return vehicle?.garageId ?? null;
}

/**
 * Tính lại gara xuất phát và gara về cho các chuyến sắp tới của xe theo thứ tự ngày đi: chuyến sau xuất phát từ gara mà chuyến trước về.
 * Gọi trong transaction, sau khi đã khóa xe.
 */
export async function rechainVehicle(db: DB, vehicleId: string, garages?: Garage[]): Promise<void> {
  const list = garages ?? await loadGarages(db);
  let at = await parkedGarage(db, vehicleId);
  for (const row of await chainRows(db, vehicleId)) {
    if (row.orderStatus === 'IN_TRANSIT') { at = row.returnGarageId ?? at; continue; }
    const ends = tripEnds(row), from = list.find(g => g.id === at), to = ends ? returnGarage(list, ends.delivery, ends.deliveryCountry) : undefined;
    await db.query('UPDATE trip_vehicles SET depart_garage_id=?,approach_min=?,return_garage_id=?,return_min=? WHERE id=?',
      [from?.id ?? null, from && ends ? drive(from, ends.pickup).minutes : null, to?.id ?? null, to && ends ? drive(ends.delivery, to).minutes : null, row.id]);
    if (to) at = to.id;
  }
}

/** Gara xe sẽ đứng ngay trước giờ đi của chuyến đang xét. */
export async function garageBefore(db: DB, vehicleId: string, tripId: string, departure: Date | null): Promise<string | null> {
  let at = await parkedGarage(db, vehicleId);
  for (const row of await chainRows(db, vehicleId)) {
    if (row.tripId === tripId || !row.returnGarageId) continue;
    if (row.orderStatus === 'IN_TRANSIT' || (departure && row.departure && row.departure < departure)) at = row.returnGarageId;
  }
  return at;
}

export type VehiclePlace = {
  kind: 'MOVING' | 'RETURNING' | 'GARAGE' | 'UNKNOWN'; garageId: string | null; garageName: string | null;
  latitude: number | null; longitude: number | null;
  /** Giờ GPS ghi (MOVING) hoặc giờ dự kiến về tới gara (RETURNING). */
  at: string | null;
};
/** Xe đang ở đâu: GPS của tổ lái khi đang chở, trên đường về gara sau khi giao, hoặc gara đang đậu. */
export async function vehiclePlaces(db: DB, ids: string[]): Promise<Map<string, VehiclePlace>> {
  const places = new Map<string, VehiclePlace>();
  if (!ids.length) return places;
  const parked = await db.query(`SELECT CAST(v.id AS CHAR) id,CAST(g.id AS CHAR) garageId,g.name garageName,g.latitude,g.longitude,
    (SELECT MAX(tv.return_eta) FROM trip_vehicles tv JOIN trips t ON t.id=tv.trip_id JOIN orders o ON o.id=t.order_id
      WHERE tv.vehicle_id=v.id AND o.status='DELIVERED' AND tv.return_eta>UTC_TIMESTAMP()) eta
    FROM vehicles v LEFT JOIN locations g ON g.id=v.current_garage_id WHERE v.id IN (?)`, [ids]);
  for (const r of parked) places.set(r.id, {
    kind: !r.garageId ? 'UNKNOWN' : r.eta ? 'RETURNING' : 'GARAGE', garageId: r.garageId ?? null, garageName: r.garageName ?? null,
    latitude: r.latitude === null ? null : Number(r.latitude), longitude: r.longitude === null ? null : Number(r.longitude), at: r.eta ? new Date(r.eta).toISOString() : null,
  });
  const moving: { id: string; tripVehicleId: string; tripId: string }[] = await db.query(`SELECT CAST(tv.vehicle_id AS CHAR) id,CAST(tv.id AS CHAR) tripVehicleId,CAST(tv.trip_id AS CHAR) tripId
    FROM trip_vehicles tv JOIN trips t ON t.id=tv.trip_id JOIN orders o ON o.id=t.order_id WHERE o.status='IN_TRANSIT' AND tv.vehicle_id IN (?)`, [ids]);
  for (const m of moving) {
    const [p] = await db.query(`SELECT latitude,longitude,recorded_at recordedAt FROM trip_positions WHERE trip_id=?
      AND user_id IN (SELECT user_id FROM trip_assignments WHERE trip_vehicle_id=?) ORDER BY recorded_at DESC LIMIT 1`, [m.tripId, m.tripVehicleId]);
    places.set(m.id, { kind: 'MOVING', garageId: null, garageName: null, latitude: p ? Number(p.latitude) : null, longitude: p ? Number(p.longitude) : null, at: p ? new Date(p.recordedAt).toISOString() : null });
  }
  return places;
}
