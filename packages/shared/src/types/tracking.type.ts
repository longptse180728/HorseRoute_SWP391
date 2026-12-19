/**
 * Shared DTO interfaces for Flow 4 — Tracking & Journey Logging.
 * Used by both the API (apps/api) and the web client (apps/web).
 *
 * ID fields are always string (BIGINT UNSIGNED cast to CHAR in MySQL queries).
 * Datetime fields are always ISO 8601 UTC string (e.g. "2026-10-18T10:00:00.000Z").
 */

import {
  LegStatus,
  MilestoneType,
  HorseConditionStatus,
  HorseAppetite,
  HorseReportStatus,
  CareActivityType,
  IncidentType,
  IncidentUrgency,
  IncidentStatus,
  IncidentSeverity,
  DamageTarget,
  AlertType,
} from '../enums/tracking.enum';
import { CrewRole, OrderStatus, PlanStatus } from '../enums/order.enum';

// ─── Leg milestone (leg_milestones) ──────────────────────────────────────────

export interface ILegMilestone {
  id: string;
  legId: string;
  milestoneType: MilestoneType;
  occurredAt: string; // ISO UTC
  recordedBy: string; // userId
  recordedByName: string;
  /** Mốc DELIVERED: người nhận thực tế khi khác người nhận trên đơn */
  actualRecipientName?: string | null;
  actualRecipientPhone?: string | null;
  /** Ảnh bằng chứng tại mốc hành trình (Task 09); mốc cũ không có ảnh trả mảng rỗng. */
  photos?: ILogAttachment[];
}

/** Ngoại lệ giao ngựa khi chưa trả đủ: quản lý duyệt (APPROVED), rồi điều phối mở cho tài xế (OPENED). */
export interface IDeliveryException {
  reason: string;
  dueAt: string | null;
  status: 'APPROVED' | 'OPENED';
  approvedByName: string;
  approvedAt: string;
  openedByName: string | null;
  openedAt: string | null;
}

/** Tình trạng được giao ngựa của đơn. Không có số tiền vì điều phối và tổ lái không được xem. */
export interface IDeliveryClearance {
  orderId: string;
  /** Đơn có báo giá đã duyệt và đã trả đủ, hoặc đơn cũ không có báo giá */
  fullyPaid: boolean;
  /** Tài xế được xác nhận đã giao */
  cleared: boolean;
  exception: IDeliveryException | null;
}

/** Check-in điểm nghỉ giữa đường (leg_waypoint_checkins) của chuyến theo lộ trình mới. */
export interface IWaypointCheckin {
  id?: string;
  waypointId: string;
  label: string;
  occurredAt: string; // ISO UTC
  recordedByName: string;
  /** BORDER: điểm cửa khẩu; ARRIVED = xe đang ở cửa khẩu, CLEARED = đã qua cửa khẩu. Thiếu ở dữ liệu cũ = điểm nghỉ. */
  kind?: 'REST_STOP' | 'BORDER';
  borderStage?: 'ARRIVED' | 'CLEARED' | null;
  /** Ảnh bằng chứng check-in điểm nghỉ (Task 09); bản ghi cũ không có ảnh trả mảng rỗng. */
  photos?: ILogAttachment[];
}

// ─── Leg with operational data (legs + leg_milestones) ───────────────────────

export interface ILegTracking {
  id: string;
  seqNo: number;
  fromLocationId: string;
  fromLocationName: string;
  toLocationId: string;
  toLocationName: string;
  /** locations.location_type của điểm đến; BORDER yêu cầu mốc CUSTOMS_CLEARED */
  toLocationType: string;
  vehicleId: string | null;
  vehicleCode: string | null;
  plannedDepartureAt: string;
  plannedArrivalAt: string;
  status: LegStatus;
  actualDepartureAt: string | null;
  actualArrivalAt: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
  milestones: ILegMilestone[];
  /** Điểm nghỉ giữa đường đã check-in, theo thứ tự thời gian */
  waypointCheckins: IWaypointCheckin[];
}

// ─── Horse log entry (horse_logs) ─────────────────────────────────────────────

