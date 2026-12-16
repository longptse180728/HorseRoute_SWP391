import { TripWindow, assertNoConflict, lockResources, refreshResourceStatus, resourceConflicts, resourceFree, resourceIds, resourceOwners, syncTripResources } from './trip-resources';
import { ENDS, Garage, TripEnds, garageBefore, loadGarages, rechainVehicle, tripEnds, vehiclePlaces } from './vehicle-garages';
import { customsOf, isInternational } from '../orders/order-customs';
import { DataSource, EntityManager } from 'typeorm';
import { clearanceProblems } from '../clearance/clearance.gate';
import { TripSummary, TripLeg, TripPlanOptions, TripAssignment, CrewOption } from './trips.dto';
import type { NewRestStop } from './trip-autoplan';

const TIMEZONES: Record<string, string> = { VN: 'Asia/Ho_Chi_Minh', CN: 'Asia/Shanghai', KH: 'Asia/Phnom_Penh' };

export type AssignmentRow = Omit<TripAssignment, 'assignedAt'> & { assignedAt: Date; accountRole: string; accountStatus: string };
export type TripScope = { coordinatorId: string } | { manager: true };
export type TripRow = Omit<TripSummary, 'plannedDepartureAt' | 'plannedArrivalAt'> & {
  plannedDepartureAt: Date | null; plannedArrivalAt: Date | null;
  orderStatus: string; approvedBy: string | null; approvedAt: Date | null; returnReason: string | null;
  originAddress: string; destinationAddress: string; routePlan: unknown; routePlanRevision: number;
};
export type TripListRow = Omit<TripRow, 'routePlan' | 'routePlanRevision'> & {
  desiredDepartureDate: string | null; requestedPickupTime: string | null; horseCount: number | string; customerName?: string;
};
export type LegRow = Omit<TripLeg, 'plannedDepartureAt' | 'plannedArrivalAt' | 'fromLocationId' | 'fromLocationName' | 'toLocationId' | 'toLocationName'> & {
  fromLocationId: string | null; fromLocationName: string | null;
  toLocationId: string | null; toLocationName: string | null;
  plannedDepartureAt: Date; plannedArrivalAt: Date;
};
const listColumns = `CAST(t.id AS CHAR) AS id, CAST(t.order_id AS CHAR) AS orderId,
  o.order_code AS orderCode, t.plan_status AS planStatus, CAST(t.planned_by AS CHAR) AS plannedBy,
  t.planned_departure_at AS plannedDepartureAt, t.planned_arrival_at AS plannedArrivalAt,
  o.status AS orderStatus, CAST(t.approved_by AS CHAR) AS approvedBy, t.approved_at AS approvedAt, t.return_reason AS returnReason,
  o.origin_address AS originAddress, o.destination_address AS destinationAddress`;
