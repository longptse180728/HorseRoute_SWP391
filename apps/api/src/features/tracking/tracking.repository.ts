import { syncTripResources, resourceOwners, lockResources } from '../trips/trip-resources';
import { DataSource, EntityManager } from 'typeorm';
import { LegStatus, MilestoneType, CrewRole, OrderStatus, PlanStatus } from '@my-project/shared';
import { checkCrewReadiness } from '../trips/trips.crew';
import { DEFAULT_MAX_RETROACTIVE_MINUTES } from './tracking.validation';
import { DriverTripRow, LegDetailRow, MilestoneRow, WaypointCheckinRow, HorseInTrip, TripCrewRow, TripContactsRow, TripVehicleRow, TripMapLegRow, PositionRow } from './tracking.dto';
import type { RouteMode } from '@my-project/shared';
import type { CachedRoute } from './trackmap.routes-provider';
import type { LngLat } from './trackmap.geo';
import { routePlanSchema, type RoutePlan } from '../trips/trip-route-plan';

const coordinate = (value: unknown) => value === null || value === undefined ? null : Number(value);
const decodeRoutePlan = (value: unknown): RoutePlan | null => {
  if (value == null) return null;
  let decoded = value;
  if (typeof value === 'string') { try { decoded = JSON.parse(value); } catch { return null; } }
  const result = routePlanSchema.safeParse(decoded);
  return result.success ? result.data : null;
};
const routeFallback = <T extends Record<string, any>>(row: T): T => {
  const plan = decodeRoutePlan(row.routePlan);
  const from = plan?.waypoints[0], to = plan?.waypoints.at(-1);
  const normalized = {
    ...row,
    fromLocationId: row.fromLocationId ?? from?.id ?? '',
    fromLocationName: row.fromLocationName ?? from?.label ?? 'Điểm gửi',
    toLocationId: row.toLocationId ?? to?.id ?? '',
    toLocationName: row.toLocationName ?? to?.label ?? 'Điểm nhận',
    toLocationType: row.toLocationType ?? (to ? 'DESTINATION' : ''),
  };
  delete normalized.routePlan;
  return normalized;
};

/** Cột báo cáo sức khỏe khi tạo mới. */
export interface HorseReportColumns {
  reportStatus: import('@my-project/shared').HorseReportStatus;
  bodyTempC: number | null;
  heartRateBpm: number | null;
  appetite: import('@my-project/shared').HorseAppetite | null;
  customerNote: string | null;
  sendToCustomer: boolean;
}

/** Nội dung chỉnh được của nháp. */
export interface HorseReportEditable extends Omit<HorseReportColumns, 'reportStatus'> {
  conditionStatus: import('@my-project/shared').HorseConditionStatus;
  note: string | null;
  loggedAt: string;
}

export class TrackingRepository {
  constructor(private readonly db: DataSource | EntityManager) {}

  transaction<T>(work: (repo: TrackingRepository) => Promise<T>): Promise<T> {
    return this.db.transaction('READ COMMITTED', manager => work(new TrackingRepository(manager)));
  }

  async getDriverTrips(driverId: string): Promise<DriverTripRow[]> {
    return this.db.query(
      `SELECT CAST(t.id AS CHAR) AS id, CAST(t.order_id AS CHAR) AS orderId,
        o.order_code AS orderCode, o.status AS orderStatus, t.plan_status AS planStatus,
        t.planned_departure_at AS plannedDepartureAt, t.planned_arrival_at AS plannedArrivalAt,
        a.role AS crewRole
      FROM trips t
      JOIN trip_assignments a ON a.trip_id = t.id
      JOIN orders o ON o.id = t.order_id
      WHERE a.user_id = ? AND t.plan_status = 'APPROVED' AND o.status IN ('READY', 'IN_TRANSIT', 'DELIVERED')
      ORDER BY t.id DESC`,
      [driverId]
    );
  }

  async getDriverAssignment(tripId: string, userId: string): Promise<{ role: CrewRole } | undefined> {
    const [row] = await this.db.query(
      `SELECT role FROM trip_assignments WHERE trip_id = ? AND user_id = ?`,
      [tripId, userId]
    );
    return row;
  }

