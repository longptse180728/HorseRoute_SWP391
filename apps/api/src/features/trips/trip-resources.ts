import { DataSource, EntityManager } from 'typeorm';
import { ConflictException } from '../../shared/core/error.response';
import { rechainVehicle } from './vehicle-garages';
type DB = DataSource | EntityManager;
type Kind = 'vehicle'|'crew';
type Owner = { tripId:string; orderCode:string };
export const activeResourceOrder = "o.status NOT IN ('DELIVERED','CANCELLED')";
export const resourceIds = (ids: string[]) => [...new Set(ids)].sort((a,b) => a.length-b.length || a.localeCompare(b));
/** Khung giờ chuyến; `approachMin`/`returnMin` là phút chạy rỗng từ gara tới điểm lấy và từ điểm giao về gara. */
export type TripWindow = { departure: Date|null; arrival: Date|null; approachMin?: number|null; returnMin?: number|null; orderStatus?: string };
type ResourceUse = TripWindow & Owner & { orderStatus:string; returnEta: Date|null };

/** Mọi chuyến đang giữ xe hoặc người, kể cả chuyến đã giao mà xe còn trên đường về gara. Tổ lái theo xe của mình. */
async function resourceUses(db: DB, kind: Kind, id: string): Promise<ResourceUse[]> {
  const from = kind==='vehicle' ? 'trip_vehicles tv JOIN trips t ON t.id=tv.trip_id'
    : 'trip_assignments a JOIN trips t ON t.id=a.trip_id LEFT JOIN trip_vehicles tv ON tv.id=a.trip_vehicle_id';
  return db.query(`SELECT DISTINCT CAST(t.id AS CHAR) tripId,o.order_code orderCode,o.status orderStatus,t.planned_departure_at departure,t.planned_arrival_at arrival,
    tv.approach_min approachMin,tv.return_min returnMin,tv.return_eta returnEta FROM ${from} JOIN orders o ON o.id=t.order_id
    WHERE ${kind==='vehicle'?'tv.vehicle_id':'a.user_id'}=? AND (${activeResourceOrder} OR (o.status='DELIVERED' AND tv.return_eta>UTC_TIMESTAMP())) ORDER BY tripId`,[id]);
}
export async function resourceOwners(db: DB, kind: Kind, id: string): Promise<Owner[]> {
  return (await resourceUses(db,kind,id)).filter(u=>u.orderStatus!=='DELIVERED').map(({tripId,orderCode})=>({tripId,orderCode}));
}
const MIN = 60_000;
/** Từ lúc rời gara tới lúc về gara; null khi chuyến chưa có lịch. Chuyến đang chạy trễ giờ thì tính tới hiện tại. */
function busyTime(use: TripWindow & { returnEta?: Date|null }): { from:number; until:number }|null {
  const now = Date.now();
  if (use.returnEta && use.orderStatus==='DELIVERED') return { from:0, until:use.returnEta.getTime() };
  if (!use.departure || !use.arrival) return null;
  let from = use.departure.getTime()-(use.approachMin ?? 0)*MIN, until = use.arrival.getTime();
  if (use.orderStatus==='IN_TRANSIT') { from = Math.min(from,now); until = Math.max(until,now); }
  return { from, until: until+(use.returnMin ?? 0)*MIN };
}
/**
 * Các chuyến khác trùng khung giờ với chuyến này. Chuyến nào chưa có lịch thì chưa biết có trùng không nên coi là trùng;
 * riêng xe đang về gara sắp rảnh thì chỉ trùng khi đã biết lịch, lúc lưu lịch sẽ kiểm tra lại.
 * `window` ghi đè lịch và phút chạy rỗng đã lưu (khi đang sửa lịch hoặc xem thử một xe chưa gắn vào chuyến).
 */