export interface IHorseLog {
  id: string;
  horseId: string;
  horseName: string;
  legId: string;
  conditionStatus: HorseConditionStatus;
  note: string | null;
  loggedAt: string; // ISO UTC
  createdBy: string; // userId
  createdByName: string;
  /** Vai trò trong chuyến của người ghi (DRIVER/ESCORT); null nếu không còn được phân công. */
  createdByCrewRole: CrewRole | null;
  correctsLogId: string | null; // if this entry corrects an earlier one
  // Báo cáo sức khỏe (gap-analysis-escort.md). Nhật ký cũ: null / false.
  bodyTempC: number | null;
  heartRateBpm: number | null;
  appetite: HorseAppetite | null;
  /** Ghi chú gửi khách (tách khỏi `note` nội bộ) */
  customerNote: string | null;
  /** null = nhật ký cũ, không phải báo cáo */
  reportStatus: HorseReportStatus | null;
  sendToCustomer: boolean;
  sentAt: string | null;
  customerViewedAt: string | null;
  attachments: ILogAttachment[];
}

/** Ảnh của báo cáo sức khỏe khách xem được (tải qua GET /tracking/attachments/:id) */
export interface IHorseReportPhoto {
  id: string;
  caption: string | null;
  fileType: 'PDF' | 'JPG' | 'PNG';
}

/** Báo cáo sức khỏe ngựa đã gửi cho khách: GET /tracking/orders/:orderId/horse-reports (chỉ bản mới nhất của chuỗi đính chính) */
export interface IHorseReport {
  id: string;
  horseId: string;
  horseName: string;
  conditionStatus: HorseConditionStatus;
  bodyTempC: number | null;
  heartRateBpm: number | null;
  appetite: HorseAppetite | null;
  customerNote: string | null;
  photos: IHorseReportPhoto[];
  loggedAt: string;
  sentAt: string;
  /** null = khách chưa mở chi tiết */
  viewedAt: string | null;
  escortName: string;
}

/** Trường gửi lên khi hộ tống tạo / sửa báo cáo sức khỏe (multipart: ảnh ở field `photos`) */
export interface IHorseReportInput {
  horseId: string;
  conditionStatus: HorseConditionStatus;
  loggedAt: string;
  note?: string | null;
  customerNote?: string | null;
  bodyTempC?: number | null;
  heartRateBpm?: number | null;
  appetite?: HorseAppetite | null;
  /** Nhãn theo thứ tự ảnh */
  captions?: string[];
  reportStatus: HorseReportStatus;
  sendToCustomer?: boolean;
  correctsLogId?: string | null;
}

// ─── Care activity (horse_care_activities) ───────────────────────────────────

export interface ICareActivity {
  id: string;
  tripId: string;
  legId: string | null;
  /** null = cả đoàn (chỉ nghỉ chân) */
  horseId: string | null;
  horseName: string | null;
  activityType: CareActivityType;
  /** Khẩu phần (cho ăn) */
  feedDescription: string | null;
  /** Lượng nước, lít (uống nước) */
  amountLiters: number | null;
  /** Số phút (nghỉ chân) */
  durationMinutes: number | null;
  note: string | null;
  performedAt: string; // ISO UTC
  createdBy: string;
  createdByName: string;
  createdAt: string;
  correctsActivityId: string | null;
  /** Ảnh hộ tống gửi kèm (khách xem được) */
  photos: ILogAttachment[];
}

export interface ILogAttachment {
  id: string;
  originalName: string;
  fileType: 'PDF' | 'JPG' | 'PNG';
  sizeBytes: number;
  uploadedAt: string;
  /** Nhãn ảnh, ví dụ "Lốp sau"; null với ảnh cũ */
  caption: string | null;
}

// ─── Incident (incidents + attachments) ──────────────────────────────────────

/** Một lần điều phối viên phản hồi sự cố (incident_responses): hướng xử lý (kèm thời gian chờ) hoặc báo đã xử lý xong. */
export interface IIncidentResponse {
  id: string;
  kind: 'RESPONSE' | 'RESOLVED';
  note: string;
  /** Thời gian chờ dự kiến (phút) */
  waitMinutes: number | null;
  /** sentAt + waitMinutes; null khi không hẹn giờ */
  expectedAt: string | null;
  sentByName: string;
  sentAt: string;
}