const columns = `${listColumns}, t.route_plan AS routePlan, t.route_plan_revision AS routePlanRevision`;
function scopeWhere(scope: TripScope) {
  return 'coordinatorId' in scope
    ? { sql: 't.planned_by = ?', args: [scope.coordinatorId] }
    : { sql: '1=1', args: [] };
}
export class TripsRepository {
  constructor(private readonly db: DataSource | EntityManager) {}
  transaction<T>(work: (repository: TripsRepository) => Promise<T>): Promise<T> {
    return this.db.transaction('READ COMMITTED', manager => work(new TripsRepository(manager)));
  }
  async lockFleetResources(id: string, input: import('./trip-fleet.schema').TripFleetInput) {
    const oldVehicles = await this.fleet(id), oldCrew = await this.assignments(id);
    await lockResources(this.db, [...oldVehicles.map(v=>v.vehicleId),...input.vehicles.map(v=>v.vehicleId)],
      [...oldCrew.map(p=>p.userId),...input.vehicles.flatMap(v=>v.crew.map(p=>p.userId))]);
  }
  /** Người rảnh trong khung giờ của chuyến. `status` null nghĩa là chưa có hồ sơ chuyên môn. */
  async crewAvailable(id:string, tripId:string, status:string|null, window?: TripWindow) {
    return resourceFree(this.db,'crew',id,tripId,status,window ?? await this.tripWindow(tripId));
  }
  /** Tính lại gara cho các chuyến của xe rồi kiểm tra chuyến này còn kịp giờ với mọi chuyến trước và sau. */
  async settleFleet(id: string, vehicleIds: string[] = []): Promise<void> {
    const vehicles = (await this.fleet(id)).map(v=>v.vehicleId), crew = (await this.assignments(id)).map(p=>p.userId);
    if (!vehicles.length && !vehicleIds.length) return;
    const garages = await loadGarages(this.db);
    for (const vehicle of resourceIds([...vehicles,...vehicleIds])) await rechainVehicle(this.db,vehicle,garages);
    for (const vehicle of vehicles) await assertNoConflict(this.db,'vehicle',vehicle,id);
    for (const person of crew) await assertNoConflict(this.db,'crew',person,id);
  }
  garages(): Promise<Garage[]> { return loadGarages(this.db); }
  async tripEnds(id: string): Promise<TripEnds | null> {
    const [row] = await this.db.query(`SELECT ${ENDS} FROM trips t JOIN orders o ON o.id=t.order_id WHERE t.id=?`,[id]);
    return tripEnds(row);
  }
  vehiclePlaces(ids: string[]) { return vehiclePlaces(this.db,ids); }
  garageBefore(vehicleId: string, tripId: string, departure: Date | null) { return garageBefore(this.db,vehicleId,tripId,departure); }
  vehicleFree(vehicleId: string, tripId: string, stored: string, window: TripWindow) { return resourceFree(this.db,'vehicle',vehicleId,tripId,stored,window); }
  vehicleConflicts(vehicleId: string, tripId: string, window: TripWindow) { return resourceConflicts(this.db,'vehicle',vehicleId,tripId,window); }
  resourceOwners(kind:'vehicle'|'crew', id:string) { return resourceOwners(this.db,kind,id); }
  fleet(id: string): Promise<{ id: string; vehicleId: string; plateNumber: string; capacityStalls: number; horseCount: number | null }[]> {
    return this.db.query(`SELECT CAST(tv.id AS CHAR) id,CAST(tv.vehicle_id AS CHAR) vehicleId,
      v.license_plate plateNumber,v.capacity_stalls capacityStalls,tv.horse_count horseCount
      FROM trip_vehicles tv JOIN vehicles v ON v.id=tv.vehicle_id WHERE tv.trip_id=? ORDER BY tv.id`, [id]);
  }
  async replaceFleet(id: string, actor: string | null, input: import('./trip-fleet.schema').TripFleetInput) {
    const oldVehicles = await this.fleet(id), oldCrew = await this.assignments(id);
    await this.db.query('DELETE FROM trip_assignments WHERE trip_id=?', [id]);
    await this.db.query('DELETE FROM trip_vehicles WHERE trip_id=?', [id]);
    for (const vehicle of input.vehicles) {
      await this.db.query('INSERT INTO trip_vehicles(trip_id,vehicle_id,horse_count) VALUES (?,?,?)', [id,vehicle.vehicleId,vehicle.horseCount]);
      const [row] = await this.db.query('SELECT CAST(id AS CHAR) id FROM trip_vehicles WHERE trip_id=? AND vehicle_id=?', [id,vehicle.vehicleId]);
      for (const person of vehicle.crew) await this.db.query(`INSERT INTO trip_assignments
        (trip_id,trip_vehicle_id,user_id,role,assigned_by,assigned_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP())`,
        [id,row.id,person.userId,person.role,actor]);
    }
    for (const v of oldVehicles) await refreshResourceStatus(this.db,'vehicle',v.vehicleId,id,actor);
    for (const p of oldCrew) await refreshResourceStatus(this.db,'crew',p.userId,id,actor);
    await syncTripResources(this.db,id,'RESERVED',actor);
    await this.settleFleet(id,oldVehicles.map(v=>v.vehicleId));
    // Fleet is the source of truth; shared route legs no longer carry a single vehicle.
    await this.db.query('UPDATE legs SET vehicle_id=NULL WHERE trip_id=?', [id]);
  }
  async orderId(id: string): Promise<string | undefined> {
    const [row] = await this.db.query('SELECT CAST(order_id AS CHAR) AS orderId FROM trips WHERE id=?', [id]);
    return row?.orderId;
  }
  async lockOrder(id: string): Promise<{ status: string; desiredDepartureDate?: string | null; bookingDetails?: unknown } | undefined> {
    const [row] = await this.db.query(
      "SELECT status, DATE_FORMAT(desired_departure_date, '%Y-%m-%d') AS desiredDepartureDate, booking_details AS bookingDetails FROM orders WHERE id=? FOR UPDATE",
      [id],
    );
    return row;
  }
  async lockTrip(id: string): Promise<{ orderId: string; plannedBy: string; planStatus: string; routePlan: unknown; routePlanRevision: number; plannedDepartureAt?: Date | null } | undefined> {
    const [row] = await this.db.query(`SELECT CAST(order_id AS CHAR) AS orderId, CAST(planned_by AS CHAR) AS plannedBy,
      plan_status AS planStatus, route_plan AS routePlan, route_plan_revision AS routePlanRevision,
      planned_departure_at AS plannedDepartureAt FROM trips WHERE id=? FOR UPDATE`, [id]);
    return row;
  }
  lockLegs(id: string): Promise<{ id: string; seqNo: number; fromLocationId: string | null; toLocationId: string | null; vehicleId: string | null; status: string; actualDepartureAt: Date | null; actualArrivalAt: Date | null }[]> {
    return this.db.query(`SELECT CAST(id AS CHAR) AS id, seq_no AS seqNo,
      CAST(from_location_id AS CHAR) AS fromLocationId,CAST(to_location_id AS CHAR) AS toLocationId,
      CAST(vehicle_id AS CHAR) AS vehicleId,status,
      actual_departure_at AS actualDepartureAt, actual_arrival_at AS actualArrivalAt
      FROM legs WHERE trip_id=? ORDER BY seq_no,id FOR UPDATE`, [id]);
  }
  async hasHistory(id: string): Promise<boolean> {
    // Parent Trip/Leg locks also block new FK references until this transaction finishes.
    for (const sql of [
      'SELECT m.id FROM leg_milestones m JOIN legs l ON l.id=m.leg_id WHERE l.trip_id=? LIMIT 1 FOR UPDATE',
      'SELECT h.id FROM horse_logs h JOIN legs l ON l.id=h.leg_id WHERE l.trip_id=? LIMIT 1 FOR UPDATE',
      'SELECT c.id FROM horse_care_activities c WHERE c.trip_id=? LIMIT 1 FOR UPDATE',
      'SELECT i.id FROM incidents i LEFT JOIN legs l ON l.id=i.leg_id WHERE i.trip_id=? OR l.trip_id=? LIMIT 1 FOR UPDATE',
      'SELECT p.id FROM trip_positions p WHERE p.trip_id=? LIMIT 1 FOR UPDATE',
    ]) {
      const rows = await this.db.query(sql, sql.includes('OR l.trip_id') ? [id, id] : [id]);
      if (rows.length) return true;
    }
    return false;
  }
  async lockLocation(id: string): Promise<boolean> {
    const rows = await this.db.query('SELECT id FROM locations WHERE id=? FOR SHARE', [id]);
    return rows.length > 0;
  }
  async lockAvailableVehicle(id: string, tripId: string, exclusive = false, window?: TripWindow): Promise<boolean> {
    const [row] = await this.db.query(`SELECT status FROM vehicles WHERE id=? ${exclusive?'FOR UPDATE':'FOR SHARE'}`,[id]);
    if (!row) return false;
    return resourceFree(this.db,'vehicle',id,tripId,row.status,window ?? await this.tripWindow(tripId));
  }