export async function resourceConflicts(db: DB, kind: Kind, id: string, tripId: string, window?: TripWindow): Promise<Owner[]> {
  const uses = await resourceUses(db,kind,id), own = uses.find(u=>u.tripId===tripId);
  const mine = busyTime({ departure: window?.departure ?? own?.departure ?? null, arrival: window?.arrival ?? own?.arrival ?? null,
    approachMin: window?.approachMin ?? own?.approachMin, returnMin: window?.returnMin ?? own?.returnMin, orderStatus: window?.orderStatus });
  return uses.filter(u=>u.tripId!==tripId).filter(u=>{
    const other = busyTime(u);
    if (!mine && u.orderStatus==='DELIVERED') return false;
    return !mine || !other || (mine.from<other.until && other.from<mine.until);
  }).map(u=>({tripId:u.tripId,orderCode:u.orderCode}));
}
export async function assertNoConflict(db: DB, kind: Kind, id:string, tripId:string, window?: TripWindow) {
  const [other] = await resourceConflicts(db,kind,id,tripId,window);
  if (other) throw new ConflictException(`${kind==='vehicle'?'Xe':'Nhân sự'} ${id} trùng khung giờ với đơn ${other.orderCode}, tính cả thời gian từ gara tới điểm lấy và về gara.`);
}
/** Rảnh trong khung giờ này. Trạng thái bận mà không có chuyến tương ứng là do đặt tay, nên coi là không dùng được. */
export async function resourceFree(db: DB, kind: Kind, id:string, tripId:string, stored:string|null, window?: TripWindow) {
  if (stored!=='AVAILABLE') {
    const states = (await resourceUses(db,kind,id)).map(u=>u.orderStatus);
    if (!(stored==='RESERVED' ? states.some(s=>s!=='DELIVERED') : stored && states.includes('IN_TRANSIT'))) return false;
  }
  return !(await resourceConflicts(db,kind,id,tripId,window)).length;
}
// All writers lock vehicles first, then users/profiles, in numeric ID order. Call inside a transaction.
export async function lockResources(db: DB, vehicles: string[], crew: string[]) {
  for (const id of resourceIds(vehicles)) await db.query('SELECT id FROM vehicles WHERE id=? FOR UPDATE',[id]);
  for (const id of resourceIds(crew)) {
    await db.query('SELECT id FROM users WHERE id=? FOR UPDATE',[id]);
    await db.query('SELECT user_id FROM crew_profiles WHERE user_id=? FOR UPDATE',[id]);
  }
}
/** Trạng thái lưu trên xe/người suy từ mọi chuyến đang giữ; `override` là trạng thái chuyến đang được đổi trong transaction này. */
export async function refreshResourceStatus(db: DB, kind: Kind, id:string, tripId:string, actor?:string|null, override?:string) {
  const states = (await resourceUses(db,kind,id)).filter(u=>!override || u.tripId!==tripId).map(u=>u.orderStatus);
  if (override) states.push(override);
  const active = states.filter(s=>s!=='DELIVERED' && s!=='CANCELLED');
  const value = active.includes('IN_TRANSIT') ? (kind==='vehicle'?'IN_TRANSIT':'IN_TRIP') : active.length ? 'RESERVED' : 'AVAILABLE';
  const [before] = await db.query(kind==='vehicle'?'SELECT status FROM vehicles WHERE id=?':'SELECT work_status status FROM crew_profiles WHERE user_id=?',[id]);
  if (before?.status===value) return;
  await db.query(kind==='vehicle'?'UPDATE vehicles SET status=? WHERE id=?':'UPDATE crew_profiles SET work_status=? WHERE user_id=?',[value,id]);
  await db.query("INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value) VALUES (?,?,?,'RESOURCE_STATUS',?,?)",
    [actor ?? null,kind==='vehicle'?'VEHICLE':'CREW_PROFILE',id,JSON.stringify({status:before?.status,tripId}),JSON.stringify({status:value,tripId})]);
}
export async function syncTripResources(db: DB, tripId:string, status:string, actor?:string|null) {
  const vehicles: {id:string}[] = await db.query('SELECT CAST(vehicle_id AS CHAR) id FROM trip_vehicles WHERE trip_id=?',[tripId]);
  const crew: {id:string}[] = await db.query('SELECT CAST(user_id AS CHAR) id FROM trip_assignments WHERE trip_id=?',[tripId]);
  await lockResources(db,vehicles.map(v=>v.id),crew.map(p=>p.id));
  const release = status==='DELIVERED' || status==='CANCELLED';
  const [plan] = await db.query('SELECT planned_departure_at departure,planned_arrival_at arrival FROM trips WHERE id=?',[tripId]);
  const window: TripWindow = { departure:plan?.departure ?? null, arrival:plan?.arrival ?? null, orderStatus:status };
  for (const [kind,rows] of [['vehicle',vehicles],['crew',crew]] as const) for(const {id} of rows) {
    if (!release) await assertNoConflict(db,kind,id,tripId,window);
    await refreshResourceStatus(db,kind,id,tripId,actor,status);
  }
  if (status==='DELIVERED') {
    // Giao xong: xe lên đường về gara gần điểm giao, tính theo giờ giao thật.
    await db.query(`UPDATE trip_vehicles tv JOIN vehicles v ON v.id=tv.vehicle_id
      SET tv.return_eta=DATE_ADD(UTC_TIMESTAMP(),INTERVAL tv.return_min MINUTE),v.current_garage_id=tv.return_garage_id
      WHERE tv.trip_id=? AND tv.return_garage_id IS NOT NULL AND tv.return_eta IS NULL`,[tripId]);
  } else if (status!=='CANCELLED') {
    // Sửa lại chuyến đã giao: xe chưa về gara.
    await db.query(`UPDATE trip_vehicles tv JOIN vehicles v ON v.id=tv.vehicle_id SET v.current_garage_id=COALESCE(tv.depart_garage_id,v.current_garage_id),tv.return_eta=NULL
      WHERE tv.trip_id=? AND tv.return_eta IS NOT NULL`,[tripId]);
  }
  // Đơn đã hủy không còn trong chuỗi chuyến của xe, chuyến sau phải tính lại gara xuất phát.
  if (status==='CANCELLED') for (const {id} of vehicles) await rechainVehicle(db,id);
}