export interface IIncident {
  id: string;
  tripId: string;
  legId: string | null;
  horseId: string | null;
  horseName: string | null;
  incidentType: IncidentType;
  description: string;
  urgency: IncidentUrgency;
  /** Các trường dưới đây null với sự cố báo trước khi có màn D2 */
  severity: IncidentSeverity | null;
  /** Mã trong INCIDENT_SUB_TYPES[incidentType] */
  subType: string | null;
  damageTarget: DamageTarget | null;
  latitude: number | null;
  longitude: number | null;
  locationText: string | null;
  status: IncidentStatus;
  reportedBy: string;
  reportedByName: string;
  reportedAt: string;
  receivedBy: string | null;
  handlingNote: string | null;
  closedAt: string | null;
  attachments: ILogAttachment[];
  /** Lịch sử xử lý, cũ trước */
  responses: IIncidentResponse[];
}

/** Sự cố trong trang "Xử lý sự cố" của điều phối viên (GET /tracking/incidents). */
export interface ICoordinatorIncident extends IIncident {
  orderId: string;
  orderCode: string;
  /** "Điểm gửi → Điểm nhận" */
  routeLabel: string;
  /** Vai trò của người báo trong chuyến */
  reporterRole: 'DRIVER' | 'ESCORT' | null;
}

// ─── Alert (alerts) ───────────────────────────────────────────────────────────

export interface IAlert {
  id: string;
  tripId: string;
  alertType: AlertType;
  content: string;
  sentBy: string;
  sentByName: string;
  sentAt: string;
  /**
   * Thông báo IN_APP (`TRIP_ALERT`) tương ứng của CHÍNH người gọi, ghép MỘT-MỘT theo thứ tự (cùng chuyến + người nhận + nội dung: cảnh báo thứ k ↔ thông báo thứ k); null khi không có
   * (người gọi không nhận thông báo, hoặc cảnh báo cũ trước khi có thông báo). Toast chỉ hiện cho cảnh báo có thông báo chưa đọc.
   */
  notificationId: string | null;
  notificationRead: boolean | null;
}

// ─── Trip tracking summary (trips + legs for Driver view) ─────────────────────

export interface IDriverTripSummary {
  id: string;               // tripId
  orderId: string;
  orderCode: string;
  orderStatus: OrderStatus;
  planStatus: PlanStatus;
  plannedDepartureAt: string | null;
  plannedArrivalAt: string | null;
  crewRole: CrewRole;       // DRIVER or ESCORT (this user's role in the assignment)
  legs: ILegTracking[];
  /** Đã đủ điều kiện xác nhận giao ngựa (đã trả đủ hoặc đã mở ngoại lệ) */
  paymentCleared: boolean;
  /** Lý do khi điều phối đã mở ngoại lệ giao ngựa */
  deliveryExceptionReason: string | null;
}

// ─── Trip detail (GET /tracking/trips/:id) ───────────────────────────────────

/** Tổng hợp hoạt động chăm sóc trong khoảng from/to (hoặc toàn bộ danh sách khi không có khoảng). */
export interface ICareSummary {
  waterLiters: number;
  /** Số lần cho ăn */
  meals: number;
  /** Số lần nghỉ chân */
  rests: number;
  restMinutes: number;
  /** Lần cho ăn gần nhất của từng ngựa (ISO UTC) trên toàn chuyến (không phụ thuộc from/to) */
  lastFeedAtByHorse: Record<string, string>;
}

export interface ICareActivityList {
  /** Mới nhất trước; bản gốc đã bị đính chính được ẩn (chỉ trả bản mới nhất) */
  activities: ICareActivity[];
  summary: ICareSummary;
}

export interface ICareActivityCreateInput {
  activityType: CareActivityType;
  /** Bắt buộc với FEED/WATER; null = cả đoàn (chỉ REST) */
  horseId?: string | null;
  feedDescription?: string | null; // FEED, 1–200 ký tự
  amountLiters?: number | null; // WATER, 0.1–200 (1 chữ số thập phân)
  durationMinutes?: number | null; // REST, 1–720
  note?: string | null; // tối đa 255
  performedAt: string; // ISO UTC
  /** Đính chính một bản ghi: cùng chuyến, cùng ngựa, cùng loại */
  correctsActivityId?: string | null;
}