  async writeLeg(tripId: string, actorId: string, leg: import('./trips.validation').LegacyTripPlanInput['legs'][number], seqNo: number) {
    const values = [leg.fromLocationId, leg.toLocationId, leg.vehicleId ?? null, new Date(leg.plannedDepartureAt), new Date(leg.plannedArrivalAt), actorId];
    if (leg.id) {
      await this.db.query(`UPDATE legs SET from_location_id=?,to_location_id=?,vehicle_id=?,planned_departure_at=?,
        planned_arrival_at=?,updated_by=?,updated_at=UTC_TIMESTAMP() WHERE id=? AND trip_id=?`, [...values, leg.id, tripId]);
    } else {
      await this.db.query(`INSERT INTO legs(from_location_id,to_location_id,vehicle_id,planned_departure_at,
        planned_arrival_at,updated_by,updated_at,trip_id,seq_no,status) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(),?,?,'NOT_STARTED')`, [...values, tripId, seqNo]);
    }
  }
  async writeRepresentativeLeg(tripId: string, actorId: string, existing: { id: string }[], departure: string, arrival: string) {
    const values = [new Date(departure), new Date(arrival), actorId];
    if (existing.length === 1) {
      await this.db.query(`UPDATE legs SET seq_no=1,from_location_id=NULL,to_location_id=NULL,vehicle_id=NULL,carrier_id=NULL,
        planned_departure_at=?,planned_arrival_at=?,updated_by=?,updated_at=UTC_TIMESTAMP() WHERE id=? AND trip_id=?`,
      [...values, existing[0].id, tripId]);
      return;
    }
    if (existing.length) await this.db.query('DELETE FROM legs WHERE trip_id=?', [tripId]);
    await this.db.query(`INSERT INTO legs(trip_id,seq_no,from_location_id,to_location_id,vehicle_id,carrier_id,
      planned_departure_at,planned_arrival_at,status,updated_by,updated_at)
      VALUES (?,1,NULL,NULL,NULL,NULL,?,?,'NOT_STARTED',?,UTC_TIMESTAMP())`, [tripId, ...values]);
  }
  async clearRepresentativeSchedule(id: string) {
    await this.db.query('DELETE FROM legs WHERE trip_id=?', [id]);
    await this.db.query('UPDATE trips SET planned_departure_at=NULL,planned_arrival_at=NULL WHERE id=?', [id]);
  }
  async updatePlanTimes(id: string, departure: string, arrival: string) {
    await this.db.query('UPDATE trips SET planned_departure_at=?,planned_arrival_at=? WHERE id=?', [new Date(departure), new Date(arrival), id]);
  }
  async audit(actor: string, id: string, before: string, after: string) {
    await this.db.query("INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value) VALUES (?,'TRIP',?,'SAVE_PLAN',?,?)", [actor, id, before, after]);
  }
  async writeRoutePlan(id: string, revision: number, plan: import('./trip-route-plan').RoutePlan): Promise<boolean> {
    const result = await this.db.query(`UPDATE trips SET route_plan=?, route_plan_revision=route_plan_revision+1
      WHERE id=? AND route_plan_revision=?`, [JSON.stringify(plan), id, revision]);
    return Number(result?.affectedRows) === 1;
  }
  async auditRoutePlan(actor: string, id: string, before: string, after: string) {
    await this.db.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value)
      VALUES (?,'TRIP',?,'SAVE_ROUTE_PLAN',?,?)`, [actor, id, before, after]);
  }
  async normalHorseCount(orderId: string): Promise<number> {
    const [row] = await this.db.query("SELECT COUNT(*) AS total FROM horses WHERE order_id=? AND order_status='NORMAL'", [orderId]);
    return Number(row.total);
  }
  async vehicleCapacity(id: string): Promise<number | undefined> {
    const [row] = await this.db.query('SELECT capacity_stalls AS capacity FROM vehicles WHERE id=?', [id]);
    return row?.capacity;
  }
  async vehicleOverlaps(tripId: string, vehicleId: string, departure: string, arrival: string): Promise<boolean> {
    const rows = await this.db.query(`SELECT l.id FROM legs l JOIN trips t ON t.id=l.trip_id JOIN orders o ON o.id=t.order_id
      WHERE (l.vehicle_id=? OR EXISTS(SELECT 1 FROM trip_vehicles tv WHERE tv.trip_id=t.id AND tv.vehicle_id=?)) AND t.id<>? AND t.plan_status='APPROVED'
      AND o.status IN ('APPROVED','PREPARING','READY','IN_TRANSIT')
      AND t.planned_departure_at < ? AND t.planned_arrival_at > ? LIMIT 1`,
      [vehicleId, vehicleId, tripId, new Date(arrival), new Date(departure)]);
    return rows.length > 0;
  }
  async crewOverlaps(tripId: string, userId: string, departure: string, arrival: string): Promise<boolean> {
    const rows = await this.db.query(`SELECT a.id FROM trip_assignments a
      JOIN trips t ON t.id=a.trip_id JOIN orders o ON o.id=t.order_id
      WHERE a.user_id=? AND t.id<>? AND t.plan_status='APPROVED'
      AND o.status IN ('APPROVED','PREPARING','READY','IN_TRANSIT')
      AND t.planned_departure_at < ? AND t.planned_arrival_at > ? LIMIT 1`,
      [userId, tripId, new Date(arrival), new Date(departure)]);
    return rows.length > 0;
  }
  async tripWindow(id: string): Promise<{ departure: Date; arrival: Date } | undefined> {
    const [row] = await this.db.query(`SELECT planned_departure_at AS departure,planned_arrival_at AS arrival
      FROM trips WHERE id=? AND planned_departure_at IS NOT NULL AND planned_arrival_at IS NOT NULL`, [id]);
    return row;
  }
  async lockTransportHorses(orderId: string): Promise<void> {
    await this.db.query('SELECT id FROM horses WHERE order_id=? ORDER BY id FOR SHARE', [orderId]);
  }
  async reviewPlan(id: string, actor: string, input: import('./trips.validation').ReviewTripPlanInput) {
    if (input.decision === 'APPROVED') {
      await this.db.query("UPDATE trips SET plan_status='APPROVED',approved_by=?,approved_at=UTC_TIMESTAMP(),return_reason=NULL WHERE id=?", [actor, id]);
    } else {
      await this.db.query("UPDATE trips SET plan_status='DRAFT',approved_by=NULL,approved_at=NULL,return_reason=? WHERE id=?", [input.reason, id]);
    }
  }
  async auditReview(actor: string, id: string, before: string, after: string, reason: string | null) {
    await this.db.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value,reason)
      VALUES (?,'TRIP',?,'REVIEW_PLAN',?,?,?)`, [actor, id, before, after, reason]);
  }
  /** Mã đơn để nội dung thông báo dễ đọc ("Đơn VCN-…"); thiếu thì về id chuyến. */
  private async tripLabel(tripId: string) {
    const [row] = await this.db.query('SELECT o.order_code AS code FROM trips t JOIN orders o ON o.id=t.order_id WHERE t.id=?', [tripId]);
    return row?.code ? `Đơn ${row.code}` : `Chuyến ${tripId}`;
  }
  async notifyPlanCoordinator(id: string, coordinatorId: string, decision: string, reason: string | null) {
    const message = `${await this.tripLabel(id)}: ${decision === 'APPROVED' ? 'kế hoạch đã được duyệt.' : 'kế hoạch được trả lại: ' + reason}`;
    await this.db.query(`INSERT INTO notifications(recipient_id,event_type,content,related_type,related_id,channel)
      VALUES (?,'TRIP_PLAN_REVIEWED',?,'TRIP',?,'IN_APP')`, [coordinatorId, message, id]);
  }
  async submitPlan(id: string, orderId: string) {
    await this.db.query(`UPDATE trips SET plan_status='PENDING_APPROVAL',approved_by=NULL,approved_at=NULL,return_reason=NULL WHERE id=?`, [id]);
    await this.db.query("UPDATE orders SET status='PREPARING' WHERE id=? AND status='APPROVED'", [orderId]);
  }
  async auditSubmission(actor: string, id: string, orderId: string, oldOrderStatus: string) {
    await this.db.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value)
      VALUES (?,'TRIP',?,'SUBMIT_PLAN',?,?)`, [actor, id,
      JSON.stringify({ planStatus: 'DRAFT', orderId, orderStatus: oldOrderStatus }),
      JSON.stringify({ planStatus: 'PENDING_APPROVAL', orderId, orderStatus: 'PREPARING' })]);
    if (oldOrderStatus === 'APPROVED') {
      await this.db.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value)
        VALUES (?,'ORDER',?,'PREPARE_TRIP',?,?)`, [actor, orderId,
        JSON.stringify({ status: oldOrderStatus }), JSON.stringify({ status: 'PREPARING', tripId: id })]);
    }
  }
  async notifyPlanManagers(id: string) {
    await this.db.query(`INSERT INTO notifications(recipient_id,event_type,content,related_type,related_id,channel)
      SELECT id,'TRIP_PLAN_SUBMITTED',?,'TRIP',?,'IN_APP' FROM users WHERE role='MANAGER' AND account_status='ACTIVE'`,
      [`${await this.tripLabel(id)}: kế hoạch đã được gửi, chờ quản lý duyệt.`, id]);
  }
  async assignmentOptions(tripId: string, window?: TripWindow): Promise<CrewOption[]> {
    const rows: {id:string;fullName:string;crewType:CrewOption['crewType'];workStatus:CrewOption['workStatus'];latitude:number|string|null;longitude:number|string|null;recordedAt:Date|string|null}[] = await this.db.query(`SELECT CAST(u.id AS CHAR) id,u.full_name fullName,cp.crew_type crewType,cp.work_status workStatus,
        latest.latitude,latest.longitude,latest.recordedAt
      FROM users u LEFT JOIN crew_profiles cp ON cp.user_id=u.id
      LEFT JOIN (
        SELECT ranked.user_id,ranked.latitude,ranked.longitude,ranked.recorded_at recordedAt
        FROM (SELECT p.user_id,p.latitude,p.longitude,p.recorded_at,
            ROW_NUMBER() OVER (PARTITION BY p.user_id ORDER BY p.recorded_at DESC,p.id DESC) rowNo
          FROM trip_positions p WHERE p.recorded_at >= UTC_TIMESTAMP() - INTERVAL 24 HOUR) ranked
        WHERE ranked.rowNo=1
      ) latest ON latest.user_id=u.id
      WHERE u.role='DRIVER_ESCORT' AND u.account_status='ACTIVE' ORDER BY u.full_name,u.id`);
    return Promise.all(rows.map(async row => {
      const { latitude, longitude, recordedAt, ...person } = row;
      return {
        ...person,
        selectable: !!person.crewType && await this.crewAvailable(person.id,tripId,person.workStatus,window),
        lastLocation: latitude === null || longitude === null || recordedAt === null ? null : {
          latitude: Number(latitude), longitude: Number(longitude),
          recordedAt: new Date(recordedAt).toISOString(),
        },
      };
    }));
  }

  assignments(id: string): Promise<AssignmentRow[]> {
    return this.db.query(`SELECT CAST(a.id AS CHAR) AS id,CAST(a.user_id AS CHAR) AS userId,u.full_name AS fullName,
      CAST(a.trip_vehicle_id AS CHAR) AS tripVehicleId,a.role,CAST(a.assigned_by AS CHAR) AS assignedBy,a.assigned_at AS assignedAt,
      u.role AS accountRole,u.account_status AS accountStatus,cp.crew_type AS crewType,cp.work_status AS workStatus
      FROM trip_assignments a JOIN users u ON u.id=a.user_id LEFT JOIN crew_profiles cp ON cp.user_id=u.id
      WHERE a.trip_id=? ORDER BY a.user_id,a.id`, [id]);
  }
  async lockCrewUser(id: string): Promise<{ role: string; accountStatus: string; crewType: string | null; workStatus: string | null } | undefined> {
    const [row] = await this.db.query(`SELECT u.role,u.account_status AS accountStatus,cp.crew_type AS crewType,cp.work_status AS workStatus
      FROM users u LEFT JOIN crew_profiles cp ON cp.user_id=u.id WHERE u.id=? FOR UPDATE`, [id]);
    return row;
  }
  async lockAssignments(id: string) {
    await this.db.query('SELECT id FROM trip_assignments WHERE trip_id=? ORDER BY user_id,id FOR UPDATE', [id]);
  }
  async insertAssignment(tripId: string, userId: string, role: string, actor: string) {
    await this.db.query('INSERT INTO trip_assignments(trip_id,user_id,role,assigned_by,assigned_at) VALUES (?,?,?,?,UTC_TIMESTAMP())', [tripId, userId, role, actor]);
  }
  async updateAssignment(id: string, role: string, actor: string) {
    await this.db.query('UPDATE trip_assignments SET role=?,assigned_by=?,assigned_at=UTC_TIMESTAMP() WHERE id=?', [role, actor, id]);
  }
  async deleteAssignment(id: string) {
    await this.db.query('DELETE FROM trip_assignments WHERE id=?', [id]);
  }
  async auditCrew(actor: string, tripId: string, before: string, after: string) {
    await this.db.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value)
      VALUES (?,'TRIP',?,'ASSIGN_CREW',?,?)`, [actor, tripId, before, after]);
  }
  async markOrderReady(orderId: string): Promise<boolean> {
    const result = await this.db.query("UPDATE orders SET status='READY' WHERE id=? AND status='PREPARING'", [orderId]);
    return Number(result?.affectedRows) === 1;
  }
  /** Tiền cọc của báo giá đã duyệt mới nhất và tổng tiền khách đã trả (mọi biên nhận của đơn). */
  async depositStatus(orderId: string): Promise<{ deposit: number | null; paid: number }> {
    const [row] = await this.db.query(`SELECT (SELECT q.deposit FROM order_quotes q WHERE q.order_id=? AND q.status='APPROVED' ORDER BY q.id DESC LIMIT 1) deposit,
      (SELECT COALESCE(SUM(r.amount),0) FROM order_receipts r WHERE r.order_id=?) paid`, [orderId, orderId]);
    return { deposit: row?.deposit === null || row?.deposit === undefined ? null : Number(row.deposit), paid: Number(row?.paid ?? 0) };
  }
  /** F-01: kết luận thẩm định và số giấy tờ ngựa không còn hợp lệ tới ngày đến dự kiến của chuyến. */
  async assessmentGate(orderId: string, tripId: string): Promise<{ status: string | null; badDocuments: number }> {
    const [row] = await this.db.query(`SELECT (SELECT a.status FROM specialist_assessments a WHERE a.order_id=?) status,
      (SELECT COUNT(*) FROM documents d JOIN horses h ON h.id=d.horse_id JOIN document_types t ON t.id=d.document_type_id
        WHERE h.order_id=? AND h.order_status<>'REMOVED' AND (d.status<>'VALID' OR (t.has_expiry=1 AND (d.expiry_date IS NULL
          OR d.expiry_date < DATE(COALESCE((SELECT COALESCE(tr.planned_arrival_at,tr.planned_departure_at) FROM trips tr WHERE tr.id=?),UTC_TIMESTAMP())))))) badDocuments`,
      [orderId, orderId, tripId]);
    return { status: row?.status ?? null, badDocuments: Number(row?.badDocuments ?? 0) };
  }
  /** F-02, F-13, F-15: giấy thông quan nhóm A và nhóm B chưa hợp lệ tới ngày đến dự kiến của chuyến. */
  async clearanceProblems(orderId: string, tripId: string): Promise<string[]> {
    const [row] = await this.db.query(`SELECT DATE_FORMAT(COALESCE(planned_arrival_at,planned_departure_at,UTC_TIMESTAMP()),'%Y-%m-%d') until FROM trips WHERE id=?`, [tripId]);
    return clearanceProblems(this.db, orderId, 'valid', row?.until ?? new Date().toISOString().slice(0, 10), true, true);
  }
  /** B13: chuyến quốc tế và số tờ khai hải quan trong booking_details. */
  async customsStatus(orderId: string): Promise<{ international: boolean; customsCode: string; importPermit: string; border: string }> {
    const [row] = await this.db.query('SELECT origin_country, destination_country, booking_details FROM orders WHERE id=?', [orderId]);
    return { international: isInternational(row?.origin_country, row?.destination_country), ...customsOf(row?.booking_details) };
  }
  async auditCustomsWaiver(actor: string, orderId: string, tripId: string, reason: string) {
    await this.db.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value,reason)
      VALUES (?,'ORDER',?,'START_WITHOUT_CUSTOMS',?,?,?)`, [actor, orderId, JSON.stringify({ customsCode: null }), JSON.stringify({ tripId }), reason]);
  }
  async auditDepositWaiver(actor: string, orderId: string, tripId: string, status: { deposit: number | null; paid: number }, reason: string) {
    await this.db.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value,reason)
      VALUES (?,'ORDER',?,'START_WITHOUT_DEPOSIT',?,?,?)`, [actor, orderId, JSON.stringify(status), JSON.stringify({ tripId }), reason]);
  }
  async auditOrderReady(actor: string, orderId: string, tripId: string, oldStatus: string) {
    await this.db.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value)
      VALUES (?,'ORDER',?,'MARK_READY',?,?)`, [actor, orderId,
      JSON.stringify({ status: oldStatus }), JSON.stringify({ status: 'READY', tripId })]);
  }
  async notifyOrderReady(orderId: string, tripId: string, now: Date = new Date()) {
    const [tripRow] = await this.db.query('SELECT planned_departure_at AS plannedDepartureAt FROM trips WHERE id=?', [tripId]);
    const plannedAt = tripRow?.plannedDepartureAt ? new Date(tripRow.plannedDepartureAt) : null;
    const validPlanned = Boolean(plannedAt && Number.isFinite(plannedAt.getTime()));
    const isOverdue = Boolean(validPlanned && plannedAt!.getTime() < now.getTime());
    const label = await this.tripLabel(tripId);
    let content: string;
    if (validPlanned && isOverdue) {
      content = `${label}: Đơn hàng đã sẵn sàng vận chuyển. Do lịch đón dự kiến đã qua, chúng tôi sẽ phối hợp với bạn để đón ngựa trong thời gian sớm nhất có thể.`;
    } else if (validPlanned) {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(plannedAt!);
      const read = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? '';
      const formattedOfficialPickup = `${read('hour')}:${read('minute')} ${read('day')}/${read('month')}/${read('year')} (giờ Việt Nam, UTC+7)`;
      content = `${label}: Quản lý đã xác nhận sẵn sàng vận chuyển. Lịch đón chính thức: ${formattedOfficialPickup}.`;
    } else {
      content = `${label}: Quản lý đã chuyển chuyến cho tổ lái, sẵn sàng vận chuyển.`;
    }
    await this.db.query(`INSERT INTO notifications(recipient_id,event_type,content,related_type,related_id,channel)
      SELECT id,'ORDER_READY',?,'ORDER',?,'IN_APP' FROM users WHERE id IN
      (SELECT customer_id FROM orders WHERE id=? UNION SELECT planned_by FROM trips WHERE id=? UNION SELECT user_id FROM trip_assignments WHERE trip_id=?)`,
    [content, orderId, orderId, tripId, tripId]);
  }
  async notifyCrew(tripId: string, userId: string, role: string | null) {
    const label = await this.tripLabel(tripId);
    const roleName = ({ DRIVER: 'tài xế', ESCORT: 'hộ tống' } as Record<string, string>)[role ?? ''] ?? role;
    await this.db.query(`INSERT INTO notifications(recipient_id,event_type,content,related_type,related_id,channel)
      VALUES (?,'TRIP_CREW_CHANGED',?,'TRIP',?,'IN_APP')`, [userId,
      role ? `${label}: bạn được phân công vai trò ${roleName}.` : `${label}: phân công của bạn đã được gỡ.`, tripId]);
  }
  async list(scope: TripScope, limit: number, offset: number, filters: { search?: string; status?: string } = {}): Promise<{ rows: TripListRow[]; total: number }> {
    const where = scopeWhere(scope);
    // Scope remains mandatory for both the results and filtered count.
    // "Đang chuẩn bị" gồm cả đơn vừa duyệt (APPROVED) đang chờ điều phối lập kế hoạch, nếu không điều phối không thấy việc mới.
    if (filters.status === 'PREPARING') where.sql += " AND o.status IN ('APPROVED','PREPARING')";
    else if (filters.status && filters.status !== 'all') { where.sql += ' AND o.status=?'; where.args.push(filters.status); }
    if (filters.search) {
      const term = '%' + filters.search.replace(/[!%_]/g, value => '!' + value) + '%';
      where.sql += " AND (CONCAT_WS(' ',o.order_code,o.origin_address,o.destination_address) LIKE ? ESCAPE '!' OR EXISTS (SELECT 1 FROM users customer WHERE customer.id=o.customer_id AND customer.full_name LIKE ? ESCAPE '!'))";
      where.args.push(term, term);
    }
    const rows: TripListRow[] = await this.db.query(`SELECT ${listColumns},
      (SELECT customer.full_name FROM users customer WHERE customer.id=o.customer_id) AS customerName,
      DATE_FORMAT(o.desired_departure_date, '%Y-%m-%d') AS desiredDepartureDate,
      CASE WHEN JSON_TYPE(JSON_EXTRACT(o.booking_details, '$.pickupTime')) = 'STRING'
        THEN JSON_UNQUOTE(JSON_EXTRACT(o.booking_details, '$.pickupTime')) ELSE NULL END AS requestedPickupTime,
      (SELECT COUNT(*) FROM horses h WHERE h.order_id=o.id AND h.order_status <> 'REMOVED') AS horseCount
      FROM orders o JOIN trips t ON t.order_id=o.id
      WHERE ${where.sql} ORDER BY t.id DESC LIMIT ? OFFSET ?`, [...where.args, limit, offset]);
    const [count] = await this.db.query(`SELECT COUNT(*) AS total FROM orders o JOIN trips t ON t.order_id=o.id
      WHERE ${where.sql}`, where.args);
    const total = Number(count.total);
    if (!Number.isSafeInteger(total)) throw new Error('Trip count exceeds safe integer range');
    return { rows, total };
  }
  async find(scope: TripScope, id: string): Promise<TripRow | undefined> {
    const where = scopeWhere(scope);
    const rows: TripRow[] = await this.db.query(`SELECT ${columns} FROM trips t JOIN orders o ON o.id=t.order_id
      WHERE t.id=? AND ${where.sql}`, [id, ...where.args]);
    return rows[0];
  }
  legs(id: string): Promise<LegRow[]> {
    return this.db.query(`SELECT CAST(l.id AS CHAR) AS id, l.seq_no AS seqNo,
      CAST(l.from_location_id AS CHAR) AS fromLocationId, f.name AS fromLocationName,
      CAST(l.to_location_id AS CHAR) AS toLocationId, dest.name AS toLocationName,
      CAST(l.vehicle_id AS CHAR) AS vehicleId, v.license_plate AS vehicleCode, v.status AS vehicleStatus,
      l.planned_departure_at AS plannedDepartureAt, l.planned_arrival_at AS plannedArrivalAt, l.status
      FROM legs l LEFT JOIN locations f ON f.id=l.from_location_id LEFT JOIN locations dest ON dest.id=l.to_location_id
      LEFT JOIN vehicles v ON v.id=l.vehicle_id WHERE l.trip_id=? ORDER BY l.seq_no ASC, l.id ASC`, [id]);
  }
  /** Dữ liệu đơn để tự lập lộ trình: địa chỉ, quốc gia, ngày khởi hành khách chọn và booking_details. */
  async autoplanSource(id: string): Promise<import('./trip-autoplan').AutoplanSource | undefined> {
    const [row] = await this.db.query(`SELECT o.origin_address AS originAddress, o.destination_address AS destinationAddress,
      o.origin_country AS originCountry, o.destination_country AS destinationCountry,
      DATE_FORMAT(o.desired_departure_date, '%Y-%m-%d') AS desiredDepartureDate, o.booking_details AS bookingDetails
      FROM trips t JOIN orders o ON o.id=t.order_id WHERE t.id=?`, [id]);
    return row;
  }
  systemParameters(codes: string[]): Promise<{ code: string; value: unknown }[]> {
    if (!codes.length) return Promise.resolve([]);
    return this.db.query('SELECT param_code AS code, param_value AS value FROM system_parameters WHERE param_code IN (?)', [codes]);
  }
  locations(): Promise<(Omit<TripPlanOptions['locations'][number], 'latitude' | 'longitude'> & { latitude: string | null; longitude: string | null })[]> {
    return this.db.query(`SELECT CAST(id AS CHAR) AS id, name, location_type AS locationType, country, timezone, address, latitude, longitude
      FROM locations WHERE location_type<>'GARAGE' ORDER BY name ASC, id ASC`);
  }
  /** Trạm thật tìm thấy khi tự lập tuyến. Trùng tên trong cùng nước thì giữ dòng đang có. */
  async addRestStops(stops: NewRestStop[], actorId: string): Promise<void> {
    for (const s of stops) {
      const result = await this.db.query(`INSERT INTO locations(name,location_type,country,timezone,address,latitude,longitude) VALUES (?,?,?,?,?,?,?)
        ON DUPLICATE KEY UPDATE id=id`, [s.name, s.kind, s.country, TIMEZONES[s.country] ?? TIMEZONES.VN, s.address, s.latitude, s.longitude]);
      if (result.affectedRows === 1) await this.db.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,new_value) VALUES (?,'LOCATION',?,'CREATE',?)`,
        [actorId, result.insertId, JSON.stringify({ ...s, source: 'OpenStreetMap' })]);
    }
  }
  vehicles(): Promise<{ id: string; plateOrCode: string; vehicleType: 'LIGHT' | 'MEDIUM' | 'HEAVY'; capacityStalls: number; status: 'AVAILABLE' | 'RESERVED' | 'IN_TRANSIT' }[]> {
    return this.db.query(`SELECT CAST(id AS CHAR) AS id, license_plate AS plateOrCode, vehicle_type AS vehicleType,
      capacity_stalls AS capacityStalls, status FROM vehicles ORDER BY license_plate ASC, id ASC`);
  }
  async tripVehicleIds(id: string): Promise<Set<string>> {
    const rows: { id: string }[] = await this.db.query('SELECT CAST(vehicle_id AS CHAR) AS id FROM trip_vehicles WHERE trip_id=?', [id]);
    return new Set(rows.map(row => row.id));
  }
}
