import { DataSource, EntityManager } from 'typeorm';
import { estimateDurationDays, type VehicleClass } from '@my-project/shared';

/** Số liệu báo giá lấy từ kế hoạch quản lý đã duyệt, không nhập tay: km tuyến đường bộ, xe đã phân công, số ngày của chuyến. */
export type QuoteBasis = { tripId: string; distanceKm: number; fleet: VehicleClass[]; vehicleClass: VehicleClass; durationDays: number };
const RANK: Record<VehicleClass, number> = { LIGHT: 0, MEDIUM: 1, HEAVY: 2 }, DAY_MS = 86_400_000;

type BasisResult = { basis: QuoteBasis } | { reason: string; tripId: string | null };

/** Chỉ báo giá khi cả hai việc đã xong: kế hoạch được duyệt và hồ sơ ngựa được thẩm định viên duyệt. */
export async function quoteBasis(db: DataSource | EntityManager, orderId: string): Promise<BasisResult> {
  const plan = await planBasis(db, orderId), pending = await assessmentPending(db, orderId);
  if (!pending) return plan;
  return 'basis' in plan ? { tripId: null, reason: pending } : { ...plan, reason: `${plan.reason} ${pending}` };
}
async function assessmentPending(db: DataSource | EntityManager, orderId: string): Promise<string | null> {
  const [assessment] = await db.query('SELECT status FROM specialist_assessments WHERE order_id=?', [orderId]);
  if (assessment?.status === 'APPROVED') return null;
  if (!assessment) return 'Hồ sơ ngựa chưa có thẩm định viên tiếp nhận.';
  if (assessment.status === 'NEED_INFO') return 'Hồ sơ ngựa đang chờ khách bổ sung giấy tờ.';
  if (assessment.status === 'REJECTED') return 'Hồ sơ ngựa đã bị từ chối thẩm định.';
  return 'Thẩm định viên chưa duyệt xong hồ sơ ngựa.';
}
async function planBasis(db: DataSource | EntityManager, orderId: string): Promise<BasisResult> {
  const [trip] = await db.query(`SELECT CAST(id AS CHAR) id,plan_status status,planned_departure_at departure,planned_arrival_at arrival,
    JSON_EXTRACT(route_plan,'$.selectedRoute.distanceM') distanceM FROM trips WHERE order_id=? ORDER BY id DESC LIMIT 1`, [orderId]);
  if (!trip) return { tripId: null, reason: 'Điều phối viên chưa lập lộ trình cho đơn này.' };
  if (trip.status === 'PENDING_APPROVAL') return { tripId: trip.id, reason: 'Kế hoạch đang chờ bạn duyệt. Duyệt lộ trình và phân công xong mới lập được báo giá.' };
  if (trip.status !== 'APPROVED') return { tripId: trip.id, reason: 'Điều phối viên chưa hoàn tất lộ trình và phân công xe, nhân sự.' };
  const vehicles: { type: VehicleClass; drivers: string; escorts: string }[] = await db.query(`SELECT v.vehicle_type type,
    (SELECT COUNT(*) FROM trip_assignments a WHERE a.trip_vehicle_id=tv.id AND a.role='DRIVER') drivers,
    (SELECT COUNT(*) FROM trip_assignments a WHERE a.trip_vehicle_id=tv.id AND a.role='ESCORT') escorts
    FROM trip_vehicles tv JOIN vehicles v ON v.id=tv.vehicle_id WHERE tv.trip_id=? ORDER BY tv.id`, [trip.id]);
  if (!vehicles.length || vehicles.some(v => !Number(v.drivers) || !Number(v.escorts))) return { tripId: trip.id, reason: 'Chuyến chưa phân công đủ xe, tài xế và người hộ tống.' };
  const metres = Number(trip.distanceM);
  if (!(metres > 0)) return { tripId: trip.id, reason: 'Kế hoạch chưa có tuyến đường bộ đã lưu.' };
  const distanceKm = Math.max(1, Math.round(metres / 1000)), fleet = vehicles.map(v => v.type);
  const durationDays = trip.departure && trip.arrival ? Math.min(60, Math.max(1, Math.ceil((trip.arrival - trip.departure) / DAY_MS))) : estimateDurationDays(distanceKm);
  return { basis: { tripId: trip.id, distanceKm, fleet, vehicleClass: [...fleet].sort((a, b) => RANK[b] - RANK[a])[0], durationDays } };
}
/** Báo giá đã lưu còn đúng với kế hoạch hiện tại không. */
export const sameBasis = (input: Partial<QuoteBasis>, basis: QuoteBasis) =>
  input.distanceKm === basis.distanceKm && input.durationDays === basis.durationDays && [...(input.fleet ?? [])].sort().join() === [...basis.fleet].sort().join();
