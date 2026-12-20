import type { DataSource, EntityManager } from 'typeorm';
import type { JourneyData } from './public-tracking-map';

export type StoredTime = Date | string | null;
export interface TrackingOrder {
  id: string; status: string; recipientPhone: unknown; bookingPhone: unknown;
  originCountry: string; destinationCountry: string; originCity?: unknown; destinationCity?: unknown;
  reviewedBy: string | null; reviewedAt: StoredTime;
  tripId: string | null; plannedBy: string | null; plannedDepartureAt: StoredTime; plannedArrivalAt: StoredTime;
}
export interface ApprovalRow {
  actorId: string | null; occurredAt: StoredTime; oldValue: unknown; newValue: unknown;
}
export interface EventRow {
  kind: string; at: StoredTime;
  waypointLabel?: string | null; waypointKind?: string | null; borderStage?: string | null;
  sourceKind?: 'MILESTONE' | 'WAYPOINT_CHECKIN' | null; sourceId?: string | null;
}
export interface OverviewRow {
  horseCount: number; actualDepartureAt: StoredTime; actualArrivalAt: StoredTime;
  deliveredAt: StoredTime; lastMilestoneAt: StoredTime;
}
export interface WelfareRow { conditionStatus: string | null; loggedAt: StoredTime }
export interface CareRow {
  activityType: string; horseName: string | null; feedDescription: string | null;
  amountLiters: number | string | null; durationMinutes: number | string | null;
  note: string | null; performedAt: StoredTime;
}
export interface CarePhotoRow {
  attachmentId: string; activityType: string; horseName: string | null; performedAt: StoredTime;
}
export interface CheckinPhotoRow {
  attachmentId: string; sourceKind: 'MILESTONE' | 'WAYPOINT_CHECKIN'; sourceId: string; uploadedAt: StoredTime;
}
export interface StoredPhotoRow {
  storagePath: string; fileType: string;
}
export interface TrackingReader {
  order(code: string): Promise<TrackingOrder | null>;
  orderById?(orderId: string): Promise<TrackingOrder | null>;
  approvals(orderId: string): Promise<ApprovalRow[]>;
  overview(orderId: string, tripId: string): Promise<OverviewRow>;
  events(orderId: string, tripId: string, international: boolean): Promise<EventRow[]>;
  welfare(orderId: string, tripId: string): Promise<WelfareRow[]>;
  care?(orderId: string, tripId: string): Promise<CareRow[]>;
  carePhotos?(orderId: string, tripId: string): Promise<CarePhotoRow[]>;
  carePhotoFile?(attachmentId: string, orderId: string, tripId: string): Promise<StoredPhotoRow | null>;
  checkinPhotos?(orderId: string, tripId: string): Promise<CheckinPhotoRow[]>;
  checkinPhotoFile?(attachmentId: string, orderId: string, tripId: string): Promise<StoredPhotoRow | null>;
  journey(orderId: string, tripId: string): Promise<JourneyData | null>;
}
export interface PublicTrackingStore {
  read<T>(work: (reader: TrackingReader) => Promise<T>): Promise<T>;
}

/** Each lookup uses a consistent, read-only snapshot. No private Customer service or writes. */
export class PublicTrackingRepository implements PublicTrackingStore {
  constructor(private readonly db: DataSource) {}
  read<T>(work: (reader: TrackingReader) => Promise<T>): Promise<T> {
    return this.db.transaction('REPEATABLE READ', manager => work(new Reader(manager)));
  }
}