export interface ITripHorse {
  id: string;
  name: string;
  passportNo: string;
  orderStatus: string;
  breed: string | null;
  /** yyyy-MM-dd */
  birthDate: string | null;
}

/** `phone` là null khi người dùng chưa khai báo, hoặc khi người gọi là Specialist (ẩn SĐT nội bộ). */
export interface ITripCrewMember {
  userId: string;
  name: string;
  phone: string | null;
  role: CrewRole;
}

export interface ITripContact {
  name: string;
  phone: string | null;
}

export interface ITripVehicle {
  id: string;
  /** vehicles.license_plate */
  code: string;
  /** vehicles.vehicle_type: LIGHT | MEDIUM | HEAVY */
  type: string;
  capacityStalls: number;
}

export interface IDriverTripDetail {
  id: string;               // tripId
  orderId: string;
  orderCode: string;
  orderStatus: OrderStatus;
  planStatus: PlanStatus;
  plannedDepartureAt: string | null;
  plannedArrivalAt: string | null;
  /** Chỉ có khi người gọi là Driver/Escort được phân công */
  crewRole?: CrewRole;
  /** Tài xế trước, hộ tống sau */
  crew: ITripCrewMember[];
  customer: { name: string };
  /** null khi đơn chưa có cả tên lẫn SĐT người nhận */
  recipient: ITripContact | null;
  /** Người lập kế hoạch chuyến (trips.planned_by) */
  coordinator: ITripContact | null;
  /** Số cứu hộ 24/7 (system_parameters.HOTLINE); null khi chưa cấu hình */
  emergencyHotline: string | null;
  /** Các xe khác nhau dùng trong các chặng, theo thứ tự chặng đầu tiên dùng xe */
  vehicles: ITripVehicle[];
  horses: ITripHorse[];
  legs: ILegTracking[];
  /** Đã đủ điều kiện xác nhận giao ngựa (đã trả đủ hoặc đã mở ngoại lệ) */
  paymentCleared: boolean;
  /** Lý do khi điều phối đã mở ngoại lệ giao ngựa */
  deliveryExceptionReason: string | null;
  /** B13: thông tin thông quan của chuyến quốc tế; null với chuyến trong nước */
  customs?: ICustomsInfo | null;
}

/** B13: số tờ khai hải quan, giấy phép nhập khẩu, cửa khẩu dự kiến (null khi chưa có) */
export interface ICustomsInfo {
  customsCode: string | null;
  importPermit: string | null;
  border: string | null;
}

// ─── Timeline (Customer-facing and internal) ──────────────────────────────────

export interface ITimelineMilestone {
  milestoneType: MilestoneType;
  occurredAt: string;
  recordedByName: string;
  photos?: ILogAttachment[];
}

/** Một chặng như Customer nhìn thấy: chỉ tiến độ, không có dữ liệu nội bộ. */
export interface ITimelineLeg {
  seqNo: number;
  fromLocationName: string;
  toLocationName: string;
  plannedDepartureAt: string;
  plannedArrivalAt: string;
  status: LegStatus;
  actualDepartureAt: string | null;
  actualArrivalAt: string | null;
  milestones: ITimelineMilestone[];
  /** Điểm nghỉ giữa đường tài xế đã tới */
  waypointCheckins: IWaypointCheckin[];
  /** Most recent milestone reached, if any */
  latestMilestone: MilestoneType | null;
  latestMilestoneAt: string | null;
  /** Người và thời điểm cập nhật gần nhất của chặng (FR-TRK-08) */
  lastUpdatedByName: string | null;
  lastUpdatedAt: string | null;
  /** Chặng chưa COMPLETED nhưng đã quá giờ đến dự kiến */
  isOverdue: boolean;
}

export interface IOrderTimeline {
  orderId: string;
  orderCode: string;
  orderStatus: OrderStatus;
  plannedDepartureAt: string | null;
  plannedArrivalAt: string | null;
  /** Cập nhật gần nhất của cả hành trình; null khi chưa có cập nhật nào */
  lastUpdatedAt: string | null;
  lastUpdatedByName: string | null;
  /** Rỗng cho đến khi kế hoạch chuyến được duyệt */
  legs: ITimelineLeg[];
}