  async findTrip(tripId: string): Promise<{
    id: string;
    orderId: string;
    orderCode: string;
    orderStatus: OrderStatus;
    planStatus: PlanStatus;
    plannedDepartureAt: Date | null;
    plannedArrivalAt: Date | null;
    plannedBy: string;
    customerId: string;
  } | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(t.id AS CHAR) AS id, CAST(t.order_id AS CHAR) AS orderId,
        o.order_code AS orderCode, o.status AS orderStatus, t.plan_status AS planStatus,
        t.planned_departure_at AS plannedDepartureAt, t.planned_arrival_at AS plannedArrivalAt,
        CAST(t.planned_by AS CHAR) AS plannedBy, CAST(o.customer_id AS CHAR) AS customerId
      FROM trips t
      JOIN orders o ON o.id = t.order_id
      WHERE t.id = ?`,
      [tripId]
    );
    return row;
  }

  async getTripLegs(tripId: string): Promise<LegDetailRow[]> {
    const rows = await this.db.query(
      `SELECT CAST(l.id AS CHAR) AS id, l.seq_no AS seqNo,
        CAST(l.from_location_id AS CHAR) AS fromLocationId, f.name AS fromLocationName,
        CAST(l.to_location_id AS CHAR) AS toLocationId, dest.name AS toLocationName, dest.location_type AS toLocationType,
        CAST(l.vehicle_id AS CHAR) AS vehicleId, v.license_plate AS vehicleCode,
        l.planned_departure_at AS plannedDepartureAt, l.planned_arrival_at AS plannedArrivalAt,
        l.status, l.actual_departure_at AS actualDepartureAt, l.actual_arrival_at AS actualArrivalAt,
        l.updated_at AS updatedAt, u.full_name AS updatedByName,t.route_plan AS routePlan
      FROM legs l
      JOIN trips t ON t.id=l.trip_id
      LEFT JOIN locations f ON f.id = l.from_location_id
      LEFT JOIN locations dest ON dest.id = l.to_location_id
      LEFT JOIN vehicles v ON v.id = l.vehicle_id
      LEFT JOIN users u ON u.id = l.updated_by
      WHERE l.trip_id = ?
      ORDER BY l.seq_no ASC, l.id ASC`,
      [tripId]
    );
    return rows.map(routeFallback) as LegDetailRow[];
  }

  async getLegsForTrips(tripIds: string[]): Promise<(LegDetailRow & { tripId: string })[]> {
    if (!tripIds.length) return [];
    const rows = await this.db.query(
      `SELECT CAST(l.trip_id AS CHAR) AS tripId, CAST(l.id AS CHAR) AS id, l.seq_no AS seqNo,
        CAST(l.from_location_id AS CHAR) AS fromLocationId, f.name AS fromLocationName,
        CAST(l.to_location_id AS CHAR) AS toLocationId, dest.name AS toLocationName, dest.location_type AS toLocationType,
        CAST(l.vehicle_id AS CHAR) AS vehicleId, v.license_plate AS vehicleCode,
        l.planned_departure_at AS plannedDepartureAt, l.planned_arrival_at AS plannedArrivalAt,
        l.status, l.actual_departure_at AS actualDepartureAt, l.actual_arrival_at AS actualArrivalAt,
        l.updated_at AS updatedAt, u.full_name AS updatedByName,t.route_plan AS routePlan
      FROM legs l
      JOIN trips t ON t.id=l.trip_id
      LEFT JOIN locations f ON f.id = l.from_location_id
      LEFT JOIN locations dest ON dest.id = l.to_location_id
      LEFT JOIN vehicles v ON v.id = l.vehicle_id
      LEFT JOIN users u ON u.id = l.updated_by
      WHERE l.trip_id IN (${tripIds.map(() => '?').join(',')})
      ORDER BY l.trip_id ASC, l.seq_no ASC, l.id ASC`,
      tripIds
    );
    return rows.map(routeFallback) as (LegDetailRow & {tripId:string})[];
  }

  /** Cửa sổ T (phút) nhập bù mốc; đọc từ system_parameters.LEG_BACK, mặc định khi thiếu/không hợp lệ. */
  async getMaxRetroactiveMinutes(): Promise<number> {
    const [row] = await this.db.query(`SELECT param_value AS value FROM system_parameters WHERE param_code = 'LEG_BACK'`);
    const value = Number(row?.value);
    return Number.isInteger(value) && value > 0 && value <= 10080 ? value : DEFAULT_MAX_RETROACTIVE_MINUTES;
  }

  async getLegMilestones(legIds: string[]): Promise<MilestoneRow[]> {
    if (!legIds.length) return [];
    return this.db.query(
      `SELECT CAST(m.id AS CHAR) AS id, CAST(m.leg_id AS CHAR) AS legId,
        m.milestone_type AS milestoneType, m.occurred_at AS occurredAt,
        CAST(m.recorded_by AS CHAR) AS recordedBy, u.full_name AS recordedByName,
        m.actual_recipient_name AS actualRecipientName, m.actual_recipient_phone AS actualRecipientPhone
      FROM leg_milestones m
      JOIN users u ON u.id = m.recorded_by
      WHERE m.leg_id IN (${legIds.map(() => '?').join(',')})
      ORDER BY m.occurred_at ASC, m.id ASC`,
      legIds
    );
  }

  async getWaypointCheckins(legIds: string[]): Promise<WaypointCheckinRow[]> {
    if (!legIds.length) return [];
    return this.db.query(
      `SELECT CAST(w.id AS CHAR) AS id, CAST(w.leg_id AS CHAR) AS legId, w.waypoint_id AS waypointId, w.waypoint_label AS label,
        w.occurred_at AS occurredAt, u.full_name AS recordedByName, tr.route_plan AS routePlan
      FROM leg_waypoint_checkins w JOIN users u ON u.id = w.recorded_by
      JOIN legs l ON l.id = w.leg_id JOIN trips tr ON tr.id = l.trip_id
      WHERE w.leg_id IN (${legIds.map(() => '?').join(',')})
      ORDER BY w.occurred_at ASC, w.id ASC`,
      legIds
    ).then((rows: (WaypointCheckinRow & { routePlan?: unknown })[]) => rows.map(({ routePlan, ...row }) => {
      // Loại điểm lấy từ route_plan để khách thấy "đang ở cửa khẩu" / "đã qua cửa khẩu".
      const point = decodeRoutePlan(routePlan)?.waypoints.find(p => p.id === row.waypointId);
      return { ...row, kind: point?.kind ?? 'REST_STOP', borderStage: point?.borderStage ?? null };
    }));
  }

  async insertWaypointCheckin(legId: string, waypointId: string, label: string, occurredAt: string, recordedBy: string): Promise<string> {
    const result = await this.db.query(
      `INSERT INTO leg_waypoint_checkins (leg_id, waypoint_id, waypoint_label, occurred_at, recorded_by) VALUES (?, ?, ?, ?, ?)`,
      [legId, waypointId, label, new Date(occurredAt), recordedBy]
    );
    return String(result.insertId);
  }

  /** Điểm dừng giữa đường (điểm nghỉ, hai phía cửa khẩu) theo thứ tự của route_plan; rỗng với chuyến cũ không có route_plan. */
  async getRestStops(tripId: string): Promise<{ id: string; label: string; kind: string; borderStage: 'ARRIVED' | 'CLEARED' | null }[]> {
    const [row] = await this.db.query(`SELECT route_plan AS routePlan FROM trips WHERE id = ?`, [tripId]);
    const plan = decodeRoutePlan(row?.routePlan);
    return plan ? plan.waypoints.filter(point => point.kind === 'REST_STOP' || point.kind === 'BORDER').map(point => ({ id: point.id, label: point.label, kind: point.kind, borderStage: point.borderStage ?? null })) : [];
  }

  async getTripHorses(orderId: string): Promise<HorseInTrip[]> {
    return this.db.query(
      `SELECT CAST(id AS CHAR) AS id, name, passport_no AS passportNo, order_status AS orderStatus,
        breed, DATE_FORMAT(birth_date, '%Y-%m-%d') AS birthDate
      FROM horses WHERE order_id = ? AND order_status = 'NORMAL' ORDER BY id ASC`,
      [orderId]
    );
  }

  /** Driver/Escort được phân công; DRIVER trước ESCORT. */
  async getTripCrew(tripId: string): Promise<TripCrewRow[]> {
    return this.db.query(
      `SELECT CAST(a.user_id AS CHAR) AS userId, u.full_name AS name, u.phone, a.role
      FROM trip_assignments a
      JOIN users u ON u.id = a.user_id
      WHERE a.trip_id = ?
      ORDER BY FIELD(a.role, 'DRIVER', 'ESCORT'), a.user_id ASC`,
      [tripId]
    );
  }

  /** Khách hàng, người nhận (orders, đơn mới lưu ở booking_details.recipient) và điều phối viên lập kế hoạch (trips.planned_by). */
  async getTripContacts(tripId: string): Promise<TripContactsRow | undefined> {
    const [row] = await this.db.query(
      `SELECT c.full_name AS customerName,
        COALESCE(NULLIF(o.recipient_name, ''), NULLIF(JSON_UNQUOTE(JSON_EXTRACT(o.booking_details, '$.recipient.name')), '')) AS recipientName,
        COALESCE(NULLIF(o.recipient_phone, ''), NULLIF(JSON_UNQUOTE(JSON_EXTRACT(o.booking_details, '$.recipient.phone')), '')) AS recipientPhone,
        p.full_name AS coordinatorName, p.phone AS coordinatorPhone,
        o.origin_country AS originCountry, o.destination_country AS destinationCountry, o.booking_details AS bookingDetails
      FROM trips t
      JOIN orders o ON o.id = t.order_id
      JOIN users c ON c.id = o.customer_id
      LEFT JOIN users p ON p.id = t.planned_by
      WHERE t.id = ?`,
      [tripId]
    );
    return row;
  }

  /** Các xe khác nhau dùng trong chặng, theo chặng đầu tiên dùng xe. */
  async getTripVehicles(tripId: string): Promise<TripVehicleRow[]> {
    return this.db.query(
      `SELECT CAST(v.id AS CHAR) AS id, v.license_plate AS code, v.vehicle_type AS type, v.capacity_stalls AS capacityStalls
      FROM trip_vehicles tv
      JOIN vehicles v ON v.id = tv.vehicle_id
      WHERE tv.trip_id = ? ORDER BY tv.id`,
      [tripId]
    );
  }

  async lockLegForUpdate(legId: string): Promise<{
    id: string;
    tripId: string;
    seqNo: number;
    status: LegStatus;
    fromLocationId: string;
    toLocationId: string;
    toLocationType: string;
    vehicleId: string | null;
    actualDepartureAt: Date | null;
    actualArrivalAt: Date | null;
    orderId: string;
    orderCode: string;
    orderStatus: OrderStatus;
    planStatus: PlanStatus;
    plannedBy: string;
    customerId: string;
    desiredDepartureDate?: string | null;
    bookingDetails?: unknown;
  } | undefined> {
    const [scope] = await this.db.query('SELECT CAST(t.order_id AS CHAR) orderId,CAST(t.id AS CHAR) tripId FROM legs l JOIN trips t ON t.id=l.trip_id WHERE l.id=?',[legId]);
    if (!scope) return undefined;
    await this.db.query('SELECT id FROM orders WHERE id=? FOR UPDATE',[scope.orderId]);
    await this.db.query('SELECT id FROM trips WHERE id=? FOR UPDATE',[scope.tripId]);
    const [row] = await this.db.query(
      `SELECT CAST(l.id AS CHAR) AS id, CAST(l.trip_id AS CHAR) AS tripId, l.seq_no AS seqNo, l.status,
        CAST(l.from_location_id AS CHAR) AS fromLocationId, CAST(l.to_location_id AS CHAR) AS toLocationId,
        f.name AS fromLocationName,dest.name AS toLocationName,dest.location_type AS toLocationType, CAST(l.vehicle_id AS CHAR) AS vehicleId,
        l.actual_departure_at AS actualDepartureAt, l.actual_arrival_at AS actualArrivalAt,
        CAST(t.order_id AS CHAR) AS orderId, o.order_code AS orderCode, o.status AS orderStatus,
        t.plan_status AS planStatus, CAST(t.planned_by AS CHAR) AS plannedBy, CAST(o.customer_id AS CHAR) AS customerId,
        DATE_FORMAT(o.desired_departure_date, '%Y-%m-%d') AS desiredDepartureDate, o.booking_details AS bookingDetails,
        t.route_plan AS routePlan
      FROM legs l
      JOIN trips t ON t.id = l.trip_id
      JOIN orders o ON o.id = t.order_id
      LEFT JOIN locations f ON f.id = l.from_location_id
      LEFT JOIN locations dest ON dest.id = l.to_location_id
      WHERE l.id = ? FOR UPDATE`,
      [legId]
    );
    return row ? routeFallback(row) : undefined;
  }

  async lockAllTripLegs(tripId: string): Promise<{
    id: string;
    seqNo: number;
    status: LegStatus;
    toLocationType: string;
    actualDepartureAt: Date | null;
    actualArrivalAt: Date | null;
  }[]> {
    const rows = await this.db.query(
      `SELECT CAST(l.id AS CHAR) AS id, l.seq_no AS seqNo, l.status, dest.location_type AS toLocationType,t.route_plan AS routePlan,
        l.actual_departure_at AS actualDepartureAt, l.actual_arrival_at AS actualArrivalAt
      FROM legs l JOIN trips t ON t.id=l.trip_id
      LEFT JOIN locations dest ON dest.id = l.to_location_id
      WHERE l.trip_id = ?
      ORDER BY l.seq_no ASC FOR UPDATE`,
      [tripId]
    );
    return rows.map(routeFallback);
  }

  /** Đơn kèm chuyến duy nhất của đơn (nếu có) để dựng timeline cho Customer. */
  async findOrderForTimeline(orderId: string): Promise<{
    orderId: string;
    orderCode: string;
    orderStatus: OrderStatus;
    customerId: string;
    tripId: string | null;
    planStatus: PlanStatus | null;
    plannedDepartureAt: Date | null;
    plannedArrivalAt: Date | null;
  } | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(o.id AS CHAR) AS orderId, o.order_code AS orderCode, o.status AS orderStatus,
        CAST(o.customer_id AS CHAR) AS customerId, CAST(t.id AS CHAR) AS tripId, t.plan_status AS planStatus,
        t.planned_departure_at AS plannedDepartureAt, t.planned_arrival_at AS plannedArrivalAt
      FROM orders o LEFT JOIN trips t ON t.order_id = o.id
      WHERE o.id = ? ORDER BY t.id ASC LIMIT 1`,
      [orderId]
    );
    return row;
  }

  /** Chuyến đã duyệt đang chạy hoặc còn sự cố chưa đóng; plannerId để giới hạn theo Coordinator. */
  async getActiveTrips(plannerId: string | null, limit: number): Promise<{
    tripId: string;
    orderId: string;
    orderCode: string;
    orderStatus: OrderStatus;
    customerName: string;
    plannedDepartureAt: Date | null;
    plannedArrivalAt: Date | null;
  }[]> {
    return this.db.query(
      `SELECT CAST(t.id AS CHAR) AS tripId, CAST(o.id AS CHAR) AS orderId, o.order_code AS orderCode,
        o.status AS orderStatus, cu.full_name AS customerName,
        t.planned_departure_at AS plannedDepartureAt, t.planned_arrival_at AS plannedArrivalAt
      FROM trips t
      JOIN orders o ON o.id = t.order_id
      JOIN users cu ON cu.id = o.customer_id
      WHERE t.plan_status = 'APPROVED'
        AND (o.status = 'IN_TRANSIT' OR EXISTS (SELECT 1 FROM incidents i WHERE i.trip_id = t.id AND i.status <> 'CLOSED'))
        ${plannerId ? 'AND t.planned_by = ?' : ''}
      ORDER BY t.id DESC LIMIT ${Math.trunc(limit)}`,
      plannerId ? [plannerId] : []
    );
  }

  async getOpenIncidentCounts(tripIds: string[]): Promise<{ tripId: string; open: number; high: number }[]> {
    if (!tripIds.length) return [];
    const rows = await this.db.query(
      `SELECT CAST(trip_id AS CHAR) AS tripId, COUNT(*) AS open, SUM(urgency = 'HIGH') AS high
      FROM incidents WHERE status <> 'CLOSED' AND trip_id IN (${tripIds.map(() => '?').join(',')})
      GROUP BY trip_id`,
      tripIds
    );
    // BIGINT/DECIMAL aggregates come back as strings with bigNumberStrings enabled.
    return rows.map((row: { tripId: string; open: unknown; high: unknown }) => ({ tripId: row.tripId, open: Number(row.open), high: Number(row.high) }));
  }

  /** Ghi nhận cập nhật chặng (người/giờ) cho mốc không đổi trạng thái, ví dụ CUSTOMS_CLEARED. */
  async touchLeg(legId: string, actorId: string): Promise<void> {
    await this.db.query(`UPDATE legs SET updated_by = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [actorId, legId]);
  }

  async hasMilestone(legId: string, milestoneType: MilestoneType): Promise<boolean> {
    const rows = await this.db.query(
      `SELECT id FROM leg_milestones WHERE leg_id = ? AND milestone_type = ? LIMIT 1`,
      [legId, milestoneType]
    );
    return rows.length > 0;
  }

  async getLegMilestoneRecords(legId: string): Promise<{ id: string; milestoneType: MilestoneType; occurredAt: Date }[]> {
    return this.db.query(
      `SELECT CAST(id AS CHAR) AS id, milestone_type AS milestoneType, occurred_at AS occurredAt
      FROM leg_milestones WHERE leg_id = ? ORDER BY id ASC`,
      [legId]
    );
  }

  async deleteMilestones(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.db.query(`DELETE FROM leg_milestones WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  }

  /** Kiểm tra danh sách mốc sắp bị xóa có ảnh check-in làm bằng chứng hay không (bảo vệ trước FK ON DELETE RESTRICT). */
  async hasMilestoneAttachments(milestoneIds: string[]): Promise<boolean> {
    if (!milestoneIds.length) return false;
    const rows = await this.db.query(
      `SELECT 1 FROM attachments WHERE leg_milestone_id IN (${milestoneIds.map(() => '?').join(',')}) LIMIT 1`,
      milestoneIds
    );
    return rows.length > 0;
  }

  /** Xác minh xem các storage_path của request đã được ghi nhận vào DB hay chưa (dùng khi kết quả commit không xác định). */
  async hasStoredAttachmentKeys(storagePaths: string[]): Promise<boolean> {
    if (!storagePaths.length) return false;
    const rows = await this.db.query(
      `SELECT 1 FROM attachments WHERE storage_path IN (${storagePaths.map(() => '?').join(',')}) LIMIT 1`,
      storagePaths
    );
    return rows.length > 0;
  }

  async insertMilestone(
    legId: string,
    milestoneType: MilestoneType,
    occurredAt: string,
    recordedBy: string,
    actualRecipient?: { name: string; phone: string | null } | null,
  ): Promise<string> {
    const result = await this.db.query(
      `INSERT INTO leg_milestones (leg_id, milestone_type, occurred_at, recorded_by, actual_recipient_name, actual_recipient_phone)
      VALUES (?, ?, ?, ?, ?, ?)`,
      [legId, milestoneType, new Date(occurredAt), recordedBy, actualRecipient?.name ?? null, actualRecipient?.phone ?? null]
    );
    return String(result.insertId);
  }

  /**
   * Quy tắc giao ngựa dùng chung cho mốc DELIVERED, hiệu chỉnh chặng và màn tài xế.
   * Đơn cũ không có báo giá đã duyệt thì không chặn.
   */
  async getDeliveryClearance(orderId: string): Promise<import('@my-project/shared').IDeliveryClearance> {
    const [money] = await this.db.query(
      `SELECT (SELECT q.total FROM order_quotes q WHERE q.order_id = ? AND q.status = 'APPROVED' ORDER BY q.id DESC LIMIT 1) AS total,
        (SELECT COALESCE(SUM(r.amount), 0) FROM order_receipts r WHERE r.order_id = ?) AS paid`,
      [orderId, orderId]
    );
    const [row] = await this.db.query(
      `SELECT e.reason, e.due_at AS dueAt, e.status, a.full_name AS approvedByName, e.approved_at AS approvedAt,
        o.full_name AS openedByName, e.opened_at AS openedAt
      FROM delivery_exceptions e
      JOIN users a ON a.id = e.approved_by
      LEFT JOIN users o ON o.id = e.opened_by
      WHERE e.order_id = ?`,
      [orderId]
    );
    const fullyPaid = money.total === null || Number(money.paid) >= Number(money.total);
    const exception = row
      ? {
          reason: row.reason,
          dueAt: row.dueAt ? new Date(row.dueAt).toISOString() : null,
          status: row.status,
          approvedByName: row.approvedByName,
          approvedAt: new Date(row.approvedAt).toISOString(),
          openedByName: row.openedByName ?? null,
          openedAt: row.openedAt ? new Date(row.openedAt).toISOString() : null,
        }
      : null;
    return { orderId, fullyPaid, cleared: fullyPaid || exception?.status === 'OPENED', exception };
  }

  async insertDeliveryException(orderId: string, reason: string, dueAt: Date | null, approvedBy: string): Promise<void> {
    await this.db.query(
      `INSERT INTO delivery_exceptions (order_id, reason, due_at, status, approved_by, approved_at)
      VALUES (?, ?, ?, 'APPROVED', ?, UTC_TIMESTAMP())`,
      [orderId, reason, dueAt, approvedBy]
    );
  }

  async openDeliveryException(orderId: string, openedBy: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE delivery_exceptions SET status = 'OPENED', opened_by = ?, opened_at = UTC_TIMESTAMP()
      WHERE order_id = ? AND status = 'APPROVED'`,
      [openedBy, orderId]
    );
    return result.affectedRows > 0;
  }

  /** Chuyến đã duyệt của đơn. Đơn chưa lập chuyến thì không có. */
  async findApprovedTripOfOrder(orderId: string): Promise<{ id: string; plannedBy: string; orderCode: string; orderStatus: OrderStatus } | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(t.id AS CHAR) AS id, CAST(t.planned_by AS CHAR) AS plannedBy, o.order_code AS orderCode, o.status AS orderStatus
      FROM trips t JOIN orders o ON o.id = t.order_id
      WHERE t.order_id = ? AND t.plan_status = 'APPROVED' ORDER BY t.id DESC LIMIT 1`,
      [orderId]
    );
    return row;
  }


  async updateLegDeparture(legId: string, actualDepartureAt: string, actorId: string): Promise<void> {
    await this.db.query(
      `UPDATE legs SET status = 'MOVING', actual_departure_at = ?, updated_by = ?, updated_at = UTC_TIMESTAMP()
      WHERE id = ?`,
      [new Date(actualDepartureAt), actorId, legId]
    );
  }

  async updateLegArrival(legId: string, actualArrivalAt: string, actorId: string): Promise<void> {
    await this.db.query(
      `UPDATE legs SET status = 'AT_STOP', actual_arrival_at = ?, updated_by = ?, updated_at = UTC_TIMESTAMP()
      WHERE id = ?`,
      [new Date(actualArrivalAt), actorId, legId]
    );
  }

  async updateLegStatus(legId: string, status: LegStatus, actorId: string): Promise<void> {
    await this.db.query(
      `UPDATE legs SET status = ?, updated_by = ?, updated_at = UTC_TIMESTAMP()
      WHERE id = ?`,
      [status, actorId, legId]
    );
  }

  async updateLegCorrection(
    legId: string,
    status: LegStatus,
    actualDepartureAt: Date | null,
    actualArrivalAt: Date | null,
    actorId: string
  ): Promise<void> {
    await this.db.query(
      `UPDATE legs SET status = ?, actual_departure_at = ?, actual_arrival_at = ?, updated_by = ?, updated_at = UTC_TIMESTAMP()
      WHERE id = ?`,
      [status, actualDepartureAt, actualArrivalAt, actorId, legId]
    );
  }

  async updateOrderStatus(orderId: string, status: OrderStatus, actor?:string): Promise<void> {
    const trips: {id:string}[] = await this.db.query('SELECT CAST(id AS CHAR) id FROM trips WHERE order_id=? ORDER BY id',[orderId]);
    for (const trip of trips) await syncTripResources(this.db,trip.id,status,actor);
    await this.db.query(
      `UPDATE orders SET status = ? WHERE id = ?`,
      [status, orderId]
    );
  }

  async audit(actorId: string, entityType: string, entityId: string, action: string, oldValue: string | null, newValue: string, reason: string | null = null): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_logs (actor_id, entity_type, entity_id, action, old_value, new_value, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [actorId, entityType, entityId, action, oldValue, newValue, reason]
    );
  }

  /** Mã người dùng được phân công chuyến (tài xế / hộ tống). */
  async getTripCrewIds(tripId: string): Promise<string[]> {
    const rows = await this.db.query(`SELECT CAST(user_id AS CHAR) AS userId FROM trip_assignments WHERE trip_id = ?`, [tripId]);
    return rows.map((row: { userId: string }) => row.userId);
  }

  /** Thông báo IN_APP mới nhất của từng người nhận cho một sự kiện của chuyến (để đẩy qua socket sau khi commit). */
  async findLatestTripNotifications(recipientIds: string[], eventType: string, tripId: string): Promise<{ recipientId: string; id: string; content: string; createdAt: Date }[]> {
    if (!recipientIds.length) return [];
    const rows = await this.db.query(
      `SELECT CAST(id AS CHAR) AS id, CAST(recipient_id AS CHAR) AS recipientId, content, created_at AS createdAt
      FROM notifications WHERE recipient_id IN (${recipientIds.map(() => '?').join(',')}) AND event_type = ? AND related_type = 'TRIP' AND related_id = ? AND channel = 'IN_APP'
      ORDER BY id DESC LIMIT 50`,
      [...recipientIds, eventType, tripId]
    );
    const seen = new Set<string>();
    return rows.filter((row: { recipientId: string }) => (seen.has(row.recipientId) ? false : (seen.add(row.recipientId), true)));
  }

  /** Tạo thông báo IN_APP; trả mã để đẩy `notification:new` sau khi commit. */
  async notify(recipientId: string, eventType: string, content: string, relatedType: string, relatedId: string): Promise<string> {
    const result = await this.db.query(
      `INSERT INTO notifications (recipient_id, event_type, content, related_type, related_id, channel)
      VALUES (?, ?, ?, ?, ?, 'IN_APP')`,
      [recipientId, eventType, content, relatedType, relatedId]
    );
    return String(result?.insertId ?? '');
  }

  /** Đã có thông báo cùng loại cho đúng người và đối tượng trong `minutes` phút gần đây chưa. */
  async hasRecentNotification(recipientId: string, eventType: string, relatedType: string, relatedId: string, minutes: number): Promise<boolean> {
    const rows = await this.db.query(
      `SELECT 1 FROM notifications WHERE recipient_id = ? AND event_type = ? AND related_type = ? AND related_id = ?
        AND created_at > UTC_TIMESTAMP() - INTERVAL ? MINUTE LIMIT 1`,
      [recipientId, eventType, relatedType, relatedId, minutes]
    );
    return rows.length > 0;
  }

  async notifyStakeholders(tripId: string, orderId: string, eventType: string, content: string): Promise<void> {
    await this.db.query(
      `INSERT INTO notifications (recipient_id, event_type, content, related_type, related_id, channel)
      SELECT DISTINCT id, ?, ?, 'TRIP', ?, 'IN_APP'
      FROM users
      WHERE id IN (
        SELECT customer_id FROM orders WHERE id = ?
        UNION
        SELECT planned_by FROM trips WHERE id = ?
        UNION
        SELECT user_id FROM trip_assignments WHERE trip_id = ?
        UNION
        SELECT id FROM users WHERE role = 'MANAGER' AND account_status = 'ACTIVE'
      )`,
      [eventType, content, tripId, orderId, tripId, tripId]
    );
  }

  // ─── Stage 2: Horse Logs ───────────────────────────────────────────────────

  async checkHorseBelongsToOrder(horseId: string, orderId: string): Promise<boolean> {
    const rows = await this.db.query(
      `SELECT id FROM horses WHERE id = ? AND order_id = ? AND order_status = 'NORMAL' LIMIT 1`,
      [horseId, orderId]
    );
    return rows.length > 0;
  }

  /**
   * Nhật ký / báo cáo kèm ngữ cảnh đơn và chuyến. `lock` khóa dòng báo cáo (sửa / xóa / gửi) để hai request không gửi đôi.
   * `corrected` = đã có bản ĐÃ GỬI (hoặc nhật ký cũ) đính chính nó; nháp đính chính chưa tính (hai nháp cùng sửa một bản được phép tồn tại, bản gửi sau bị chặn).
   */
  async findHorseLog(logId: string, lock = false): Promise<{
    id: string;
    horseId: string;
    horseName: string;
    legId: string;
    tripId: string;
    orderId: string;
    orderCode: string;
    orderStatus: OrderStatus;
    customerId: string;
    plannedBy: string;
    createdBy: string;
    conditionStatus: import('@my-project/shared').HorseConditionStatus;
    customerNote: string | null;
    reportStatus: import('@my-project/shared').HorseReportStatus | null;
    sendToCustomer: boolean;
    correctsLogId: string | null;
    corrected: boolean;
  } | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(hl.id AS CHAR) AS id, CAST(hl.horse_id AS CHAR) AS horseId, h.name AS horseName, CAST(hl.leg_id AS CHAR) AS legId,
        CAST(l.trip_id AS CHAR) AS tripId, CAST(t.order_id AS CHAR) AS orderId, o.order_code AS orderCode, o.status AS orderStatus,
        CAST(o.customer_id AS CHAR) AS customerId, CAST(t.planned_by AS CHAR) AS plannedBy, CAST(hl.created_by AS CHAR) AS createdBy,
        hl.condition_status AS conditionStatus, hl.customer_note AS customerNote, hl.report_status AS reportStatus,
        hl.send_to_customer AS sendToCustomer, CAST(hl.corrects_log_id AS CHAR) AS correctsLogId,
        EXISTS (SELECT 1 FROM horse_logs c WHERE c.corrects_log_id = hl.id AND (c.report_status IS NULL OR c.report_status = 'SENT')) AS corrected
      FROM horse_logs hl
      JOIN legs l ON l.id = hl.leg_id
      JOIN trips t ON t.id = l.trip_id
      JOIN orders o ON o.id = t.order_id
      JOIN horses h ON h.id = hl.horse_id
      WHERE hl.id = ?${lock ? ' FOR UPDATE OF hl' : ''}`,
      [logId]
    );
    return row ? { ...row, sendToCustomer: Boolean(Number(row.sendToCustomer)), corrected: Boolean(Number(row.corrected)) } : undefined;
  }

  async legBelongsToTrip(legId: string, tripId: string): Promise<boolean> {
    const rows = await this.db.query(`SELECT id FROM legs WHERE id = ? AND trip_id = ? LIMIT 1`, [legId, tripId]);
    return rows.length > 0;
  }

  async findAttachment(id: string): Promise<{
    id: string;
    originalName: string;
    fileType: 'PDF' | 'JPG' | 'PNG';
    storagePath: string;
    tripId: string;
    horseLogId: string | null;
    incidentId: string | null;
    careActivityId: string | null;
    legMilestoneId: string | null;
    waypointCheckinId: string | null;
    /** Chỉ có với ảnh của nhật ký ngựa: trạng thái báo cáo và người tạo (ảnh nháp chỉ người tạo xem được). */
    reportStatus?: string | null;
    logCreatedBy?: string | null;
  } | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(a.id AS CHAR) AS id, a.original_name AS originalName, a.file_type AS fileType,
        a.storage_path AS storagePath, CAST(COALESCE(l.trip_id, i.trip_id, c.trip_id, l_lm.trip_id, l_wc.trip_id) AS CHAR) AS tripId,
        CAST(a.horse_log_id AS CHAR) AS horseLogId, CAST(a.incident_id AS CHAR) AS incidentId, CAST(a.care_activity_id AS CHAR) AS careActivityId,
        CAST(a.leg_milestone_id AS CHAR) AS legMilestoneId, CAST(a.waypoint_checkin_id AS CHAR) AS waypointCheckinId,
        h.report_status AS reportStatus, CAST(h.created_by AS CHAR) AS logCreatedBy
      FROM attachments a
      LEFT JOIN horse_logs h ON h.id = a.horse_log_id
      LEFT JOIN legs l ON l.id = h.leg_id
      LEFT JOIN incidents i ON i.id = a.incident_id
      LEFT JOIN horse_care_activities c ON c.id = a.care_activity_id
      LEFT JOIN leg_milestones lm ON lm.id = a.leg_milestone_id
      LEFT JOIN legs l_lm ON l_lm.id = lm.leg_id
      LEFT JOIN leg_waypoint_checkins wc ON wc.id = a.waypoint_checkin_id
      LEFT JOIN legs l_wc ON l_wc.id = wc.leg_id
      WHERE a.id = ?`,
      [id]
    );
    return row;
  }

  async notifyCrewAndManagers(tripId: string, eventType: string, content: string, includeCustomer = false): Promise<void> {
    await this.db.query(
      `INSERT INTO notifications (recipient_id, event_type, content, related_type, related_id, channel)
      SELECT DISTINCT id, ?, ?, 'TRIP', ?, 'IN_APP'
      FROM users
      WHERE account_status = 'ACTIVE' AND (
        role = 'MANAGER'
        OR id IN (SELECT user_id FROM trip_assignments WHERE trip_id = ?)
        ${includeCustomer ? 'OR id IN (SELECT o.customer_id FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.id = ?)' : ''}
      )`,
      includeCustomer ? [eventType, content, tripId, tripId, tripId] : [eventType, content, tripId, tripId]
    );
  }

  /**
   * Kiểm tra lại điều kiện vận hành do Flow 3 lập (nhân sự, xe, ngựa) ngay trước khi chặng đầu xuất phát.
   * Dữ liệu có thể đã đổi từ lúc đơn được chuyển READY (tài khoản bị khóa, xe ngừng hoạt động, ngựa bị đánh dấu...).
   */
  async getDepartureBlockers(tripId: string, orderId: string): Promise<{ code: string; message: string; legId?: string; userId?: string; horseId?: string }[]> {
    const blockers: { code: string; message: string; legId?: string; userId?: string; horseId?: string }[] = [];
    const crew = await this.db.query(
      `SELECT CAST(a.trip_vehicle_id AS CHAR) AS tripVehicleId, CAST(a.user_id AS CHAR) AS userId, a.role, u.role AS accountRole, u.account_status AS accountStatus,
        cp.crew_type AS crewType,
        CASE
          WHEN EXISTS (
            SELECT 1 FROM trip_assignments other
            JOIN trips t ON t.id = other.trip_id JOIN orders o ON o.id = t.order_id
            WHERE other.user_id = a.user_id AND other.trip_id <> a.trip_id AND o.status = 'IN_TRANSIT'
          ) THEN 'IN_TRIP'
          WHEN cp.work_status = 'RESERVED' THEN 'AVAILABLE'
          ELSE cp.work_status
        END AS workStatus
      FROM trip_assignments a JOIN users u ON u.id = a.user_id
      LEFT JOIN crew_profiles cp ON cp.user_id = a.user_id WHERE a.trip_id = ?`,
      [tripId]
    );
    const vehicleIds: {id:string}[] = await this.db.query('SELECT CAST(vehicle_id AS CHAR) id FROM trip_vehicles WHERE trip_id=?',[tripId]);
    await lockResources(this.db,vehicleIds.map(v=>v.id),crew.map((p:{userId:string})=>p.userId));
    for(const person of crew) {
      const [profile] = await this.db.query('SELECT cp.work_status workStatus,cp.crew_type crewType,u.account_status accountStatus,u.role accountRole FROM users u LEFT JOIN crew_profiles cp ON cp.user_id=u.id WHERE u.id=?',[person.userId]);
      Object.assign(person,profile);
      const owners = await resourceOwners(this.db,'crew',person.userId);
      person.reservedHere = owners.some(o=>o.tripId===tripId) && !owners.some(o=>o.tripId!==tripId);
      if(owners.some(o=>o.tripId!==tripId)) person.workStatus='IN_TRIP';
    }
    blockers.push(...checkCrewReadiness(crew).blockers);

    const horses: { id: string; status: string }[] = await this.db.query(
      `SELECT CAST(id AS CHAR) AS id, order_status AS status FROM horses WHERE order_id = ?`,
      [orderId]
    );
    const normal = horses.filter(h => h.status === 'NORMAL').length;
    if (!normal) blockers.push({ code: 'NO_TRANSPORT_HORSES', message: 'Đơn không còn ngựa NORMAL để vận chuyển.' });
    for (const horse of horses.filter(h => h.status === 'FLAGGED')) {
      blockers.push({ code: 'HORSE_FLAGGED', message: 'Có ngựa đang bị đánh dấu, cần xử lý trước khi xuất phát.', horseId: horse.id });
    }

    const fleet: {id:string;vehicleStatus:string;capacity:number;horseCount:number|null;busy:number}[] = await this.db.query(
      `SELECT CAST(tv.id AS CHAR) id,v.status vehicleStatus,v.capacity_stalls capacity,tv.horse_count horseCount,
        EXISTS(SELECT 1 FROM trip_vehicles other JOIN trips t ON t.id=other.trip_id JOIN orders o ON o.id=t.order_id
          WHERE other.vehicle_id=tv.vehicle_id AND other.trip_id<>tv.trip_id AND o.status NOT IN ('DELIVERED','CANCELLED')) busy
        FROM trip_vehicles tv JOIN vehicles v ON v.id=tv.vehicle_id WHERE tv.trip_id=?`, [tripId]);
    if (!fleet.length) blockers.push({code:'VEHICLE_MISSING',message:'Chưa phân công xe.'});
    if (fleet.reduce((n,v)=>n+Number(v.horseCount || 0),0)!==normal) blockers.push({code:'VEHICLE_CAPACITY',message:'Số ngựa bố trí không khớp số ngựa NORMAL.'});
    for (const vehicle of fleet) {
      if (!vehicle.horseCount || vehicle.horseCount>vehicle.capacity) blockers.push({code:'VEHICLE_CAPACITY',message:'Số ngựa của xe vượt sức chứa hoặc chưa được phân bổ.'});
      if (!['AVAILABLE','RESERVED'].includes(vehicle.vehicleStatus)) blockers.push({code:'VEHICLE_BUSY',message:'Xe không sẵn sàng xuất phát.'});
      if (Number(vehicle.busy)) blockers.push({code:'VEHICLE_BUSY',message:'Xe đang vận hành chuyến khác.'});
      for (const role of ['DRIVER','ESCORT']) {
        const count=crew.filter((p: {tripVehicleId:string;role:string})=>p.tripVehicleId===vehicle.id && p.role===role).length;
        if(count<1 || count>2) blockers.push({code:'INELIGIBLE_CREW',message:`Mỗi xe cần 1–2 ${role==='DRIVER'?'tài xế':'hộ tống'}.`});
      }
    }
    if(crew.some((p:{tripVehicleId:string|null})=>!p.tripVehicleId)) blockers.push({code:'INELIGIBLE_CREW',message:'Nhân sự chưa được gắn xe.'});
    return blockers;
  }

  async insertHorseLog(
    horseId: string,
    legId: string,
    conditionStatus: import('@my-project/shared').HorseConditionStatus,
    note: string | null,
    loggedAt: string,
    createdBy: string,
    correctsLogId: string | null,
    report?: HorseReportColumns,
    clientRequestId: string | null = null
  ): Promise<string> {
    // Nhật ký cũ không truyền `report`: các cột báo cáo giữ giá trị mặc định (NULL / 0).
    const result = await this.db.query(
      `INSERT INTO horse_logs (horse_id, leg_id, condition_status, note, logged_at, created_by, corrects_log_id,
        body_temp_c, heart_rate_bpm, appetite, customer_note, report_status, send_to_customer, client_request_id, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${report?.reportStatus === 'SENT' ? 'UTC_TIMESTAMP()' : 'NULL'})`,
      [horseId, legId, conditionStatus, note, new Date(loggedAt), createdBy, correctsLogId,
        report?.bodyTempC ?? null, report?.heartRateBpm ?? null, report?.appetite ?? null, report?.customerNote ?? null,
        report?.reportStatus ?? null, report?.sendToCustomer ? 1 : 0, clientRequestId]
    );
    return String(result.insertId);
  }

  /** G2: bản ghi đã tạo từ cùng một mục hàng chờ của người này, trong đúng chặng / chuyến đang gửi. */
  async findHorseLogByClientRequest(userId: string, clientRequestId: string, legId: string): Promise<{ id: string; tripId: string } | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(h.id AS CHAR) AS id, CAST(l.trip_id AS CHAR) AS tripId
      FROM horse_logs h JOIN legs l ON l.id = h.leg_id
      WHERE h.created_by = ? AND h.client_request_id = ? AND h.leg_id = ?`,
      [userId, clientRequestId, legId]
    );
    return row;
  }

  async findCareActivityByClientRequest(userId: string, clientRequestId: string, tripId: string): Promise<string | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(id AS CHAR) AS id FROM horse_care_activities WHERE created_by = ? AND client_request_id = ? AND trip_id = ?`,
      [userId, clientRequestId, tripId]
    );
    return row?.id;
  }

  async findIncidentByClientRequest(userId: string, clientRequestId: string, tripId: string): Promise<string | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(id AS CHAR) AS id FROM incidents WHERE reported_by = ? AND client_request_id = ? AND trip_id = ?`,
      [userId, clientRequestId, tripId]
    );
    return row?.id;
  }

  /** Sửa nháp: thay toàn bộ nội dung chỉnh được. Chỉ chạy trên dòng còn DRAFT. */
  async updateHorseReport(logId: string, fields: HorseReportEditable): Promise<number> {
    const result = await this.db.query(
      `UPDATE horse_logs SET condition_status = ?, note = ?, logged_at = ?, customer_note = ?, body_temp_c = ?, heart_rate_bpm = ?,
        appetite = ?, send_to_customer = ?
      WHERE id = ? AND report_status = 'DRAFT'`,
      [fields.conditionStatus, fields.note, new Date(fields.loggedAt), fields.customerNote, fields.bodyTempC, fields.heartRateBpm,
        fields.appetite, fields.sendToCustomer ? 1 : 0, logId]
    );
    return Number(result?.affectedRows ?? 0);
  }

  /** DRAFT → SENT (giờ UTC của DB). Trả số dòng đổi: 0 nghĩa là không còn là nháp. */
  async markHorseReportSent(logId: string, sendToCustomer: boolean): Promise<number> {
    const result = await this.db.query(
      `UPDATE horse_logs SET report_status = 'SENT', send_to_customer = ?, sent_at = UTC_TIMESTAMP()
      WHERE id = ? AND report_status = 'DRAFT'`,
      [sendToCustomer ? 1 : 0, logId]
    );
    return Number(result?.affectedRows ?? 0);
  }

  async deleteHorseReport(logId: string): Promise<number> {
    const result = await this.db.query(`DELETE FROM horse_logs WHERE id = ? AND report_status = 'DRAFT'`, [logId]);
    return Number(result?.affectedRows ?? 0);
  }

  /** Ảnh hiện có của một nhật ký (để đếm, xóa và dọn tệp). */
  async getLogAttachmentRefs(logId: string): Promise<{ id: string; storagePath: string }[]> {
    return this.db.query(`SELECT CAST(id AS CHAR) AS id, storage_path AS storagePath FROM attachments WHERE horse_log_id = ?`, [logId]);
  }

  async deleteAttachments(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.db.query(`DELETE FROM attachments WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  }

  /** Chặng đầu tiên của chuyến: nơi ghi nhật ký khi đơn READY (chưa chặng nào chạy). */
  async getFirstLegId(tripId: string): Promise<string | null> {
    const [row] = await this.db.query(`SELECT CAST(id AS CHAR) AS id FROM legs WHERE trip_id = ? ORDER BY seq_no ASC LIMIT 1`, [tripId]);
    return row?.id ?? null;
  }

  /**
   * Báo cáo khách xem được của một đơn: SENT + gửi khách; bỏ bản gốc đã có bản đính chính cũng SENT + gửi khách (khách chỉ thấy bản mới nhất).
   */
  async getCustomerHorseReports(orderId: string): Promise<import('./tracking.dto').CustomerHorseReportRow[]> {
    return this.db.query(
      `SELECT CAST(hl.id AS CHAR) AS id, CAST(hl.horse_id AS CHAR) AS horseId, h.name AS horseName, hl.condition_status AS conditionStatus,
        hl.body_temp_c AS bodyTempC, hl.heart_rate_bpm AS heartRateBpm, hl.appetite, hl.customer_note AS customerNote,
        hl.logged_at AS loggedAt, hl.sent_at AS sentAt, hl.customer_viewed_at AS viewedAt, u.full_name AS escortName,
        CAST(hl.created_by AS CHAR) AS createdBy
      FROM horse_logs hl
      JOIN horses h ON h.id = hl.horse_id
      JOIN users u ON u.id = hl.created_by
      WHERE h.order_id = ? AND hl.report_status = 'SENT' AND hl.send_to_customer = 1
        AND NOT EXISTS (SELECT 1 FROM horse_logs c WHERE c.corrects_log_id = hl.id AND c.report_status = 'SENT' AND c.send_to_customer = 1)
      ORDER BY hl.sent_at DESC, hl.id DESC LIMIT 200`,
      [orderId]
    );
  }

  /** Đặt "khách đã xem" lần đầu. Trả số dòng đổi: 1 = lần đầu, 0 = đã xem từ trước. */
  async markHorseReportViewed(logId: string): Promise<number> {
    const result = await this.db.query(
      `UPDATE horse_logs SET customer_viewed_at = UTC_TIMESTAMP() WHERE id = ? AND customer_viewed_at IS NULL AND report_status = 'SENT'`,
      [logId]
    );
    return Number(result?.affectedRows ?? 0);
  }

  async getHorseReportViewedAt(logId: string): Promise<Date | null> {
    const [row] = await this.db.query(`SELECT customer_viewed_at AS viewedAt FROM horse_logs WHERE id = ?`, [logId]);
    return row?.viewedAt ?? null;
  }

  /** Ảnh có thuộc báo cáo đã gửi cho khách này (đơn của họ) không. */
  async isReportPhotoVisibleToCustomer(attachmentId: string, customerId: string): Promise<boolean> {
    const rows = await this.db.query(
      `SELECT a.id FROM attachments a
      JOIN horse_logs hl ON hl.id = a.horse_log_id
      JOIN horses h ON h.id = hl.horse_id
      JOIN orders o ON o.id = h.order_id
      WHERE a.id = ? AND hl.report_status = 'SENT' AND hl.send_to_customer = 1 AND o.customer_id = ? LIMIT 1`,
      [attachmentId, customerId]
    );
    return rows.length > 0;
  }

  /** Nháp chỉ người tạo (`viewerId`) thấy; nhật ký cũ và báo cáo đã gửi hiện cho mọi vai trò đọc nội bộ. */
  async getTripHorseLogs(tripId: string, viewerId: string): Promise<import('./tracking.dto').HorseLogRow[]> {
    return this.db.query(
      `SELECT CAST(hl.id AS CHAR) AS id,
        CAST(hl.horse_id AS CHAR) AS horseId,
        h.name AS horseName,
        CAST(hl.leg_id AS CHAR) AS legId,
        hl.condition_status AS conditionStatus,
        hl.note,
        hl.logged_at AS loggedAt,
        CAST(hl.created_by AS CHAR) AS createdBy,
        u.full_name AS createdByName,
        ta.role AS createdByCrewRole,
        CAST(hl.corrects_log_id AS CHAR) AS correctsLogId,
        hl.body_temp_c AS bodyTempC,
        hl.heart_rate_bpm AS heartRateBpm,
        hl.appetite,
        hl.customer_note AS customerNote,
        hl.report_status AS reportStatus,
        hl.send_to_customer AS sendToCustomer,
        hl.sent_at AS sentAt,
        hl.customer_viewed_at AS customerViewedAt
      FROM horse_logs hl
      JOIN legs l ON l.id = hl.leg_id
      JOIN horses h ON h.id = hl.horse_id
      JOIN users u ON u.id = hl.created_by
      LEFT JOIN trip_assignments ta ON ta.trip_id = l.trip_id AND ta.user_id = hl.created_by
      WHERE l.trip_id = ? AND (hl.report_status IS NULL OR hl.report_status = 'SENT' OR hl.created_by = ?)
      ORDER BY hl.logged_at ASC, hl.id ASC`,
      [tripId, viewerId]
    );
  }

  // ─── Hoạt động chăm sóc (horse_care_activities) ─────────────────────────────

  /** Chặng đang chạy (MOVING / AT_STOP) của chuyến; null khi chưa xuất phát. */
  async getCurrentLegId(tripId: string): Promise<string | null> {
    const [row] = await this.db.query(
      `SELECT CAST(id AS CHAR) AS id FROM legs WHERE trip_id = ? AND status IN ('MOVING','AT_STOP') ORDER BY seq_no ASC LIMIT 1`,
      [tripId]
    );
    return row ? row.id : null;
  }

  async insertCareActivity(input: {
    tripId: string; legId: string | null; horseId: string | null; activityType: string; feedDescription: string | null;
    amountLiters: number | null; durationMinutes: number | null; note: string | null; performedAt: string; createdBy: string; correctsActivityId: string | null; clientRequestId?: string | null;
  }): Promise<string> {
    const result = await this.db.query(
      `INSERT INTO horse_care_activities
        (trip_id, leg_id, horse_id, activity_type, feed_description, amount_liters, duration_minutes, note, performed_at, created_by, corrects_activity_id, client_request_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.tripId, input.legId, input.horseId, input.activityType, input.feedDescription, input.amountLiters, input.durationMinutes, input.note,
        new Date(input.performedAt), input.createdBy, input.correctsActivityId, input.clientRequestId ?? null]
    );
    return String(result.insertId);
  }

  /** Bản ghi gốc để đính chính, kèm việc đã có bản đính chính khác trỏ tới nó chưa. */
  async findCareActivity(id: string): Promise<{ id: string; tripId: string; horseId: string | null; activityType: string; corrected: boolean } | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(a.id AS CHAR) AS id, CAST(a.trip_id AS CHAR) AS tripId, CAST(a.horse_id AS CHAR) AS horseId, a.activity_type AS activityType,
        EXISTS (SELECT 1 FROM horse_care_activities c WHERE c.corrects_activity_id = a.id) AS corrected
      FROM horse_care_activities a WHERE a.id = ?`,
      [id]
    );
    return row ? { ...row, horseId: row.horseId ?? null, corrected: Boolean(Number(row.corrected)) } : undefined;
  }

  /**
   * Mới nhất trước; bỏ các bản đã bị đính chính (chỉ trả bản mới nhất). Có khoảng thì lọc `performed_at` trong [from, to).
   * `onlyId` lấy đúng một bản ghi (kể cả đã bị đính chính). Tối đa 1000 dòng.
   */
  async getCareActivities(tripId: string, range?: { from: Date; to: Date }, onlyId?: string): Promise<import('./tracking.dto').CareActivityRow[]> {
    const filters = ['a.trip_id = ?', 'NOT EXISTS (SELECT 1 FROM horse_care_activities c WHERE c.corrects_activity_id = a.id)'];
    const params: unknown[] = [tripId];
    if (range) { filters.push('a.performed_at >= ? AND a.performed_at < ?'); params.push(range.from, range.to); }
    if (onlyId) { filters.length = 1; filters.push('a.id = ?'); params.push(onlyId); }
    return this.db.query(
      `SELECT CAST(a.id AS CHAR) AS id, CAST(a.trip_id AS CHAR) AS tripId, CAST(a.leg_id AS CHAR) AS legId, CAST(a.horse_id AS CHAR) AS horseId,
        h.name AS horseName, a.activity_type AS activityType, a.feed_description AS feedDescription, a.amount_liters AS amountLiters,
        a.duration_minutes AS durationMinutes, a.note, a.performed_at AS performedAt, CAST(a.created_by AS CHAR) AS createdBy,
        u.full_name AS createdByName, a.created_at AS createdAt, CAST(a.corrects_activity_id AS CHAR) AS correctsActivityId
      FROM horse_care_activities a
      LEFT JOIN horses h ON h.id = a.horse_id
      JOIN users u ON u.id = a.created_by
      WHERE ${filters.join(' AND ')}
      ORDER BY a.performed_at DESC, a.id DESC LIMIT 1000`,
      params
    );
  }

  /** Lần cho ăn mới nhất (chưa bị đính chính) của từng ngựa trên toàn chuyến, không phụ thuộc khoảng from/to. */
  async getLastFeedByHorse(tripId: string): Promise<{ horseId: string; performedAt: Date }[]> {
    return this.db.query(
      `SELECT CAST(a.horse_id AS CHAR) AS horseId, MAX(a.performed_at) AS performedAt
      FROM horse_care_activities a
      WHERE a.trip_id = ? AND a.activity_type = 'FEED' AND a.horse_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM horse_care_activities c WHERE c.corrects_activity_id = a.id)
      GROUP BY a.horse_id`,
      [tripId]
    );
  }

  async getHorseLogAttachments(logIds: string[]): Promise<import('./tracking.dto').AttachmentRow[]> {
    if (!logIds.length) return [];
    return this.db.query(
      `SELECT CAST(id AS CHAR) AS id,
        original_name AS originalName,
        file_type AS fileType,
        size_bytes AS sizeBytes,
        uploaded_at AS uploadedAt,
        caption,
        CAST(horse_log_id AS CHAR) AS horseLogId,
        CAST(incident_id AS CHAR) AS incidentId
      FROM attachments
      WHERE horse_log_id IN (${logIds.map(() => '?').join(',')})
      ORDER BY id ASC`,
      logIds
    );
  }

  // ─── Stage 2: Incidents ────────────────────────────────────────────────────

  async insertIncident(input: {
    tripId: string;
    legId: string | null;
    horseId: string | null;
    incidentType: import('@my-project/shared').IncidentType;
    description: string;
    urgency: import('@my-project/shared').IncidentUrgency;
    severity: import('@my-project/shared').IncidentSeverity;
    subType: string | null;
    damageTarget: import('@my-project/shared').DamageTarget | null;
    latitude: number | null;
    longitude: number | null;
    locationText: string | null;
    reportedBy: string;
    reportedAt: string;
    clientRequestId?: string | null;
  }): Promise<string> {
    const result = await this.db.query(
      `INSERT INTO incidents (trip_id, leg_id, horse_id, incident_type, sub_type, severity, damage_target, description, urgency,
        latitude, longitude, location_text, status, reported_by, reported_at, client_request_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?, ?)`,
      [input.tripId, input.legId, input.horseId, input.incidentType, input.subType, input.severity, input.damageTarget, input.description,
        input.urgency, input.latitude, input.longitude, input.locationText, input.reportedBy, new Date(input.reportedAt), input.clientRequestId ?? null]
    );
    return String(result.insertId);
  }

  /** Số cứu hộ 24/7 (system_parameters.HOTLINE); chưa cấu hình thì null. */
  async getEmergencyHotline(): Promise<string | null> {
    const [row] = await this.db.query(`SELECT param_value AS value FROM system_parameters WHERE param_code = 'HOTLINE'`);
    const value = typeof row?.value === 'string' ? row.value.trim() : '';
    return value || null;
  }

  async findIncident(incidentId: string): Promise<{
    id: string;
    tripId: string;
    status: import('@my-project/shared').IncidentStatus;
    reportedBy: string;
    plannedBy: string;
    customerId: string;
  } | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(i.id AS CHAR) AS id,
        CAST(i.trip_id AS CHAR) AS tripId,
        i.status,
        CAST(i.reported_by AS CHAR) AS reportedBy,
        CAST(t.planned_by AS CHAR) AS plannedBy,
        CAST(o.customer_id AS CHAR) AS customerId
      FROM incidents i
      JOIN trips t ON t.id = i.trip_id
      JOIN orders o ON o.id = t.order_id
      WHERE i.id = ? FOR UPDATE OF i`,
      [incidentId]
    );
    return row;
  }

  async updateIncidentStatus(
    incidentId: string,
    status: import('@my-project/shared').IncidentStatus,
    receivedBy: string,
    handlingNote: string | null
  ): Promise<void> {
    const isClosed = status === 'CLOSED';
    await this.db.query(
      `UPDATE incidents
      SET status = ?, received_by = COALESCE(received_by, ?), handling_note = COALESCE(?, handling_note),
        closed_at = ${isClosed ? 'UTC_TIMESTAMP()' : 'NULL'}
      WHERE id = ?`,
      [status, receivedBy, handlingNote, incidentId]
    );
  }

  /** Cột chung của sự cố; kèm mã đơn, tuyến (chặng cũ hoặc route_plan) và vai trò người báo. */
  private incidentQuery(where: string, order = 'i.reported_at ASC, i.id ASC', limit = '') {
    return `SELECT CAST(i.id AS CHAR) AS id,
        CAST(i.trip_id AS CHAR) AS tripId,
        CAST(i.leg_id AS CHAR) AS legId,
        CAST(i.horse_id AS CHAR) AS horseId,
        h.name AS horseName,
        i.incident_type AS incidentType,
        i.description,
        i.urgency,
        i.severity,
        i.sub_type AS subType,
        i.damage_target AS damageTarget,
        i.latitude,
        i.longitude,
        i.location_text AS locationText,
        i.status,
        CAST(i.reported_by AS CHAR) AS reportedBy,
        u1.full_name AS reportedByName,
        i.reported_at AS reportedAt,
        CAST(i.received_by AS CHAR) AS receivedBy,
        i.handling_note AS handlingNote,
        i.closed_at AS closedAt,
        CAST(t.order_id AS CHAR) AS orderId,
        o.order_code AS orderCode,
        COALESCE((SELECT f.name FROM legs l JOIN locations f ON f.id = l.from_location_id WHERE l.trip_id = t.id ORDER BY l.seq_no ASC LIMIT 1),
          JSON_UNQUOTE(JSON_EXTRACT(t.route_plan, '$.waypoints[0].label'))) AS fromName,
        COALESCE((SELECT d.name FROM legs l JOIN locations d ON d.id = l.to_location_id WHERE l.trip_id = t.id ORDER BY l.seq_no DESC LIMIT 1),
          JSON_UNQUOTE(JSON_EXTRACT(t.route_plan, '$.waypoints[last].label'))) AS toName,
        (SELECT ta.role FROM trip_assignments ta WHERE ta.trip_id = i.trip_id AND ta.user_id = i.reported_by LIMIT 1) AS reporterRole
      FROM incidents i
      JOIN trips t ON t.id = i.trip_id
      JOIN orders o ON o.id = t.order_id
      LEFT JOIN horses h ON h.id = i.horse_id
      JOIN users u1 ON u1.id = i.reported_by
      WHERE ${where}
      ORDER BY ${order} ${limit}`;
  }

  private incidentRows(rows: import('./tracking.dto').IncidentRow[]) {
    // DECIMAL comes back as a string (bigNumberStrings); old incidents have no coordinates.
    return rows.map(row => ({ ...row, latitude: coordinate(row.latitude), longitude: coordinate(row.longitude) }));
  }

  async getTripIncidents(tripId: string): Promise<import('./tracking.dto').IncidentRow[]> {
    return this.incidentRows(await this.db.query(this.incidentQuery('i.trip_id = ?'), [tripId]));
  }

  /**
   * Sự cố cho trang "Xử lý sự cố": `plannerId` = chuyến do điều phối viên đó phụ trách (null = Manager, mọi chuyến).
   * Đang mở: NEW trước, rồi mức độ (đỏ > cam > vàng), mới nhất trước; đã xử lý: đóng gần nhất trước.
   */
  async getCoordinatorIncidents(plannerId: string | null, scope: 'open' | 'closed'): Promise<import('./tracking.dto').IncidentRow[]> {
    const filters = [scope === 'open' ? "i.status <> 'CLOSED'" : "i.status = 'CLOSED'"];
    const params: unknown[] = [];
    if (plannerId) { filters.push('t.planned_by = ?'); params.push(plannerId); }
    const order = scope === 'open'
      ? "i.status = 'NEW' DESC, FIELD(i.severity, 'RED', 'ORANGE', 'YELLOW') = 0, FIELD(i.severity, 'RED', 'ORANGE', 'YELLOW'), i.reported_at DESC, i.id DESC"
      : 'i.closed_at DESC, i.id DESC';
    return this.incidentRows(await this.db.query(this.incidentQuery(filters.join(' AND '), order, 'LIMIT 200'), params));
  }

  async getIncidentById(incidentId: string): Promise<import('./tracking.dto').IncidentRow | undefined> {
    const [row] = this.incidentRows(await this.db.query(this.incidentQuery('i.id = ?'), [incidentId]));
    return row;
  }

  async getIncidentResponses(incidentIds: string[]): Promise<import('./tracking.dto').IncidentResponseRow[]> {
    if (!incidentIds.length) return [];
    return this.db.query(
      `SELECT CAST(r.id AS CHAR) AS id, CAST(r.incident_id AS CHAR) AS incidentId, r.kind, r.note, r.wait_minutes AS waitMinutes,
        u.full_name AS sentByName, r.sent_at AS sentAt
      FROM incident_responses r JOIN users u ON u.id = r.sent_by
      WHERE r.incident_id IN (${incidentIds.map(() => '?').join(',')})
      ORDER BY r.sent_at ASC, r.id ASC`,
      incidentIds
    );
  }

  async insertIncidentResponse(incidentId: string, kind: 'RESPONSE' | 'RESOLVED', note: string, waitMinutes: number | null, sentBy: string): Promise<void> {
    await this.db.query(
      `INSERT INTO incident_responses (incident_id, kind, note, wait_minutes, sent_by, sent_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [incidentId, kind, note, waitMinutes, sentBy]
    );
  }

  /** Người nhận thông báo sự cố mới: điều phối viên phụ trách chuyến và các Manager đang hoạt động. */
  async getIncidentRecipients(tripId: string): Promise<{ plannerId: string; managerIds: string[] }> {
    const [trip] = await this.db.query(`SELECT CAST(planned_by AS CHAR) AS plannerId FROM trips WHERE id = ?`, [tripId]);
    const managers = await this.db.query(`SELECT CAST(id AS CHAR) AS id FROM users WHERE role = 'MANAGER' AND account_status = 'ACTIVE'`);
    return { plannerId: trip?.plannerId ?? '', managerIds: managers.map((row: { id: string }) => row.id) };
  }

  /** Khách của đơn và tổ lái khác trên chuyến (trừ người báo), để báo sự cố. */
  async getIncidentAudience(tripId: string, reporterId: string): Promise<string[]> {
    const rows = await this.db.query(
      `SELECT DISTINCT CAST(u.id AS CHAR) AS id FROM users u
       WHERE u.account_status = 'ACTIVE' AND u.id <> ? AND (
         u.id IN (SELECT o.customer_id FROM trips t JOIN orders o ON o.id = t.order_id WHERE t.id = ?)
         OR u.id IN (SELECT user_id FROM trip_assignments WHERE trip_id = ?))`,
      [reporterId, tripId, tripId]
    );
    return rows.map((row: { id: string }) => row.id);
  }

  async getCareActivityAttachments(activityIds: string[]): Promise<import('./tracking.dto').AttachmentRow[]> {
    if (!activityIds.length) return [];
    return this.db.query(
      `SELECT CAST(id AS CHAR) AS id, original_name AS originalName, file_type AS fileType, size_bytes AS sizeBytes,
        uploaded_at AS uploadedAt, caption, NULL AS horseLogId, NULL AS incidentId, CAST(care_activity_id AS CHAR) AS careActivityId
      FROM attachments
      WHERE care_activity_id IN (${activityIds.map(() => '?').join(',')})
      ORDER BY id ASC`,
      activityIds
    );
  }

  /** Bản đính chính không gửi ảnh mới: giữ ảnh của bản gốc (cùng tệp, bản ghi đính kèm mới trỏ tới bản đính chính). */
  async copyCareActivityAttachments(fromActivityId: string, toActivityId: string): Promise<void> {
    await this.db.query(
      `INSERT INTO attachments (original_name, file_type, size_bytes, storage_path, uploaded_by, caption, care_activity_id)
      SELECT original_name, file_type, size_bytes, storage_path, uploaded_by, caption, ? FROM attachments WHERE care_activity_id = ? ORDER BY id`,
      [toActivityId, fromActivityId]
    );
  }

  /** Ảnh nhật ký chăm sóc khách xem được: đơn của khách, kế hoạch đã duyệt, đơn READY / IN_TRANSIT / DELIVERED. */
  async isCarePhotoVisibleToCustomer(attachmentId: string, customerId: string): Promise<boolean> {
    const rows = await this.db.query(
      `SELECT a.id FROM attachments a
      JOIN horse_care_activities c ON c.id = a.care_activity_id
      JOIN trips t ON t.id = c.trip_id
      JOIN orders o ON o.id = t.order_id
      WHERE a.id = ? AND o.customer_id = ? AND t.plan_status = 'APPROVED' AND o.status IN ('READY', 'IN_TRANSIT', 'DELIVERED') LIMIT 1`,
      [attachmentId, customerId]
    );
    return rows.length > 0;
  }

  /** Ảnh bằng chứng mốc hành trình / check-in trạm nghỉ khách xem được: đúng chủ đơn, kế hoạch đã duyệt, đơn READY / IN_TRANSIT / DELIVERED. */
  async isJourneyPhotoVisibleToCustomer(attachmentId: string, customerId: string): Promise<boolean> {
    const rows = await this.db.query(
      `SELECT a.id FROM attachments a
      LEFT JOIN leg_milestones lm ON lm.id = a.leg_milestone_id
      LEFT JOIN legs l_lm ON l_lm.id = lm.leg_id
      LEFT JOIN leg_waypoint_checkins wc ON wc.id = a.waypoint_checkin_id
      LEFT JOIN legs l_wc ON l_wc.id = wc.leg_id
      JOIN trips t ON t.id = COALESCE(l_lm.trip_id, l_wc.trip_id)
      JOIN orders o ON o.id = t.order_id
      WHERE a.id = ? AND (a.leg_milestone_id IS NOT NULL OR a.waypoint_checkin_id IS NOT NULL)
        AND o.customer_id = ? AND t.plan_status = 'APPROVED' AND o.status IN ('READY', 'IN_TRANSIT', 'DELIVERED') LIMIT 1`,
      [attachmentId, customerId]
    );
    return rows.length > 0;
  }

  async getMilestoneAttachments(milestoneIds: string[]): Promise<import('./tracking.dto').AttachmentRow[]> {
    if (!milestoneIds.length) return [];
    return this.db.query(
      `SELECT CAST(id AS CHAR) AS id,
        original_name AS originalName,
        file_type AS fileType,
        size_bytes AS sizeBytes,
        uploaded_at AS uploadedAt,
        caption,
        CAST(horse_log_id AS CHAR) AS horseLogId,
        CAST(incident_id AS CHAR) AS incidentId,
        CAST(leg_milestone_id AS CHAR) AS legMilestoneId
      FROM attachments
      WHERE leg_milestone_id IN (${milestoneIds.map(() => '?').join(',')})
      ORDER BY id ASC`,
      milestoneIds
    );
  }

  async getWaypointCheckinAttachments(checkinIds: string[]): Promise<import('./tracking.dto').AttachmentRow[]> {
    if (!checkinIds.length) return [];
    return this.db.query(
      `SELECT CAST(id AS CHAR) AS id,
        original_name AS originalName,
        file_type AS fileType,
        size_bytes AS sizeBytes,
        uploaded_at AS uploadedAt,
        caption,
        CAST(horse_log_id AS CHAR) AS horseLogId,
        CAST(incident_id AS CHAR) AS incidentId,
        CAST(waypoint_checkin_id AS CHAR) AS waypointCheckinId
      FROM attachments
      WHERE waypoint_checkin_id IN (${checkinIds.map(() => '?').join(',')})
      ORDER BY id ASC`,
      checkinIds
    );
  }

  async getIncidentAttachments(incidentIds: string[]): Promise<import('./tracking.dto').AttachmentRow[]> {
    if (!incidentIds.length) return [];
    return this.db.query(
      `SELECT CAST(id AS CHAR) AS id,
        original_name AS originalName,
        file_type AS fileType,
        size_bytes AS sizeBytes,
        uploaded_at AS uploadedAt,
        caption,
        CAST(horse_log_id AS CHAR) AS horseLogId,
        CAST(incident_id AS CHAR) AS incidentId
      FROM attachments
      WHERE incident_id IN (${incidentIds.map(() => '?').join(',')})
      ORDER BY id ASC`,
      incidentIds
    );
  }

  async notifyManagersAndCoordinators(tripId: string, title: string, content: string): Promise<void> {
    await this.db.query(
      `INSERT INTO notifications (recipient_id, event_type, content, related_type, related_id, channel)
      SELECT DISTINCT id, ?, ?, 'TRIP', ?, 'IN_APP'
      FROM users
      WHERE role = 'MANAGER' AND account_status = 'ACTIVE'
         OR id IN (SELECT planned_by FROM trips WHERE id = ?)`,
      [title, content, tripId, tripId]
    );
  }

  // ─── Stage 2: Alerts ───────────────────────────────────────────────────────

  async insertAlert(
    tripId: string,
    alertType: import('@my-project/shared').AlertType,
    content: string,
    sentBy: string,
    sentAt: string
  ): Promise<string> {
    const result = await this.db.query(
      `INSERT INTO alerts (trip_id, alert_type, content, sent_by, sent_at)
      VALUES (?, ?, ?, ?, ?)`,
      [tripId, alertType, content, sentBy, new Date(sentAt)]
    );
    return String(result.insertId);
  }

  /**
   * Cảnh báo của chuyến. Có `recipientId` thì ghép thêm thông báo `TRIP_ALERT` của người đó để toast biết đã đọc hay chưa.
   * Ghép MỘT-MỘT theo thứ tự: với cùng chuyến + người nhận + nội dung (thông báo kết thúc bằng `: <nội dung cảnh báo>`), cảnh báo
   * thứ k theo (sent_at, id) nhận thông báo thứ k theo (created_at, id); mỗi thông báo chỉ gán cho một cảnh báo, thừa cảnh báo thì null.
   * Không dùng khoảng cách thời gian (DATETIME chỉ chính xác tới giây, và alerts.sent_at / notifications.created_at làm tròn khác nhau).
   */
  async getTripAlerts(tripId: string, recipientId: string | null = null): Promise<import('./tracking.dto').AlertRow[]> {
    return this.db.query(
      `SELECT CAST(a.id AS CHAR) AS id,
        CAST(a.trip_id AS CHAR) AS tripId,
        a.alert_type AS alertType,
        a.content,
        CAST(a.sent_by AS CHAR) AS sentBy,
        u.full_name AS sentByName,
        a.sent_at AS sentAt,
        CAST(n.id AS CHAR) AS notificationId,
        n.is_read AS notificationRead
      FROM alerts a
      JOIN users u ON u.id = a.sent_by
      LEFT JOIN notifications n ON n.recipient_id = ? AND n.event_type = 'TRIP_ALERT' AND n.related_type = 'TRIP' AND n.related_id = a.trip_id
        AND RIGHT(n.content, CHAR_LENGTH(a.content) + 2) = CONCAT(': ', a.content)
        AND (
          SELECT COUNT(*) FROM notifications y
          WHERE y.recipient_id = n.recipient_id AND y.event_type = 'TRIP_ALERT' AND y.related_type = 'TRIP' AND y.related_id = a.trip_id
            AND RIGHT(y.content, CHAR_LENGTH(a.content) + 2) = CONCAT(': ', a.content)
            AND (y.created_at < n.created_at OR (y.created_at = n.created_at AND y.id < n.id))
        ) = (
          SELECT COUNT(*) FROM alerts b
          WHERE b.trip_id = a.trip_id AND b.content = a.content AND (b.sent_at < a.sent_at OR (b.sent_at = a.sent_at AND b.id < a.id))
        )
      WHERE a.trip_id = ?
      ORDER BY a.sent_at ASC, a.id ASC`,
      [recipientId, tripId]
    );
  }

  // ─── Attachments link helper ───────────────────────────────────────────────

  async linkAttachmentToHorseLog(attachmentId: string, horseLogId: string): Promise<void> {
    await this.db.query(
      `UPDATE attachments SET horse_log_id = ? WHERE id = ?`,
      [horseLogId, attachmentId]
    );
  }

  async linkAttachmentToIncident(attachmentId: string, incidentId: string): Promise<void> {
    await this.db.query(
      `UPDATE attachments SET incident_id = ? WHERE id = ?`,
      [incidentId, attachmentId]
    );
  }

  async insertAttachmentRecord(
    originalName: string,
    fileType: 'PDF' | 'JPG' | 'PNG',
    sizeBytes: number,
    storagePath: string,
    uploadedBy: string,
    horseLogId: string | null = null,
    incidentId: string | null = null,
    caption: string | null = null,
    careActivityId: string | null = null,
    legMilestoneId: string | null = null,
    waypointCheckinId: string | null = null
  ): Promise<string> {
    // Invariant: mỗi tệp đính kèm chỉ gắn tối đa một thực thể nghiệp vụ (không trộn ảnh Escort với ảnh mốc Driver).
    const owners = [horseLogId, incidentId, careActivityId, legMilestoneId, waypointCheckinId].filter(v => v !== null && v !== undefined);
    if (owners.length > 1) {
      throw new Error('Attachment must belong to at most one parent entity.');
    }
    const result = await this.db.query(
      `INSERT INTO attachments (original_name, file_type, size_bytes, storage_path, uploaded_by, horse_log_id, incident_id, caption, care_activity_id, leg_milestone_id, waypoint_checkin_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [originalName, fileType, sizeBytes, storagePath, uploadedBy, horseLogId, incidentId, caption, careActivityId, legMilestoneId, waypointCheckinId]
    );
    return String(result.insertId);
  }

  // ─── Bản đồ chuyến + GPS (kế hoạch Bước 4 + 6) ──────────────────────────────

  /** Chặng kèm tọa độ hai đầu và loại xe (để chọn ROAD/AIR). */
  async getTripMapLegs(tripId: string): Promise<TripMapLegRow[]> {
    const rows = await this.db.query(
      `SELECT CAST(l.id AS CHAR) AS id, l.seq_no AS seqNo, l.status,
        l.planned_departure_at AS plannedDepartureAt, l.planned_arrival_at AS plannedArrivalAt,
        l.actual_departure_at AS actualDepartureAt, l.actual_arrival_at AS actualArrivalAt,
        CAST(f.id AS CHAR) AS fromId, f.name AS fromName, f.location_type AS fromType, f.latitude AS fromLat, f.longitude AS fromLng,
        CAST(t.id AS CHAR) AS toId, t.name AS toName, t.location_type AS toType, t.latitude AS toLat, t.longitude AS toLng,
        COALESCE(v.vehicle_type,(SELECT v2.vehicle_type FROM trip_vehicles tv JOIN vehicles v2 ON v2.id=tv.vehicle_id WHERE tv.trip_id=l.trip_id ORDER BY tv.id LIMIT 1)) AS vehicleType,
        tr.route_plan AS routePlan
      FROM legs l JOIN trips tr ON tr.id=l.trip_id
      LEFT JOIN locations f ON f.id = l.from_location_id
      LEFT JOIN locations t ON t.id = l.to_location_id
      LEFT JOIN vehicles v ON v.id = l.vehicle_id
      WHERE l.trip_id = ?
      ORDER BY l.seq_no ASC, l.id ASC`,
      [tripId]
    );
    return rows.map((row: Record<string, unknown>) => {
      const plan = decodeRoutePlan(row.routePlan);
      const first = plan?.waypoints[0], last = plan?.waypoints.at(-1);
      return {
        ...row,
        fromId: row.fromId ?? first?.id ?? '', fromName: row.fromName ?? first?.label ?? 'Điểm gửi',
        fromType: row.fromType ?? (first ? 'ORIGIN' : ''), fromLat: row.fromLat ?? first?.latitude ?? null,
        fromLng: row.fromLng ?? first?.longitude ?? null,
        toId: row.toId ?? last?.id ?? '', toName: row.toName ?? last?.label ?? 'Điểm nhận',
        toType: row.toType ?? (last ? 'DESTINATION' : ''), toLat: row.toLat ?? last?.latitude ?? null,
        toLng: row.toLng ?? last?.longitude ?? null,
        routeCoordinates: plan?.selectedRoute?.geometry.coordinates,
        routeDistanceM: plan?.selectedRoute?.distanceM,
        routeWaypoints: plan?.waypoints.map(point => ({ id:point.id,name:point.label,type:point.kind,lat:point.latitude,lng:point.longitude })),
        routePlan: undefined,
      } as unknown as TripMapLegRow;
    });
  }

  async findRoutes(fromId: string, toId: string): Promise<CachedRoute[]> {
    const rows: { mode: RouteMode; coordinates: unknown; distanceM: number | null; fetchedAt: Date }[] = await this.db.query(
      `SELECT mode, coordinates, distance_m AS distanceM, fetched_at AS fetchedAt
      FROM location_routes WHERE from_location_id = ? AND to_location_id = ?`,
      [fromId, toId]
    );
    // mysql2 trả cột JSON đã parse; một số driver trả chuỗi.
    return rows.map(row => ({ ...row, coordinates: (typeof row.coordinates === 'string' ? JSON.parse(row.coordinates) : row.coordinates) as LngLat[] }));
  }

  async saveRoute(fromId: string, toId: string, route: { mode: RouteMode; coordinates: LngLat[]; distanceM: number | null; durationS: number | null }): Promise<void> {
    await this.db.query(
      `INSERT INTO location_routes (from_location_id, to_location_id, mode, coordinates, distance_m, duration_s, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE coordinates = VALUES(coordinates), distance_m = VALUES(distance_m), duration_s = VALUES(duration_s), fetched_at = UTC_TIMESTAMP()`,
      [fromId, toId, route.mode, JSON.stringify(route.coordinates), route.distanceM, route.durationS]
    );
  }

  async deleteRoute(fromId: string, toId: string, mode: RouteMode): Promise<void> {
    await this.db.query(`DELETE FROM location_routes WHERE from_location_id = ? AND to_location_id = ? AND mode = ?`, [fromId, toId, mode]);
  }

  /** Giới hạn tốc độ (km/h) từ system_parameters.VMAX; thiếu hoặc không hợp lệ → null. */
  async getSpeedLimitKmh(): Promise<number | null> {
    const [row] = await this.db.query(`SELECT param_value AS value FROM system_parameters WHERE param_code = 'VMAX'`);
    const value = Number(row?.value);
    return Number.isFinite(value) && value > 0 && value <= 300 ? value : null;
  }

  /** Điểm GPS mới nhất của chuyến (bất kỳ thành viên tổ lái nào gửi). */
  async getLatestPosition(tripId: string): Promise<PositionRow | undefined> {
    const [row] = await this.db.query(
      `SELECT CAST(leg_id AS CHAR) AS legId, latitude, longitude, accuracy_m AS accuracyM, speed_mps AS speedMps,
        heading_deg AS headingDeg, recorded_at AS recordedAt
      FROM trip_positions WHERE trip_id = ?
      ORDER BY recorded_at DESC, id DESC LIMIT 1`,
      [tripId]
    );
    return row;
  }

  /** Vệt đường: tối đa `limit` điểm mới nhất sau `since`, trả theo thời gian tăng dần. */
  async getTrackPoints(tripId: string, since: Date | null, limit: number): Promise<PositionRow[]> {
    const rows: PositionRow[] = await this.db.query(
      `SELECT CAST(leg_id AS CHAR) AS legId, latitude, longitude, accuracy_m AS accuracyM, speed_mps AS speedMps,
        heading_deg AS headingDeg, recorded_at AS recordedAt
      FROM trip_positions WHERE trip_id = ? AND (? IS NULL OR recorded_at > ?)
      ORDER BY recorded_at DESC, id DESC LIMIT ?`,
      [tripId, since, since, limit]
    );
    return rows.reverse();
  }

  /** Ghi lô vị trí; trùng (trip, người gửi, recorded_at) thì bỏ qua. Trả số dòng thực sự thêm. */
  async insertPositions(tripId: string, legId: string, userId: string, points: {
    latitude: number; longitude: number; accuracyM: number | null; speedMps: number | null; headingDeg: number | null; recordedAt: Date;
  }[]): Promise<number> {
    if (!points.length) return 0;
    const result = await this.db.query(
      `INSERT IGNORE INTO trip_positions (trip_id, leg_id, user_id, latitude, longitude, accuracy_m, speed_mps, heading_deg, recorded_at)
      VALUES ${points.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
      points.flatMap(p => [tripId, legId, userId, p.latitude, p.longitude, p.accuracyM, p.speedMps, p.headingDeg, p.recordedAt])
    );
    return Number(result.affectedRows ?? 0);
  }

  /** Xóa vị trí cũ hơn `days` ngày theo từng lô để không khóa bảng lâu. Trả số dòng đã xóa trong lô. */
  async deletePositionsOlderThan(days: number, batch: number): Promise<number> {
    const result = await this.db.query(
      `DELETE FROM trip_positions WHERE recorded_at < UTC_TIMESTAMP() - INTERVAL ? DAY ORDER BY recorded_at LIMIT ?`,
      [days, batch]
    );
    return Number(result.affectedRows ?? 0);
  }
}