class Reader implements TrackingReader {
  constructor(private readonly db: EntityManager) {}
  async journey(orderId: string, tripId: string): Promise<JourneyData | null> {
    const [row] = await this.db.query(`SELECT CAST(t.id AS CHAR) AS tripId,CAST(t.order_id AS CHAR) AS orderId,
      t.plan_status AS planStatus,t.route_plan AS routePlan,t.route_plan_revision AS revision,
      t.approved_at AS approvedAt,CAST(t.approved_by AS CHAR) AS approvedBy,
      (SELECT COUNT(*) FROM audit_logs a WHERE a.entity_type='TRIP' AND a.entity_id=t.id AND a.action='SAVE_ROUTE_PLAN') AS saveCount,
      (SELECT a.new_value FROM audit_logs a WHERE a.entity_type='TRIP' AND a.entity_id=t.id AND a.action='SAVE_ROUTE_PLAN' ORDER BY a.id DESC LIMIT 1) AS savedPlan,
      (SELECT a.occurred_at FROM audit_logs a WHERE a.entity_type='TRIP' AND a.entity_id=t.id AND a.action='SAVE_ROUTE_PLAN' ORDER BY a.id DESC LIMIT 1) AS savedAt,
      (SELECT a.new_value FROM audit_logs a WHERE a.entity_type='TRIP' AND a.entity_id=t.id AND a.action='REVIEW_PLAN' ORDER BY a.id DESC LIMIT 1) AS reviewPlan,
      (SELECT a.occurred_at FROM audit_logs a WHERE a.entity_type='TRIP' AND a.entity_id=t.id AND a.action='REVIEW_PLAN' ORDER BY a.id DESC LIMIT 1) AS reviewAt,
      (SELECT CAST(a.actor_id AS CHAR) FROM audit_logs a WHERE a.entity_type='TRIP' AND a.entity_id=t.id AND a.action='REVIEW_PLAN' ORDER BY a.id DESC LIMIT 1) AS approvalActor
      FROM trips t WHERE t.id=? AND t.order_id=? LIMIT 1`, [tripId, orderId]);
    if (!row) return null;
    const legs = await this.db.query(`SELECT CAST(l.id AS CHAR) AS id FROM legs l JOIN trips t ON t.id=l.trip_id
      WHERE t.id=? AND t.order_id=? ORDER BY l.seq_no LIMIT 2`, [tripId, orderId]);
    const evidence = await this.db.query(`SELECT CAST(l.id AS CHAR) AS legId,w.waypoint_id AS waypointId,'CHECKIN' AS kind,w.occurred_at AS at
      FROM leg_waypoint_checkins w JOIN legs l ON l.id=w.leg_id JOIN trips t ON t.id=l.trip_id WHERE t.id=? AND t.order_id=?
      UNION ALL SELECT CAST(l.id AS CHAR) AS legId,NULL AS waypointId,m.milestone_type AS kind,m.occurred_at AS at
      FROM leg_milestones m JOIN legs l ON l.id=m.leg_id JOIN trips t ON t.id=l.trip_id WHERE t.id=? AND t.order_id=? LIMIT 101`,
    [tripId, orderId, tripId, orderId]);
    if (evidence.length > 100) return null;
    return { orderId: row.orderId, tripId: row.tripId, planStatus: row.planStatus, revision: Number(row.revision),
      saveCount: Number(row.saveCount), routePlan: row.routePlan, savedPlan: row.savedPlan, savedAt: row.savedAt,
      approvedAt: row.approvedAt, approvedBy: row.approvedBy, approvalActor: row.approvalActor,
      reviewPlan: row.reviewPlan, reviewAt: row.reviewAt, legs, evidence };
  }
  async order(code: string): Promise<TrackingOrder | null> {
    const rows: TrackingOrder[] = await this.db.query(`SELECT CAST(o.id AS CHAR) AS id, o.status,
      o.recipient_phone AS recipientPhone, JSON_EXTRACT(o.booking_details,'$.recipient.phone') AS bookingPhone,
      o.origin_country AS originCountry, o.destination_country AS destinationCountry,
      JSON_EXTRACT(o.booking_details,'$.sender.city') AS originCity,
      JSON_EXTRACT(o.booking_details,'$.recipient.city') AS destinationCity,
      CAST(o.reviewed_by AS CHAR) AS reviewedBy, o.reviewed_at AS reviewedAt,
      CAST(t.id AS CHAR) AS tripId, CAST(t.planned_by AS CHAR) AS plannedBy,
      t.planned_departure_at AS plannedDepartureAt, t.planned_arrival_at AS plannedArrivalAt
      FROM orders o LEFT JOIN trips t ON t.order_id=o.id WHERE o.order_code=? LIMIT 1`, [code]);
    // MySQL JSON extraction can return a serialized JSON scalar, depending on the driver.
    const row = rows[0];
    if (!row) return null;
    const unwrap = (value: unknown) => {
      if (typeof value === 'string' && value.startsWith('"')) {
        try { return JSON.parse(value); } catch { return null; }
      }
      return value;
    };
    row.bookingPhone = unwrap(row.bookingPhone);
    row.originCity = unwrap(row.originCity);
    row.destinationCity = unwrap(row.destinationCity);
    return row;
  }
  async orderById(orderId: string): Promise<TrackingOrder | null> {
    const rows: TrackingOrder[] = await this.db.query(`SELECT CAST(o.id AS CHAR) AS id, o.status,
      o.recipient_phone AS recipientPhone, JSON_EXTRACT(o.booking_details,'$.recipient.phone') AS bookingPhone,
      o.origin_country AS originCountry, o.destination_country AS destinationCountry,
      JSON_EXTRACT(o.booking_details,'$.sender.city') AS originCity,
      JSON_EXTRACT(o.booking_details,'$.recipient.city') AS destinationCity,
      CAST(o.reviewed_by AS CHAR) AS reviewedBy, o.reviewed_at AS reviewedAt,
      CAST(t.id AS CHAR) AS tripId, CAST(t.planned_by AS CHAR) AS plannedBy,
      t.planned_departure_at AS plannedDepartureAt, t.planned_arrival_at AS plannedArrivalAt
      FROM orders o LEFT JOIN trips t ON t.order_id=o.id WHERE o.id=? LIMIT 1`, [orderId]);
    const row = rows[0];
    if (!row) return null;
    const unwrap = (value: unknown) => {
      if (typeof value === 'string' && value.startsWith('"')) {
        try { return JSON.parse(value); } catch { return null; }
      }
      return value;
    };
    row.bookingPhone = unwrap(row.bookingPhone);
    row.originCity = unwrap(row.originCity);
    row.destinationCity = unwrap(row.destinationCity);
    return row;
  }
  approvals(orderId: string): Promise<ApprovalRow[]> {
    return this.db.query(`SELECT CAST(actor_id AS CHAR) AS actorId, occurred_at AS occurredAt,
      old_value AS oldValue, new_value AS newValue FROM audit_logs
      WHERE entity_type='ORDER' AND entity_id=? AND action='REVIEW'
      ORDER BY occurred_at DESC,id DESC LIMIT 101`, [orderId]);
  }
  async overview(orderId: string, tripId: string): Promise<OverviewRow> {
    const [row] = await this.db.query(`SELECT
      (SELECT COUNT(*) FROM horses WHERE order_id=? AND order_status='NORMAL') AS horseCount,
      MIN(CASE WHEN m.milestone_type='DEPARTED' AND l.seq_no=1 THEN m.occurred_at END) AS actualDepartureAt,
      MAX(CASE WHEN m.milestone_type='ARRIVED_AT_STOP' AND l.seq_no=
        (SELECT MAX(l2.seq_no) FROM legs l2 WHERE l2.trip_id=t.id) THEN m.occurred_at END) AS actualArrivalAt,
      MAX(CASE WHEN m.milestone_type='DELIVERED' AND l.seq_no=
        (SELECT MAX(l2.seq_no) FROM legs l2 WHERE l2.trip_id=t.id) THEN m.occurred_at END) AS deliveredAt,
      MAX(m.occurred_at) AS lastMilestoneAt
      FROM trips t LEFT JOIN legs l ON l.trip_id=t.id LEFT JOIN leg_milestones m ON m.leg_id=l.id
      WHERE t.id=? AND t.order_id=? GROUP BY t.id`, [orderId, tripId, orderId]);
    return row;
  }
  events(orderId: string, tripId: string, international: boolean): Promise<EventRow[]> {
    return this.db.query(`SELECT kind, at, waypointLabel, waypointKind, borderStage, sourceKind, sourceId FROM (
      SELECT m.milestone_type AS kind,m.occurred_at AS at,NULL AS waypointLabel,NULL AS waypointKind,NULL AS borderStage,'MILESTONE' AS sourceKind,CAST(m.id AS CHAR) AS sourceId,0 AS source,m.id AS sortId
      FROM leg_milestones m JOIN legs l ON l.id=m.leg_id JOIN trips t ON t.id=l.trip_id
      WHERE t.id=? AND t.order_id=? AND (?=1 OR m.milestone_type<>'CUSTOMS_CLEARED')
      UNION ALL
      SELECT 'WAYPOINT_CHECKIN' AS kind,w.occurred_at AS at,p.label AS waypointLabel,p.kind AS waypointKind,p.borderStage AS borderStage,'WAYPOINT_CHECKIN' AS sourceKind,CAST(w.id AS CHAR) AS sourceId,1 AS source,w.id AS sortId
      FROM leg_waypoint_checkins w JOIN legs l ON l.id=w.leg_id JOIN trips t ON t.id=l.trip_id
      JOIN JSON_TABLE(t.route_plan,'$.waypoints[*]' COLUMNS(
        waypointId VARCHAR(64) PATH '$.id',kind VARCHAR(20) PATH '$.kind',label VARCHAR(160) PATH '$.label',borderStage VARCHAR(20) PATH '$.borderStage')) p ON p.waypointId=w.waypoint_id
      WHERE t.id=? AND t.order_id=? AND t.plan_status='APPROVED' AND t.approved_at IS NOT NULL
        AND w.occurred_at>=t.approved_at AND p.kind IN ('ORIGIN','REST_STOP','BORDER','DESTINATION')
        AND (?=1 OR p.kind<>'BORDER')
      ) public_events ORDER BY at DESC,source DESC,sortId DESC LIMIT 201`,
    [tripId, orderId, international ? 1 : 0, tripId, orderId, international ? 1 : 0]);
  }
  welfare(orderId: string, tripId: string): Promise<WelfareRow[]> {
    return this.db.query(`SELECT latest.condition_status AS conditionStatus, latest.logged_at AS loggedAt
      FROM horses h LEFT JOIN (
        SELECT hl.horse_id,hl.condition_status,hl.logged_at,
          ROW_NUMBER() OVER(PARTITION BY hl.horse_id ORDER BY hl.logged_at DESC,hl.sent_at DESC,hl.id DESC) AS rn
        FROM horse_logs hl JOIN legs l ON l.id=hl.leg_id JOIN trips t ON t.id=l.trip_id
        JOIN horses scoped ON scoped.id=hl.horse_id AND scoped.order_id=t.order_id
        WHERE t.id=? AND t.order_id=? AND hl.report_status='SENT' AND hl.send_to_customer=1
          AND NOT EXISTS (SELECT 1 FROM horse_logs c JOIN legs cl ON cl.id=c.leg_id
            WHERE c.corrects_log_id=hl.id AND c.horse_id=hl.horse_id AND cl.trip_id=t.id
              AND c.report_status='SENT' AND c.send_to_customer=1)
      ) latest ON latest.horse_id=h.id AND latest.rn=1
      WHERE h.order_id=? AND h.order_status='NORMAL'`, [tripId, orderId, orderId]);
  }
  care(orderId: string, tripId: string): Promise<CareRow[]> {
    return this.db.query(`SELECT a.activity_type AS activityType, h.name AS horseName,
      a.feed_description AS feedDescription, a.amount_liters AS amountLiters,
      a.duration_minutes AS durationMinutes, a.note AS note, a.performed_at AS performedAt
      FROM horse_care_activities a
      JOIN trips t ON t.id=a.trip_id
      LEFT JOIN horses h ON h.id=a.horse_id AND h.order_id=t.order_id
      WHERE t.id=? AND t.order_id=?
        AND NOT EXISTS (SELECT 1 FROM horse_care_activities c WHERE c.corrects_activity_id=a.id)
      ORDER BY a.performed_at DESC, a.id DESC LIMIT 100`, [tripId, orderId]);
  }
  carePhotos(orderId: string, tripId: string): Promise<CarePhotoRow[]> {
    return this.db.query(`SELECT CAST(a.id AS CHAR) AS attachmentId, c.activity_type AS activityType,
      h.name AS horseName, c.performed_at AS performedAt
      FROM attachments a
      JOIN horse_care_activities c ON c.id=a.care_activity_id
      JOIN trips t ON t.id=c.trip_id
      LEFT JOIN horses h ON h.id=c.horse_id AND h.order_id=t.order_id
      WHERE t.id=? AND t.order_id=? AND a.file_type IN ('JPG','PNG')
        AND NOT EXISTS (SELECT 1 FROM horse_care_activities corr WHERE corr.corrects_activity_id=c.id)
      ORDER BY c.performed_at DESC, a.id DESC LIMIT 30`, [tripId, orderId]);
  }
  async carePhotoFile(attachmentId: string, orderId: string, tripId: string): Promise<StoredPhotoRow | null> {
    const [row]: StoredPhotoRow[] = await this.db.query(`SELECT a.storage_path AS storagePath, a.file_type AS fileType
      FROM attachments a
      JOIN horse_care_activities c ON c.id=a.care_activity_id
      JOIN trips t ON t.id=c.trip_id
      WHERE a.id=? AND t.id=? AND t.order_id=? AND a.file_type IN ('JPG','PNG')
        AND NOT EXISTS (SELECT 1 FROM horse_care_activities corr WHERE corr.corrects_activity_id=c.id)
      LIMIT 1`, [attachmentId, tripId, orderId]);
    return row ?? null;
  }
  checkinPhotos(orderId: string, tripId: string): Promise<CheckinPhotoRow[]> {
    return this.db.query(`SELECT attachmentId, sourceKind, sourceId, uploadedAt FROM (
      SELECT CAST(a.id AS CHAR) AS attachmentId, 'MILESTONE' AS sourceKind, CAST(m.id AS CHAR) AS sourceId, a.uploaded_at AS uploadedAt, a.id AS sortId
      FROM attachments a
      JOIN leg_milestones m ON m.id=a.leg_milestone_id
      JOIN legs l ON l.id=m.leg_id
      JOIN trips t ON t.id=l.trip_id
      LEFT JOIN locations dest ON dest.id=l.to_location_id
      WHERE t.id=? AND t.order_id=? AND a.file_type IN ('JPG','PNG')
        AND a.leg_milestone_id IS NOT NULL AND a.waypoint_checkin_id IS NULL
        AND a.horse_log_id IS NULL AND a.incident_id IS NULL AND a.care_activity_id IS NULL
        AND (
          (m.milestone_type='DEPARTED' AND l.seq_no=1)
          OR (m.milestone_type='DELIVERED' AND l.seq_no=(SELECT MAX(l2.seq_no) FROM legs l2 WHERE l2.trip_id=t.id))
          OR (m.milestone_type='ARRIVED_AT_STOP' AND l.seq_no<(SELECT MAX(l2.seq_no) FROM legs l2 WHERE l2.trip_id=t.id) AND dest.location_type IN ('REST_STOP','BORDER'))
          OR (m.milestone_type='CUSTOMS_CLEARED' AND dest.location_type='BORDER')
        )
      UNION ALL
      SELECT CAST(a.id AS CHAR) AS attachmentId, 'WAYPOINT_CHECKIN' AS sourceKind, CAST(w.id AS CHAR) AS sourceId, a.uploaded_at AS uploadedAt, a.id AS sortId
      FROM attachments a
      JOIN leg_waypoint_checkins w ON w.id=a.waypoint_checkin_id
      JOIN legs l ON l.id=w.leg_id
      JOIN trips t ON t.id=l.trip_id
      JOIN JSON_TABLE(t.route_plan,'$.waypoints[*]' COLUMNS(
        waypointId VARCHAR(64) PATH '$.id', kind VARCHAR(20) PATH '$.kind'
      )) p ON p.waypointId=w.waypoint_id
      WHERE t.id=? AND t.order_id=? AND a.file_type IN ('JPG','PNG')
        AND a.waypoint_checkin_id IS NOT NULL AND a.leg_milestone_id IS NULL
        AND a.horse_log_id IS NULL AND a.incident_id IS NULL AND a.care_activity_id IS NULL
        AND t.plan_status='APPROVED' AND t.approved_at IS NOT NULL AND w.occurred_at>=t.approved_at
        AND p.kind IN ('REST_STOP','BORDER')
      ) checkin_photos ORDER BY uploadedAt ASC, sortId ASC`, [tripId, orderId, tripId, orderId]);
  }
  async checkinPhotoFile(attachmentId: string, orderId: string, tripId: string): Promise<StoredPhotoRow | null> {
    const [row]: StoredPhotoRow[] = await this.db.query(`SELECT storagePath, fileType FROM (
      SELECT a.storage_path AS storagePath, a.file_type AS fileType
      FROM attachments a
      JOIN leg_milestones m ON m.id=a.leg_milestone_id
      JOIN legs l ON l.id=m.leg_id
      JOIN trips t ON t.id=l.trip_id
      LEFT JOIN locations dest ON dest.id=l.to_location_id
      WHERE a.id=? AND t.id=? AND t.order_id=? AND a.file_type IN ('JPG','PNG')
        AND a.leg_milestone_id IS NOT NULL AND a.waypoint_checkin_id IS NULL
        AND a.horse_log_id IS NULL AND a.incident_id IS NULL AND a.care_activity_id IS NULL
        AND (
          (m.milestone_type='DEPARTED' AND l.seq_no=1)
          OR (m.milestone_type='DELIVERED' AND l.seq_no=(SELECT MAX(l2.seq_no) FROM legs l2 WHERE l2.trip_id=t.id))
          OR (m.milestone_type='ARRIVED_AT_STOP' AND l.seq_no<(SELECT MAX(l2.seq_no) FROM legs l2 WHERE l2.trip_id=t.id) AND dest.location_type IN ('REST_STOP','BORDER'))
          OR (m.milestone_type='CUSTOMS_CLEARED' AND dest.location_type='BORDER')
        )
      UNION ALL
      SELECT a.storage_path AS storagePath, a.file_type AS fileType
      FROM attachments a
      JOIN leg_waypoint_checkins w ON w.id=a.waypoint_checkin_id
      JOIN legs l ON l.id=w.leg_id
      JOIN trips t ON t.id=l.trip_id
      JOIN JSON_TABLE(t.route_plan,'$.waypoints[*]' COLUMNS(
        waypointId VARCHAR(64) PATH '$.id', kind VARCHAR(20) PATH '$.kind'
      )) p ON p.waypointId=w.waypoint_id
      WHERE a.id=? AND t.id=? AND t.order_id=? AND a.file_type IN ('JPG','PNG')
        AND a.waypoint_checkin_id IS NOT NULL AND a.leg_milestone_id IS NULL
        AND a.horse_log_id IS NULL AND a.incident_id IS NULL AND a.care_activity_id IS NULL
        AND t.plan_status='APPROVED' AND t.approved_at IS NOT NULL AND w.occurred_at>=t.approved_at
        AND p.kind IN ('REST_STOP','BORDER')
      ) allowed_checkin LIMIT 1`, [attachmentId, tripId, orderId, attachmentId, tripId, orderId]);
    return row ?? null;
  }
}