export interface ITripTimelineLeg extends ILegTracking {
  isOverdue: boolean;
}

export interface ITripTimeline {
  tripId: string;
  orderId: string;
  orderCode: string;
  orderStatus: OrderStatus;
  planStatus: PlanStatus;
  plannedDepartureAt: string | null;
  plannedArrivalAt: string | null;
  lastUpdatedAt: string | null;
  lastUpdatedByName: string | null;
  legs: ITripTimelineLeg[];
  horseLogs: IHorseLog[];
  /** Rỗng với Specialist (không được xem sự cố) */
  incidents: IIncident[];
  alerts: IAlert[];
}

// ─── Operations dashboard (Manager / Coordinator) ─────────────────────────────

export interface IActiveTripItem {
  tripId: string;
  orderId: string;
  orderCode: string;
  orderStatus: OrderStatus;
  customerName: string;
  plannedDepartureAt: string | null;
  plannedArrivalAt: string | null;
  legCount: number;
  completedLegs: number;
  /** Chặng đang chạy (hoặc chặng kế tiếp nếu chưa chặng nào chạy); null khi mọi chặng đã COMPLETED */
  currentLeg: { seqNo: number; fromLocationName: string; toLocationName: string; status: LegStatus } | null;
  openIncidents: number;
  highUrgencyOpenIncidents: number;
  isOverdue: boolean;
  lastUpdatedAt: string | null;
  lastUpdatedByName: string | null;
}

export interface IActiveTrips {
  summary: {
    /** Số chuyến có Order IN_TRANSIT */
    inTransit: number;
    /** Tổng sự cố chưa đóng */
    openIncidents: number;
    /** Số chuyến IN_TRANSIT có chặng quá giờ đến dự kiến mà chưa hoàn thành */
    overdueTrips: number;
  };
  items: IActiveTripItem[];
}

// ─── Milestone write request (from Driver) ────────────────────────────────────

export interface IMilestoneCreateInput {
  milestoneType: MilestoneType;
  occurredAt: string; // ISO UTC, must not be in the future
}

// ─── Horse log write request (from Driver) ────────────────────────────────────

export interface IHorseLogCreateInput {
  horseId: string;
  conditionStatus: HorseConditionStatus;
  note?: string;
  loggedAt: string; // ISO UTC
  correctsLogId?: string; // if correcting a previous entry
}

// ─── Incident write request (from Driver) ─────────────────────────────────────

export interface IIncidentCreateInput {
  incidentType: IncidentType;
  description: string;
  legId?: string;
  horseId?: string;
  severity: IncidentSeverity;
  /** Mã trong INCIDENT_SUB_TYPES[incidentType] */
  subType?: string;
  /** Bắt buộc, trừ sự cố giao ngựa (DELIVERY_ISSUE) */
  damageTarget?: DamageTarget | null;
  /** Gửi cả hai hoặc không gửi */
  latitude?: number;
  longitude?: number;
  locationText?: string;
  /** Nhãn ảnh, cùng thứ tự với `photos` (multipart: lặp field `captions`) */
  captions?: string[];
}

// ─── Incident patch request (from Coordinator) ───────────────────────────────

export interface IIncidentPatchInput {
  status: IncidentStatus.ACKNOWLEDGED | IncidentStatus.CLOSED;
  handlingNote?: string; // required when closing (CLOSED)
}

// ─── Leg correction request (from Coordinator) ───────────────────────────────

export interface ILegCorrectInput {
  /** New target status — must be a valid operational status */
  status: LegStatus;
  /** Mandatory justification for the correction (1–255 chars) */
  reason: string;
  /** Thời điểm dùng để điền mốc/giờ thực tế còn thiếu khi hiệu chỉnh (mặc định: hiện tại) */
  occurredAt?: string;
}

export interface ILegCompleteInput {
  /** Thời điểm hoàn tất chặng trung gian (ISO UTC) */
  occurredAt: string;
}

// ─── Alert write request (from Coordinator) ──────────────────────────────────

export interface IAlertCreateInput {
  alertType: AlertType;
  content: string; // 1–500 chars
}

