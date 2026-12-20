import {
  CARE_ACTIVITY_LABEL, CareActivityType, CrewRole, Role, HorseReportStatus, HORSE_CONDITION_META, HORSE_REPORT_PHOTO_REQUIRED_STATUSES, HORSE_REPORT_MAX_PHOTOS, PHOTO_REQUIRED,
  DRIVER_CHECKIN_MIN_PHOTOS, DRIVER_CHECKIN_MAX_PHOTOS,
  getEarliestAllowedPickupAt, normalizePickupTimeSlot,
  type HorseConditionStatus, type IHorseReport, type IDeliveryClearance,
} from '@my-project/shared';
import { User } from '../users/users.model';
import { customsOf, isInternational } from '../orders/order-customs';
import { TrackingRepository } from './tracking.repository';
import {
  legIdSchema,
  buildMilestoneSchema,
  buildCompleteLegSchema,
  buildWaypointCheckinSchema,
  waypointIdSchema,
  correctLegSchema,
  createHorseLogSchema,
  updateHorseReportSchema,
  sendHorseReportSchema,
  buildCareActivitySchema,
  careRangeSchema,
  createIncidentSchema,
  patchIncidentSchema,
  incidentScopeSchema,
  createAlertSchema,
  positionsBatchSchema,
  trackQuerySchema,
  approveDeliveryExceptionSchema,
} from './tracking.validation';
import { Upload, fileType, saveFile, saveFiles, removeFile, loadFile } from '../documents/file-storage';
import { parse } from '../../shared/utils/validation.util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpError,
  NotFoundException,
  PaymentRequiredException,
} from '../../shared/core/error.response';
import {
  LegStatus,
  MilestoneType,
  OrderStatus,
  PlanStatus,
  IncidentType,
  IncidentUrgency,
  IncidentStatus,
  IncidentSeverity,
  AlertType,
  IHorseLog,
  ICareActivity,
  ICareActivityList,
  ICareSummary,
  IIncident,
  IAlert,
  ILogAttachment,
  IOrderTimeline,
  ICoordinatorIncident,
  IIncidentResponse,
  IWaypointCheckin,
  ICustomsInfo,
  ITimelineLeg,
  ITripTimeline,
  IActiveTrips,
  IActiveTripItem,
  IDriverTripSummary,
  ILegMilestone,
  ILegTracking,
  ITripMap,
  ITripPositionBatchResult,
  ITripTrackPoint,
} from '@my-project/shared';
import { TrackingTripDetail, LegDetailRow, MilestoneRow, WaypointCheckinRow, AttachmentRow } from './tracking.dto';
import { buildTripMap, checkpointProgress, isLegOverdue, legEnds, toLatestPosition } from './trackmap.build';
import { Logger } from '../../shared/utils/logger.util';
import { socketService } from '../../shared/socket/socket.service';
import { RoutesProvider, type ResolvedRoute } from './trackmap.routes-provider';
import { modeForVehicle, type LngLat } from './trackmap.geo';

const groupAttachments = (rows: AttachmentRow[], keyOf: (row: AttachmentRow) => string | null | undefined): Map<string, ILogAttachment[]> => {
  const map = new Map<string, ILogAttachment[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const list = map.get(key) ?? [];
    list.push(toAttachment(row));
    map.set(key, list);
  }
  return map;
};

const waypointCheckinView = (c: WaypointCheckinRow, photosByCheckin?: Map<string, ILogAttachment[]>): IWaypointCheckin => ({
  ...(c.id ? { id: c.id } : {}),
  waypointId: c.waypointId, label: c.label, occurredAt: c.occurredAt.toISOString(), recordedByName: c.recordedByName,
  kind: c.kind === 'BORDER' ? 'BORDER' : 'REST_STOP', borderStage: c.borderStage ?? null,
  photos: (c.id && photosByCheckin?.get(c.id)) || [],
});

/** Tổ lái chỉ thấy lý do khi ngoại lệ đã mở và đơn vẫn còn nợ. */
const exceptionReason = (clearance: IDeliveryClearance) =>
  !clearance.fullyPaid && clearance.exception?.status === 'OPENED' ? clearance.exception.reason : null;

function mapLegWithMilestones(
  leg: LegDetailRow,
  milestones: MilestoneRow[],
  checkins: WaypointCheckinRow[] = [],
  photosByMilestone?: Map<string, ILogAttachment[]>,
  photosByCheckin?: Map<string, ILogAttachment[]>,
): ILegTracking {
  const legMilestones: ILegMilestone[] = milestones
    .filter(m => m.legId === leg.id)
    .map(m => ({
      id: m.id,
      legId: m.legId,
      milestoneType: m.milestoneType,
      occurredAt: m.occurredAt.toISOString(),
      recordedBy: m.recordedBy,
      recordedByName: m.recordedByName,
      ...(m.actualRecipientName ? { actualRecipientName: m.actualRecipientName, actualRecipientPhone: m.actualRecipientPhone } : {}),
      photos: photosByMilestone?.get(m.id) ?? [],
    }));

  return {
    id: leg.id,
    seqNo: leg.seqNo,
    fromLocationId: leg.fromLocationId,
    fromLocationName: leg.fromLocationName,
    toLocationId: leg.toLocationId,
    toLocationName: leg.toLocationName,
    toLocationType: leg.toLocationType,
    vehicleId: leg.vehicleId,
    vehicleCode: leg.vehicleCode,
    plannedDepartureAt: leg.plannedDepartureAt.toISOString(),
    plannedArrivalAt: leg.plannedArrivalAt.toISOString(),
    status: leg.status,
    actualDepartureAt: leg.actualDepartureAt ? leg.actualDepartureAt.toISOString() : null,
    actualArrivalAt: leg.actualArrivalAt ? leg.actualArrivalAt.toISOString() : null,
    updatedAt: leg.updatedAt ? leg.updatedAt.toISOString() : null,
    updatedByName: leg.updatedByName,
    milestones: legMilestones,
    waypointCheckins: checkins.filter(c => c.legId === leg.id).map(c => waypointCheckinView(c, photosByCheckin)),
  };
}

/** Task 09: các mốc bắt buộc tài xế cung cấp 1–5 ảnh bằng chứng. */
function milestoneRequiresPhotos(milestoneType: MilestoneType, isFirstLeg: boolean, isLastLeg: boolean, toLocationType: string): boolean {
  if (milestoneType === MilestoneType.DEPARTED && isFirstLeg) return true;
  if (milestoneType === MilestoneType.DELIVERED && isLastLeg) return true;
  if (milestoneType === MilestoneType.ARRIVED_AT_STOP && !isLastLeg && (toLocationType === 'REST_STOP' || toLocationType === 'BORDER')) return true;
  if (milestoneType === MilestoneType.CUSTOMS_CLEARED && toLocationType === 'BORDER') return true;
  return false;
}

type StoredFile = Awaited<ReturnType<typeof saveFile>>;

const INCIDENT_LABELS: Record<IncidentType, string> = {
  [IncidentType.VEHICLE_BREAKDOWN]: 'hỏng xe',
  [IncidentType.LONG_TRAFFIC_JAM]: 'kẹt xe kéo dài',
  [IncidentType.HORSE_MEDICAL]: 'y tế ngựa',
  [IncidentType.DELIVERY_ISSUE]: 'giao ngựa',
};
/** Chăm sóc diễn ra liên tục: gộp tối đa một thông báo mỗi 30 phút cho mỗi đơn (kế hoạch 14). */
const CARE_NOTICE_GAP_MINUTES = 30;
const UNPAID_MESSAGE = 'Khách chưa thanh toán đủ nên chưa xác nhận giao được. Chờ khách thanh toán hoặc báo điều phối.';
const ALERT_LABELS: Record<AlertType, string> = {
  [AlertType.TRAFFIC]: 'giao thông',
  [AlertType.WEATHER]: 'thời tiết',
  [AlertType.BORDER]: 'cửa khẩu',
};

const isDuplicateKey = (error: unknown) => {
  const e = error as { code?: string; driverError?: { code?: string } };
  return (e.driverError?.code ?? e.code) === 'ER_DUP_ENTRY';
};

/** Form multipart gửi ô trống dưới dạng chuỗi rỗng: coi như không gửi trường đó. */
function normalizeForm(body: unknown) {
  if (!body || typeof body !== 'object') return body;
  return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== ''));
}

/** Ảnh hiện trường: chỉ JPG/PNG (kiểm tra magic bytes), tối đa 5MB mỗi ảnh. */
/** Form multipart (có ảnh) gửi mọi trường dạng chuỗi: bỏ ô rỗng và đổi lại số cho lượng nước / phút nghỉ. */
function careFormBody(body: unknown) {
  const form = normalizeForm(body);
  if (!form || typeof form !== 'object') return form;
  const result: Record<string, unknown> = { ...form };
  for (const field of ['amountLiters', 'durationMinutes']) {
    if (typeof result[field] === 'string') result[field] = Number(result[field]);
  }
  return result;
}

const hhmmVN = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' });

function toIncidentResponse(row: import('./tracking.dto').IncidentResponseRow): IIncidentResponse {
  const waitMinutes = row.waitMinutes === null || row.waitMinutes === undefined ? null : Number(row.waitMinutes);
  return {
    id: row.id, kind: row.kind, note: row.note, waitMinutes,
    expectedAt: waitMinutes ? new Date(row.sentAt.getTime() + waitMinutes * 60_000).toISOString() : null,
    sentByName: row.sentByName, sentAt: row.sentAt.toISOString(),
  };
}

function assertPhotos(files: Upload[]) {
  for (const file of files) {
    if (fileType(file) === 'PDF') throw new BadRequestException('Ảnh đính kèm chỉ nhận JPG hoặc PNG.');
  }
}

function toAttachment(row: { id: string; originalName: string; fileType: 'PDF' | 'JPG' | 'PNG'; sizeBytes: number; uploadedAt: Date; caption?: string | null }): ILogAttachment {
  return {
    id: row.id,
    originalName: row.originalName,
    fileType: row.fileType,
    sizeBytes: Number(row.sizeBytes),
    uploadedAt: row.uploadedAt.toISOString(),
    caption: row.caption ?? null,
  };
}

const ACTIVE_TRIPS_LIMIT = 200;

/** Cập nhật gần nhất (FR-TRK-08): lấy theo chặng có `updated_at` mới nhất. */
function latestUpdate(legs: { updatedAt: Date | null; updatedByName: string | null }[]): { at: string | null; byName: string | null } {
  let latest: { updatedAt: Date; updatedByName: string | null } | null = null;
  for (const leg of legs) {
    if (leg.updatedAt && (!latest || leg.updatedAt > latest.updatedAt)) latest = { updatedAt: leg.updatedAt, updatedByName: leg.updatedByName };
  }
  return { at: latest ? latest.updatedAt.toISOString() : null, byName: latest ? latest.updatedByName : null };
}

/** B13: tài xế mang theo số tờ khai, giấy phép nhập khẩu khi qua cửa khẩu; chuyến trong nước thì không có. */
function customsView(contacts: { originCountry: string | null; destinationCountry: string | null; bookingDetails: unknown } | undefined): ICustomsInfo | null {
  if (!contacts || !isInternational(contacts.originCountry, contacts.destinationCountry)) return null;
  const info = customsOf(contacts.bookingDetails);
  return { customsCode: info.customsCode || null, importPermit: info.importPermit || null, border: info.border || null };
}

function assertNotBefore(occurredAt: string, previous: Date | null | undefined, label: string) {
  if (previous && Date.parse(occurredAt) < previous.getTime()) {
    throw new BadRequestException(`Thời điểm không được sớm hơn mốc ${label} đã ghi nhận (${previous.toISOString()}).`);
  }
}

const LEG_STATUS_RANK: Record<LegStatus, number> = {
  [LegStatus.NOT_STARTED]: 0,
  [LegStatus.MOVING]: 1,
  [LegStatus.AT_STOP]: 2,
  [LegStatus.COMPLETED]: 3,
};

/** Mốc bắt buộc phải tồn tại để một chặng ở trạng thái `status` là nhất quán. */
function milestonesRequired(status: LegStatus, isBorder: boolean, isLast: boolean): MilestoneType[] {
  const rank = LEG_STATUS_RANK[status];
  const required: MilestoneType[] = [];
  if (rank >= 1) required.push(MilestoneType.DEPARTED);
  if (rank >= 2) required.push(MilestoneType.ARRIVED_AT_STOP);
  if (rank >= 3) {
    if (isBorder) required.push(MilestoneType.CUSTOMS_CLEARED);
    if (isLast) required.push(MilestoneType.DELIVERED);
  }
  return required;
}

const MAX_TRACK_POINTS = 500;
const RETENTION_INTERVAL_MS = 60 * 60_000;
const RETENTION_BATCH = 5_000;
const retentionLogger = new Logger('TrackPositions');
/** TRACK_POSITION_RETENTION_DAYS (đã kiểm 1..365 lúc khởi động); thiếu thì 30. */
function retentionDays() {
  const days = Number(process.env.TRACK_POSITION_RETENTION_DAYS);
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : 30;
}

type HorseLogContext = NonNullable<Awaited<ReturnType<TrackingRepository['findHorseLog']>>>;

/** Việc phải phát SAU khi transaction gửi báo cáo đã commit (socket lỗi không làm hỏng request). */
interface ReportOutbox {
  customer?: { userId: string; notificationId: string; content: string; createdAt: string; payload: Record<string, unknown> };
  alert?: { userId: string; notificationId: string; content: string; createdAt: string };
}

/** Cổng phát sự kiện realtime tới phòng riêng của người dùng; mặc định là socket dùng chung (no-op khi socket chưa gắn, như trong unit test). */
export interface TrackingRealtime {
  emitToUsers(userIds: string[], event: string, payload: unknown): void;
}
/** Ghi mốc / hoàn thành chặng / gửi GPS chỉ dành cho crew có vai trò DRIVER trong chuyến (trip_assignments.role). */
const DRIVER_ONLY = 'Chỉ tài xế của chuyến mới được ghi mốc/gửi vị trí.';
const realtimeLogger = new Logger('TrackingRealtime');

export class TrackingService {
  private readonly routes: RoutesProvider;
  private retentionTimer?: NodeJS.Timeout;
  private retentionRun?: Promise<number>;

  constructor(
    private readonly repository: TrackingRepository,
    routes?: RoutesProvider,
    private readonly realtime: TrackingRealtime = socketService,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.routes = routes ?? new RoutesProvider(repository);
  }

  /** Chạy SAU khi transaction đã commit; lỗi socket/DB ở đây chỉ được log, không làm hỏng request. */
  private async publish(label: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (error) {
      realtimeLogger.warn('realtime_emit_failed', { label, error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** Đẩy `notification:new` cho từng người vừa nhận thông báo IN_APP của sự kiện chuyến. */
  private async emitNewNotifications(userIds: string[], eventType: string, tripId: string) {
    const rows = await this.repository.findLatestTripNotifications(userIds, eventType, tripId);
    for (const row of rows) {
      this.realtime.emitToUsers([row.recipientId], 'notification:new', { id: row.id, content: row.content, createdAt: row.createdAt.toISOString(), eventType });
    }
  }

  /**
   * Dọn file mới lưu của request khi transaction chưa commit thành công.
   * - Lỗi nghiệp vụ (HttpError): transaction chắc chắn rollback -> xóa ngay.
   * - Lỗi kết nối / không xác định kết quả commit: kiểm tra DB trước; nếu đã commit hoặc không xác minh được -> giữ file & ghi log cảnh báo.
   * Không bao giờ che mất lỗi gốc.
   */
  private async cleanupUncommittedFiles(saved: StoredFile[], error: unknown): Promise<void> {
    if (!saved.length) return;
    if (!(error instanceof HttpError) && this.repository.hasStoredAttachmentKeys) {
      try {
        const persisted = await this.repository.hasStoredAttachmentKeys(saved.map(file => file.key));
        if (persisted) {
          realtimeLogger.warn('checkin_photo_cleanup_skipped_committed', { count: saved.length });
          return;
        }
      } catch (verifyError) {
        realtimeLogger.warn('checkin_photo_cleanup_skipped_unverified', {
          count: saved.length,
          error: verifyError instanceof Error ? verifyError.message : String(verifyError),
        });
        return;
      }
    }
    await Promise.all(saved.map(file => removeFile(file.key)));
  }

  /** Tải ảnh bằng chứng gắn vào mốc hành trình và điểm check-in (mốc cũ không có ảnh trả map rỗng). */
  private async loadJourneyPhotoMaps(milestones: MilestoneRow[], checkins: WaypointCheckinRow[]) {
    const milestoneIds = milestones.map(m => m.id);
    const checkinIds = checkins.map(c => c.id).filter((id): id is string => Boolean(id));
    const [milestoneRows, checkinRows] = await Promise.all([
      milestoneIds.length && this.repository.getMilestoneAttachments ? this.repository.getMilestoneAttachments(milestoneIds) : Promise.resolve([]),
      checkinIds.length && this.repository.getWaypointCheckinAttachments ? this.repository.getWaypointCheckinAttachments(checkinIds) : Promise.resolve([]),
    ]);
    return {
      photosByMilestone: groupAttachments(milestoneRows, row => row.legMilestoneId),
      photosByCheckin: groupAttachments(checkinRows, row => row.waypointCheckinId),
    };
  }

  async getDriverTrips(account: User): Promise<IDriverTripSummary[]> {
    if (account.role !== Role.DRIVER_ESCORT) {
      throw new ForbiddenException('Chỉ tài xế / người hộ tống mới có danh sách chuyến được phân công.');
    }

    const tripRows = await this.repository.getDriverTrips(String(account.id));
    if (!tripRows.length) return [];

    const allLegs = await this.repository.getLegsForTrips(tripRows.map(t => t.id));
    const allMilestones = await this.repository.getLegMilestones(allLegs.map(l => l.id));
    const allCheckins = await this.repository.getWaypointCheckins(allLegs.map(l => l.id));
    const { photosByMilestone, photosByCheckin } = await this.loadJourneyPhotoMaps(allMilestones, allCheckins);
    const clearances = new Map(await Promise.all(
      tripRows.map(async trip => [trip.id, await this.repository.getDeliveryClearance(trip.orderId)] as const),
    ));
    const summaries: IDriverTripSummary[] = tripRows.map(trip => ({
      id: trip.id,
      orderId: trip.orderId,
      orderCode: trip.orderCode,
      orderStatus: trip.orderStatus,
      planStatus: trip.planStatus,
      plannedDepartureAt: trip.plannedDepartureAt ? trip.plannedDepartureAt.toISOString() : null,
      plannedArrivalAt: trip.plannedArrivalAt ? trip.plannedArrivalAt.toISOString() : null,
      crewRole: trip.crewRole,
      legs: allLegs.filter(l => l.tripId === trip.id).map(l => mapLegWithMilestones(l, allMilestones, allCheckins, photosByMilestone, photosByCheckin)),
      paymentCleared: clearances.get(trip.id)!.cleared,
      deliveryExceptionReason: exceptionReason(clearances.get(trip.id)!),
    }));

    return summaries;
  }

  async getTripDetail(account: User, rawTripId: string): Promise<TrackingTripDetail> {
    if (account.role === Role.CUSTOMER || account.role === Role.ADMIN) {
      throw new ForbiddenException('Vai trò của bạn không được xem chi tiết nội bộ của chuyến đi. Khách hàng xem tiến độ qua timeline của đơn.');
    }
    const tripId = parse(legIdSchema, rawTripId);
    const trip = await this.repository.findTrip(tripId);
    if (!trip) {
      throw new NotFoundException('Không tìm thấy chuyến đi.');
    }

    // Role-based access control (BR-SEC-01, BR-SEC-02, BR-SEC-03)
    let userCrewRole: import('@my-project/shared').CrewRole | undefined;
    if (account.role === Role.DRIVER_ESCORT) {
      const assignment = await this.repository.getDriverAssignment(tripId, String(account.id));
      if (!assignment) {
        throw new NotFoundException('Không tìm thấy chuyến đi hoặc bạn không được phân công chuyến này.');
      }
      userCrewRole = assignment.role;
    } else if (account.role === Role.COORDINATOR) {
      if (trip.plannedBy !== String(account.id)) {
        throw new NotFoundException('Không tìm thấy chuyến đi.');
      }
    }

    const [legs, horses, crew, contacts, vehicles, emergencyHotline, clearance] = await Promise.all([
      this.repository.getTripLegs(tripId),
      this.repository.getTripHorses(trip.orderId),
      this.repository.getTripCrew(tripId),
      this.repository.getTripContacts(tripId),
      this.repository.getTripVehicles(tripId),
      this.repository.getEmergencyHotline(),
      this.repository.getDeliveryClearance(trip.orderId),
    ]);

    const legIds = legs.map(l => l.id);
    const milestones = await this.repository.getLegMilestones(legIds);
    const checkins = await this.repository.getWaypointCheckins(legIds);
    const { photosByMilestone, photosByCheckin } = await this.loadJourneyPhotoMaps(milestones, checkins);
    // Specialist chỉ đọc chuyên môn: không thấy SĐT của tổ lái, điều phối viên và người nhận.
    const showPhone = account.role !== Role.SPECIALIST;
    const phone = (value: string | null | undefined) => (showPhone && value) || null;

    return {
      id: trip.id,
      orderId: trip.orderId,
      orderCode: trip.orderCode,
      orderStatus: trip.orderStatus,
      planStatus: trip.planStatus,
      plannedDepartureAt: trip.plannedDepartureAt ? trip.plannedDepartureAt.toISOString() : null,
      plannedArrivalAt: trip.plannedArrivalAt ? trip.plannedArrivalAt.toISOString() : null,
      crewRole: userCrewRole,
      crew: crew.map(c => ({ userId: c.userId, name: c.name, phone: phone(c.phone), role: c.role })),
      customer: { name: contacts?.customerName ?? '' },
      recipient: contacts?.recipientName || contacts?.recipientPhone
        ? { name: contacts.recipientName ?? '', phone: phone(contacts.recipientPhone) }
        : null,
      coordinator: contacts?.coordinatorName ? { name: contacts.coordinatorName, phone: phone(contacts.coordinatorPhone) } : null,
      vehicles: vehicles.map(v => ({ id: v.id, code: v.code, type: v.type, capacityStalls: Number(v.capacityStalls) })),
      emergencyHotline,
      horses,
      legs: legs
        .map(l => mapLegWithMilestones(l, milestones, checkins, photosByMilestone, photosByCheckin))
        .map(l => (showPhone ? l : { ...l, milestones: l.milestones.map(m => ({ ...m, actualRecipientPhone: null })) })),
      paymentCleared: clearance.cleared,
      deliveryExceptionReason: exceptionReason(clearance),
      customs: customsView(contacts),
    };
  }

  /** Quản lý và điều phối phụ trách chuyến xem tình trạng được giao. Không trả số tiền. */
  private async deliveryExceptionScope(account: User, rawOrderId: string, repo: TrackingRepository = this.repository) {
    const orderId = parse(legIdSchema, rawOrderId);
    const trip = await repo.findApprovedTripOfOrder(orderId);
    if (!trip) throw new NotFoundException('Đơn chưa có chuyến được duyệt.');
    if (account.role === Role.COORDINATOR && trip.plannedBy !== String(account.id)) {
      throw new NotFoundException('Đơn chưa có chuyến được duyệt.');
    }
    return { orderId, trip };
  }

  async getDeliveryClearance(account: User, rawOrderId: string): Promise<IDeliveryClearance> {
    const { orderId } = await this.deliveryExceptionScope(account, rawOrderId);
    return this.repository.getDeliveryClearance(orderId);
  }

  /** B5, B7: chỉ Quản lý được duyệt cho giao khi còn nợ. Duyệt xong tài xế vẫn bị chặn cho tới khi có người mở. */
  async approveDeliveryException(account: User, rawOrderId: string, body: unknown): Promise<IDeliveryClearance> {
    if (account.role !== Role.MANAGER) throw new ForbiddenException('Chỉ Quản lý được duyệt giao ngựa khi còn nợ.');
    const input = parse(approveDeliveryExceptionSchema, body);
    return this.repository.transaction(async repo => {
      const { orderId, trip } = await this.deliveryExceptionScope(account, rawOrderId, repo);
      if (![OrderStatus.READY, OrderStatus.IN_TRANSIT].includes(trip.orderStatus)) {
        throw new ConflictException('Chỉ duyệt ngoại lệ khi đơn đang chuẩn bị xuất phát hoặc đang vận chuyển.');
      }
      const current = await repo.getDeliveryClearance(orderId);
      if (current.fullyPaid) throw new ConflictException('Đơn đã thanh toán đủ, không cần ngoại lệ.');
      if (current.exception) throw new ConflictException('Đơn này đã có ngoại lệ giao ngựa.');
      await repo.insertDeliveryException(orderId, input.reason, input.dueAt ? new Date(input.dueAt) : null, String(account.id));
      await repo.audit(String(account.id), 'ORDER', orderId, 'DELIVERY_EXCEPTION_APPROVED', null, JSON.stringify({ reason: input.reason, dueAt: input.dueAt ?? null }), input.reason);
      await repo.notify(trip.plannedBy, 'DELIVERY_EXCEPTION_APPROVED', `Quản lý đã duyệt giao ngựa khi còn nợ cho đơn ${trip.orderCode}. Hãy mở cho tài xế khi sẵn sàng.`, 'TRIP', trip.id);
      return repo.getDeliveryClearance(orderId);
    });
  }

  /** Mở cho tài xế: chỉ sau khi Quản lý đã duyệt. Tài xế vẫn tự bấm giao nên giờ giao đúng thực tế. */
  async openDeliveryException(account: User, rawOrderId: string): Promise<IDeliveryClearance> {
    if (account.role !== Role.COORDINATOR && account.role !== Role.MANAGER) {
      throw new ForbiddenException('Chỉ Điều phối viên hoặc Quản lý được mở ngoại lệ giao ngựa.');
    }
    return this.repository.transaction(async repo => {
      const { orderId, trip } = await this.deliveryExceptionScope(account, rawOrderId, repo);
      if (!(await repo.openDeliveryException(orderId, String(account.id)))) {
        throw new ConflictException('Quản lý chưa duyệt, hoặc ngoại lệ đã được mở trước đó.');
      }
      await repo.audit(String(account.id), 'ORDER', orderId, 'DELIVERY_EXCEPTION_OPENED', null, JSON.stringify({ tripId: trip.id }), null);
      for (const userId of await repo.getTripCrewIds(trip.id)) {
        await repo.notify(userId, 'DELIVERY_EXCEPTION_OPENED', `Đơn ${trip.orderCode}: điều phối đã cho phép giao ngựa.`, 'TRIP', trip.id);
      }
      return repo.getDeliveryClearance(orderId);
    });
  }

  async recordMilestone(account: User, rawLegId: string, body: unknown, files: Upload[] = []): Promise<{
    milestoneId: string;
    legId: string;
    milestoneType: MilestoneType;
    legStatus: LegStatus;
    orderStatus: OrderStatus;
    photos: ILogAttachment[];
  }> {
    if (account.role !== Role.DRIVER_ESCORT) {
      throw new ForbiddenException('Chỉ tài xế / người hộ tống được phân công mới có quyền ghi nhận mốc hành trình.');
    }

    const legId = parse(legIdSchema, rawLegId);
    const input = parse(buildMilestoneSchema(await this.repository.getMaxRetroactiveMinutes()), normalizeForm(body));
    assertPhotos(files);
    if (files.length > DRIVER_CHECKIN_MAX_PHOTOS) {
      throw new BadRequestException(`Tối đa ${DRIVER_CHECKIN_MAX_PHOTOS} ảnh bằng chứng cho mỗi mốc hành trình.`);
    }

    const saved: StoredFile[] = [];
    let committed = false;
    try {
      if (files.length) saved.push(...(await saveFiles(files)));
      const result = await this.repository.transaction(async repo => {
        const leg = await repo.lockLegForUpdate(legId);
        if (!leg) {
          throw new NotFoundException('Không tìm thấy chặng.');
        }

        // Check assignment (BR-LEG-02)
        const assignment = await repo.getDriverAssignment(leg.tripId, String(account.id));
        if (!assignment) {
          throw new ForbiddenException('Bạn không được phân công chuyến này.');
        }
        if (assignment.role !== CrewRole.DRIVER) throw new ForbiddenException(DRIVER_ONLY);

        // Check duplicate milestone
        const duplicate = await repo.hasMilestone(legId, input.milestoneType);
        if (duplicate) {
          throw new ConflictException(`Mốc '${input.milestoneType}' đã được ghi nhận trước đó cho chặng này.`);
        }

        const allLegs = await repo.lockAllTripLegs(leg.tripId);
        const isFirstLeg = leg.seqNo === 1;
        const isLastLeg = leg.seqNo === allLegs.length;
        const assertMilestonePhotos = () => {
          const required = milestoneRequiresPhotos(input.milestoneType, isFirstLeg, isLastLeg, leg.toLocationType);
          if (required && saved.length < DRIVER_CHECKIN_MIN_PHOTOS) {
            throw new BadRequestException(`Cần tải lên từ ${DRIVER_CHECKIN_MIN_PHOTOS} đến ${DRIVER_CHECKIN_MAX_PHOTOS} ảnh bằng chứng cho mốc hành trình này.`);
          }
          if (!required && saved.length > 0) {
            throw new BadRequestException('Mốc hành trình này không nhận ảnh bằng chứng.');
          }
        };

      let nextLegStatus: LegStatus = leg.status;
      let nextOrderStatus: OrderStatus = leg.orderStatus;

      // Milestone state transition validation (BR-LEG-01)
      switch (input.milestoneType) {
        case MilestoneType.DEPARTED: {
          if (leg.status !== LegStatus.NOT_STARTED) {
            throw new ConflictException(`Chặng phải ở trạng thái Chưa bắt đầu (NOT_STARTED) để xuất phát. Hiện tại: ${leg.status}`);
          }

          if (leg.planStatus !== PlanStatus.APPROVED) {
            throw new ConflictException(`Kế hoạch chuyến phải được duyệt (APPROVED) trước khi xuất phát. Hiện tại: ${leg.planStatus}`);
          }

          if (isFirstLeg) {
            if (leg.orderStatus !== OrderStatus.READY) {
              throw new ConflictException(`Đơn hàng phải ở trạng thái Sẵn sàng (READY) để xuất phát. Hiện tại: ${leg.orderStatus}`);
            }
            const blockers = await repo.getDepartureBlockers(leg.tripId, leg.orderId);
            if (blockers.length) {
              // Error bodies no longer carry `blockers` (removed with manual READY); every reason is in the message.
              throw new ConflictException('Chuyến chưa đủ điều kiện xuất phát: ' + blockers.map(b => b.message).join(' '));
            }
            if (leg.desiredDepartureDate) {
              let rawPickup: unknown;
              if (leg.bookingDetails !== undefined && leg.bookingDetails !== null) {
                let parsed: unknown = leg.bookingDetails;
                if (typeof leg.bookingDetails === 'string') {
                  try { parsed = JSON.parse(leg.bookingDetails); } catch { parsed = null; }
                }
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                  rawPickup = (parsed as Record<string, unknown>).pickupTime;
                }
              }
              const hasNonEmptyPickup =
                rawPickup !== undefined &&
                rawPickup !== null &&
                !(typeof rawPickup === 'string' && rawPickup.trim() === '');
              if (hasNonEmptyPickup && !normalizePickupTimeSlot(rawPickup)) {
                throw new ConflictException('Khung giờ đón mong muốn trên đơn không hợp lệ, không thể xác minh thời điểm xuất phát.');
              }
              const earliest = getEarliestAllowedPickupAt(leg.desiredDepartureDate, hasNonEmptyPickup ? rawPickup : undefined);
              if (earliest) {
                const serverNowMs = this.now().getTime();
                const occurredMs = Date.parse(input.occurredAt);
                if (serverNowMs < earliest.getTime() || occurredMs < earliest.getTime()) {
                  throw new ConflictException('Chưa đến thời điểm bắt đầu khung giờ đón mong muốn của khách hàng. Không được khởi hành sớm hơn khung giờ mong muốn.');
                }
              }
            }
            assertMilestonePhotos();
            nextOrderStatus = OrderStatus.IN_TRANSIT;
            await repo.updateOrderStatus(leg.orderId, OrderStatus.IN_TRANSIT, String(account.id));
            await repo.audit(
              String(account.id),
              'ORDER',
              leg.orderId,
              'STATUS_CHANGE',
              JSON.stringify({ status: leg.orderStatus }),
              JSON.stringify({ status: OrderStatus.IN_TRANSIT }),
              'Chặng đầu tiên xuất phát'
            );
          } else {
            // Check previous leg is completed
            const prevLeg = allLegs.find(l => l.seqNo === leg.seqNo - 1);
            if (!prevLeg || prevLeg.status !== LegStatus.COMPLETED) {
              throw new ConflictException(`Chặng trước (Chặng ${leg.seqNo - 1}) chưa hoàn thành (COMPLETED).`);
            }
            assertMilestonePhotos();
          }

          nextLegStatus = LegStatus.MOVING;
          await repo.updateLegDeparture(legId, input.occurredAt, String(account.id));
          break;
        }

        case MilestoneType.ARRIVED_AT_STOP: {
          if (leg.status !== LegStatus.MOVING) {
            throw new ConflictException(`Chặng phải ở trạng thái Đang di chuyển (MOVING) để ghi nhận đến trạm. Hiện tại: ${leg.status}`);
          }

          assertNotBefore(input.occurredAt, leg.actualDepartureAt, 'xuất phát');
          assertMilestonePhotos();
          nextLegStatus = LegStatus.AT_STOP;
          await repo.updateLegArrival(legId, input.occurredAt, String(account.id));
          break;
        }

        case MilestoneType.CUSTOMS_CLEARED: {
          if (leg.status !== LegStatus.AT_STOP) {
            throw new ConflictException(`Chặng phải ở trạng thái Đã đến điểm dừng (AT_STOP) để ghi nhận thông quan. Hiện tại: ${leg.status}`);
          }
          if (leg.toLocationType !== 'BORDER') {
            throw new BadRequestException('Mốc Đã thông quan (CUSTOMS_CLEARED) chỉ áp dụng cho điểm dừng loại cửa khẩu (BORDER).');
          }
          assertNotBefore(input.occurredAt, leg.actualArrivalAt, 'đến trạm dừng');
          assertMilestonePhotos();
          // Trạng thái chặng vẫn là AT_STOP nhưng vẫn phải ghi người/giờ cập nhật (FR-TRK-08).
          await repo.touchLeg(legId, String(account.id));
          break;
        }

        case MilestoneType.DELIVERED: {
          if (!isLastLeg) {
            throw new BadRequestException('Mốc Đã giao (DELIVERED) chỉ được ghi nhận ở chặng cuối cùng của chuyến.');
          }
          if (leg.status !== LegStatus.AT_STOP) {
            throw new ConflictException(`Chặng cuối phải ở trạng thái Đã đến điểm dừng (AT_STOP) để hoàn tất bàn giao. Hiện tại: ${leg.status}`);
          }

          // If border stop, check customs clearance milestone first
          if (leg.toLocationType === 'BORDER') {
            const customsCleared = await repo.hasMilestone(legId, MilestoneType.CUSTOMS_CLEARED);
            if (!customsCleared) {
              throw new ConflictException('Cửa khẩu biên giới bắt buộc phải có mốc Đã thông quan (CUSTOMS_CLEARED) trước khi hoàn tất.');
            }
          }

          assertNotBefore(input.occurredAt, leg.actualArrivalAt, 'đến trạm dừng');
          // Dùng 402, không dùng 409: hàng chờ coi 409 sau khi mất phản hồi là "mốc đã đến nơi" (isReplayConflict).
          if (!(await repo.getDeliveryClearance(leg.orderId)).cleared) throw new PaymentRequiredException(UNPAID_MESSAGE);
          assertMilestonePhotos();
          nextLegStatus = LegStatus.COMPLETED;
          nextOrderStatus = OrderStatus.DELIVERED;

          await repo.updateLegStatus(legId, LegStatus.COMPLETED, String(account.id));
          await repo.updateOrderStatus(leg.orderId, OrderStatus.DELIVERED, String(account.id));
          await repo.audit(
            String(account.id),
            'ORDER',
            leg.orderId,
            'STATUS_CHANGE',
            JSON.stringify({ status: leg.orderStatus }),
            JSON.stringify({ status: OrderStatus.DELIVERED }),
            'Hoàn thành chặng cuối và bàn giao toàn bộ ngựa'
          );
          break;
        }
      }

      // Record milestone
      const milestoneId = await repo.insertMilestone(
        legId,
        input.milestoneType,
        input.occurredAt,
        String(account.id),
        input.actualRecipientName ? { name: input.actualRecipientName, phone: input.actualRecipientPhone ?? null } : null,
      );

      const photos: ILogAttachment[] = [];
      for (const file of saved) {
        const attachmentId = await repo.insertAttachmentRecord(
          file.name, file.type, file.size, file.key, String(account.id), null, null, null, null, milestoneId, null,
        );
        photos.push({
          id: attachmentId,
          originalName: file.name,
          fileType: file.type,
          sizeBytes: file.size,
          uploadedAt: new Date().toISOString(),
          caption: null,
        });
      }

      // Audit log on leg
      await repo.audit(
        String(account.id),
        'LEG',
        legId,
        'RECORD_MILESTONE',
        JSON.stringify({ status: leg.status }),
        JSON.stringify({ status: nextLegStatus, milestone: input.milestoneType, occurredAt: input.occurredAt, photos: saved.length }),
        null
      );

      // In-app notifications
      const milestoneLabels: Record<MilestoneType, string> = {
        [MilestoneType.DEPARTED]: 'Xuất phát',
        // B8: chặng cuối là điểm giao, không phải "trạm dừng".
        [MilestoneType.ARRIVED_AT_STOP]: isLastLeg ? 'Đã đến điểm giao' : 'Đã đến điểm dừng',
        [MilestoneType.CUSTOMS_CLEARED]: 'Đã thông quan',
        [MilestoneType.DELIVERED]: 'Đã giao ngựa an toàn',
      };
      await repo.notify(
        leg.plannedBy,
        'LEG_MILESTONE_UPDATED',
        `Chuyến ${leg.tripId}, Chặng ${leg.seqNo}: Tài xế đã ghi nhận mốc ${milestoneLabels[input.milestoneType]}.`,
        'TRIP',
        leg.tripId
      );

      if (input.milestoneType === MilestoneType.ARRIVED_AT_STOP || input.milestoneType === MilestoneType.CUSTOMS_CLEARED) {
        await repo.notify(
          leg.customerId,
          'ORDER_LEG_PROGRESS',
          `Đơn hàng ${leg.orderCode}, chặng ${leg.seqNo}: ${milestoneLabels[input.milestoneType]}.`,
          'ORDER',
          leg.orderId
        );
      }

      if (input.milestoneType === MilestoneType.ARRIVED_AT_STOP && isLastLeg && !(await repo.getDeliveryClearance(leg.orderId)).cleared) {
        await repo.notify(
          leg.customerId,
          'PAYMENT_NEEDED_FOR_DELIVERY',
          `Xe đã tới điểm giao của đơn ${leg.orderCode}. Tài xế đang đợi bạn thanh toán phần còn lại để giao ngựa.`,
          'ORDER',
          leg.orderId
        );
      }

      if (nextOrderStatus === OrderStatus.IN_TRANSIT && isFirstLeg && input.milestoneType === MilestoneType.DEPARTED) {
        await repo.notify(
          leg.customerId,
          'ORDER_IN_TRANSIT',
          `Đơn hàng ${leg.orderCode} đã bắt đầu khởi hành. Bạn có thể theo dõi tiến độ trên hệ thống.`,
          'ORDER',
          leg.orderId
        );
      } else if (nextOrderStatus === OrderStatus.DELIVERED && isLastLeg && input.milestoneType === MilestoneType.DELIVERED) {
        await repo.notify(
          leg.customerId,
          'ORDER_DELIVERED',
          `Đơn hàng ${leg.orderCode} đã hoàn tất và giao ngựa an toàn tới điểm đích.`,
          'ORDER',
          leg.orderId
        );
      }

      return {
        milestoneId,
        legId,
        milestoneType: input.milestoneType,
        legStatus: nextLegStatus,
        orderStatus: nextOrderStatus,
        photos,
      };
    });
      committed = true;
      return result;
    } catch (error) {
      if (!committed) await this.cleanupUncommittedFiles(saved, error);
      throw error;
    }
  }

  /** Tài xế check-in một điểm nghỉ giữa đường khi xe đang chạy: lần lượt theo thứ tự route_plan, mỗi điểm một lần. */
  async recordWaypointCheckin(account: User, rawLegId: string, rawWaypointId: string, body: unknown, files: Upload[] = []): Promise<{
    checkinId: string;
    legId: string;
    waypointId: string;
    occurredAt: string;
    photos: ILogAttachment[];
  }> {
    if (account.role !== Role.DRIVER_ESCORT) {
      throw new ForbiddenException('Chỉ tài xế / người hộ tống được phân công mới có quyền check-in điểm dừng.');
    }
    const legId = parse(legIdSchema, rawLegId);
    const waypointId = parse(waypointIdSchema, rawWaypointId);
    const parsed = parse(buildWaypointCheckinSchema(await this.repository.getMaxRetroactiveMinutes()), normalizeForm(body));
    assertPhotos(files);
    if (files.length > DRIVER_CHECKIN_MAX_PHOTOS) {
      throw new BadRequestException(`Tối đa ${DRIVER_CHECKIN_MAX_PHOTOS} ảnh bằng chứng cho mỗi lần check-in.`);
    }
    // Cột DATETIME làm tròn phần lẻ giây lên: 12:10:40.6 lưu thành 12:10:41 rồi lượt check-in kế tiếp lúc 12:10:40.9 bị coi là sớm hơn.
    // Bỏ phần lẻ giây trước khi so và lưu để giờ đã lưu không bao giờ vượt giờ thật.
    const input = { ...parsed, occurredAt: new Date(Math.floor(Date.parse(parsed.occurredAt) / 1000) * 1000).toISOString() };

    const saved: StoredFile[] = [];
    let committed = false;
    try {
      if (files.length) saved.push(...(await saveFiles(files)));
      const result = await this.repository.transaction(async repo => {
        const leg = await repo.lockLegForUpdate(legId);
        if (!leg) throw new NotFoundException('Không tìm thấy chặng.');
        const assignment = await repo.getDriverAssignment(leg.tripId, String(account.id));
        if (!assignment) throw new ForbiddenException('Bạn không được phân công chuyến này.');
        if (assignment.role !== CrewRole.DRIVER) throw new ForbiddenException(DRIVER_ONLY);
        if (leg.status !== LegStatus.MOVING) {
          throw new ConflictException(`Chỉ check-in điểm dừng khi xe đang di chuyển (MOVING). Hiện tại: ${leg.status}`);
        }

        const stops = await repo.getRestStops(leg.tripId);
        const index = stops.findIndex(stop => stop.id === waypointId);
        if (index < 0) throw new BadRequestException('Điểm dừng không thuộc lộ trình của chuyến này.');
        const done = await repo.getWaypointCheckins([legId]);
        if (done.some(c => c.waypointId === waypointId)) throw new ConflictException('Điểm dừng này đã được check-in.');
        const doneIds = new Set(done.map(c => c.waypointId));
        const skipped = stops.slice(0, index).find(stop => !doneIds.has(stop.id));
        if (skipped) throw new ConflictException(`Cần check-in "${skipped.label}" trước.`);
        assertNotBefore(input.occurredAt, leg.actualDepartureAt, 'xuất phát');
        const previous = done[done.length - 1];
        if (previous) assertNotBefore(input.occurredAt, previous.occurredAt, 'check-in điểm dừng trước');

        const { label, kind, borderStage } = stops[index];
        const requiresPhotos = kind === 'REST_STOP' || kind === 'BORDER';
        if (requiresPhotos && saved.length < DRIVER_CHECKIN_MIN_PHOTOS) {
          throw new BadRequestException(`Cần tải lên từ ${DRIVER_CHECKIN_MIN_PHOTOS} đến ${DRIVER_CHECKIN_MAX_PHOTOS} ảnh bằng chứng khi check-in ${kind === 'BORDER' ? 'cửa khẩu' : 'trạm nghỉ'}.`);
        }
        if (!requiresPhotos && saved.length > 0) {
          throw new BadRequestException('Mốc điểm dừng này không nhận ảnh bằng chứng.');
        }

        const checkinId = await repo.insertWaypointCheckin(legId, waypointId, label, input.occurredAt, String(account.id));
        const photos: ILogAttachment[] = [];
        for (const file of saved) {
          const attachmentId = await repo.insertAttachmentRecord(
            file.name, file.type, file.size, file.key, String(account.id), null, null, null, null, null, checkinId,
          );
          photos.push({
            id: attachmentId,
            originalName: file.name,
            fileType: file.type,
            sizeBytes: file.size,
            uploadedAt: new Date().toISOString(),
            caption: null,
          });
        }
        await repo.audit(String(account.id), 'LEG', legId, 'WAYPOINT_CHECKIN', null, JSON.stringify({ waypointId, label, borderStage, occurredAt: input.occurredAt, photos: saved.length }), null);
        // Cửa khẩu: phía rời đi = xe đang ở cửa khẩu chờ kiểm tra giấy tờ; phía bên kia = đã qua cửa khẩu.
        const text = borderStage === 'ARRIVED' ? `xe đang ở ${label}, đang kiểm tra giấy tờ thông quan` : borderStage === 'CLEARED' ? `xe đã qua cửa khẩu (${label.replace(/\s*–\s*đã qua cửa khẩu$/, '')})` : `xe đã tới điểm dừng ${label}`;
        await repo.notify(leg.plannedBy, 'LEG_MILESTONE_UPDATED', `Chuyến ${leg.tripId}: ${text}.`, 'TRIP', leg.tripId);
        await repo.notify(leg.customerId, 'ORDER_LEG_PROGRESS', `Đơn hàng ${leg.orderCode}: ${text}.`, 'ORDER', leg.orderId);
        return { checkinId, legId, waypointId, occurredAt: input.occurredAt, photos };
      });
      committed = true;
      return result;
    } catch (error) {
      if (!committed) await this.cleanupUncommittedFiles(saved, error);
      throw error;
    }
  }

  async completeIntermediateLeg(account: User, rawLegId: string, body: unknown): Promise<{ legId: string; status: LegStatus }> {
    if (account.role !== Role.DRIVER_ESCORT) {
      throw new ForbiddenException('Chỉ tài xế / người hộ tống được phân công mới có quyền hoàn thành chặng.');
    }

    const legId = parse(legIdSchema, rawLegId);
    const input = parse(buildCompleteLegSchema(await this.repository.getMaxRetroactiveMinutes()), body);

    return this.repository.transaction(async repo => {
      const leg = await repo.lockLegForUpdate(legId);
      if (!leg) throw new NotFoundException('Không tìm thấy chặng.');

      const assignment = await repo.getDriverAssignment(leg.tripId, String(account.id));
      if (!assignment) throw new ForbiddenException('Bạn không được phân công chuyến này.');
      if (assignment.role !== CrewRole.DRIVER) throw new ForbiddenException(DRIVER_ONLY);

      const allLegs = await repo.lockAllTripLegs(leg.tripId);
      if (leg.seqNo === allLegs.length) {
        throw new BadRequestException('Chặng cuối cùng phải được hoàn tất bằng mốc Đã giao (DELIVERED), không dùng hoàn thành chặng trung gian.');
      }

      if (leg.status !== LegStatus.AT_STOP) {
        throw new ConflictException(`Chặng phải ở trạng thái Đã đến điểm dừng (AT_STOP) để hoàn thành. Hiện tại: ${leg.status}`);
      }
      assertNotBefore(input.occurredAt, leg.actualArrivalAt, 'đến trạm dừng');

      if (leg.toLocationType === 'BORDER') {
        const customsCleared = await repo.hasMilestone(legId, MilestoneType.CUSTOMS_CLEARED);
        if (!customsCleared) {
          throw new ConflictException('Cửa khẩu biên giới bắt buộc phải có mốc Đã thông quan trước khi hoàn thành chặng.');
        }
      }

      await repo.updateLegStatus(legId, LegStatus.COMPLETED, String(account.id));
      await repo.audit(
        String(account.id),
        'LEG',
        legId,
        'COMPLETE_LEG',
        JSON.stringify({ status: leg.status }),
        JSON.stringify({ status: LegStatus.COMPLETED, occurredAt: input.occurredAt }),
        'Hoàn thành chặng trung gian'
      );
      await repo.notify(leg.plannedBy, 'LEG_COMPLETED', `Chuyến ${leg.tripId}, Chặng ${leg.seqNo} đã hoàn thành.`, 'TRIP', leg.tripId);
      await repo.notify(leg.customerId, 'ORDER_LEG_PROGRESS', `Đơn hàng ${leg.orderCode}, chặng ${leg.seqNo} đã hoàn thành.`, 'ORDER', leg.orderId);

      return { legId, status: LegStatus.COMPLETED };
    });
  }

  async correctLeg(account: User, rawLegId: string, body: unknown): Promise<{ legId: string; status: LegStatus; reason: string; orderStatus: OrderStatus }> {
    if (account.role !== Role.COORDINATOR && account.role !== Role.MANAGER) {
      throw new ForbiddenException('Chỉ Điều phối viên hoặc Quản lý mới có quyền hiệu chỉnh trạng thái chặng.');
    }

    const legId = parse(legIdSchema, rawLegId);
    const input = parse(correctLegSchema, body);

    return this.repository.transaction(async repo => {
      const leg = await repo.lockLegForUpdate(legId);
      if (!leg) throw new NotFoundException('Không tìm thấy chặng.');

      if (account.role === Role.COORDINATOR && leg.plannedBy !== String(account.id)) {
        throw new ForbiddenException('Bạn chỉ được hiệu chỉnh chặng của chuyến do mình quản lý.');
      }
      const correctableOrder = [OrderStatus.READY, OrderStatus.IN_TRANSIT, OrderStatus.DELIVERED];
      if (!correctableOrder.includes(leg.orderStatus) || leg.planStatus !== PlanStatus.APPROVED) {
        throw new ConflictException(`Không thể hiệu chỉnh chặng khi đơn ở trạng thái ${leg.orderStatus} / kế hoạch ${leg.planStatus}.`);
      }
      if (leg.status === input.status) {
        throw new BadRequestException(`Chặng đã ở trạng thái ${input.status}.`);
      }

      // Trạng thái mới của toàn bộ chuyến phải nhất quán: chặng đã/đang chạy thì mọi chặng trước phải COMPLETED.
      const allLegs = await repo.lockAllTripLegs(leg.tripId);
      const nextStatuses = allLegs.map(l => (l.id === legId ? input.status : l.status));
      nextStatuses.forEach((status, index) => {
        if (status !== LegStatus.NOT_STARTED && nextStatuses.slice(0, index).some(prev => prev !== LegStatus.COMPLETED)) {
          throw new ConflictException(`Trạng thái mới làm sai thứ tự chặng: Chặng ${index + 1} là ${status} nhưng có chặng trước chưa hoàn thành.`);
        }
      });

      // Hiệu chỉnh không được là đường vòng qua quy tắc giao ngựa.
      if (
        leg.orderStatus !== OrderStatus.DELIVERED &&
        nextStatuses.every(status => status === LegStatus.COMPLETED) &&
        !(await repo.getDeliveryClearance(leg.orderId)).cleared
      ) {
        throw new PaymentRequiredException('Khách chưa thanh toán đủ nên chưa hiệu chỉnh thành đã giao được. Thu đủ tiền hoặc mở ngoại lệ giao ngựa trước.');
      }

      const isLast = leg.seqNo === allLegs.length;
      const isBorder = leg.toLocationType === 'BORDER';
      const required = milestonesRequired(input.status, isBorder, isLast);
      const keep = new Set<MilestoneType>(required);
      if (input.status === LegStatus.AT_STOP && isBorder) keep.add(MilestoneType.CUSTOMS_CLEARED);

      const existing = await repo.getLegMilestoneRecords(legId);
      const removed = existing.filter(m => !keep.has(m.milestoneType));
      if (removed.length && repo.hasMilestoneAttachments && (await repo.hasMilestoneAttachments(removed.map(m => m.id)))) {
        throw new ConflictException('Không thể điều chỉnh trạng thái vì mốc hành trình đã có ảnh check-in làm bằng chứng.');
      }
      const existingTypes = new Set(existing.map(m => m.milestoneType));
      const added = required.filter(type => !existingTypes.has(type));

      const at = input.occurredAt ? new Date(input.occurredAt) : new Date();
      const rank = LEG_STATUS_RANK[input.status];
      const departure = rank >= 1 ? (leg.actualDepartureAt ?? at) : null;
      let arrival = rank >= 2 ? (leg.actualArrivalAt ?? at) : null;
      if (arrival && departure && arrival < departure) arrival = departure;

      const actorId = String(account.id);
      await repo.deleteMilestones(removed.map(m => m.id));
      for (const type of added) {
        await repo.insertMilestone(legId, type, at.toISOString(), actorId);
      }
      await repo.updateLegCorrection(legId, input.status, departure, arrival, actorId);

      const nextOrderStatus = nextStatuses.every(status => status === LegStatus.COMPLETED)
        ? OrderStatus.DELIVERED
        : nextStatuses.some(status => status !== LegStatus.NOT_STARTED)
          ? OrderStatus.IN_TRANSIT
          : OrderStatus.READY;
      if (nextOrderStatus !== leg.orderStatus) {
        await repo.updateOrderStatus(leg.orderId, nextOrderStatus, actorId);
        await repo.audit(
          actorId,
          'ORDER',
          leg.orderId,
          'STATUS_CHANGE',
          JSON.stringify({ status: leg.orderStatus }),
          JSON.stringify({ status: nextOrderStatus }),
          `Đồng bộ do hiệu chỉnh chặng ${leg.seqNo}: ${input.reason}`.slice(0, 255)
        );
      }

      await repo.audit(
        actorId,
        'LEG',
        legId,
        'CORRECT_LEG_STATUS',
        JSON.stringify({
          status: leg.status,
          actualDepartureAt: leg.actualDepartureAt,
          actualArrivalAt: leg.actualArrivalAt,
          removedMilestones: removed.map(m => ({ type: m.milestoneType, occurredAt: m.occurredAt })),
        }),
        JSON.stringify({
          status: input.status,
          actualDepartureAt: departure,
          actualArrivalAt: arrival,
          addedMilestones: added,
        }),
        input.reason
      );

      await repo.notifyStakeholders(
        leg.tripId,
        leg.orderId,
        'LEG_CORRECTED',
        `Chuyến ${leg.tripId}, Chặng ${leg.seqNo} được hiệu chỉnh: ${leg.status} → ${input.status}. Lý do: ${input.reason}`
      );

      return { legId, status: input.status, reason: input.reason, orderStatus: nextOrderStatus };
    });
  }

  // ─── Giai đoạn 2: nhật ký ngựa, sự cố, cảnh báo, ảnh đính kèm ─────────────────

  /** Kiểm tra vai trò rồi quyền theo chuyến; người ngoài phạm vi nhận 404 để không lộ sự tồn tại. */
  private async authorizeTrip(repo: TrackingRepository, account: User, tripId: string, allowed: Role[]) {
    if (!allowed.includes(account.role)) {
      throw new ForbiddenException('Vai trò của bạn không có quyền thực hiện thao tác này.');
    }
    const trip = await repo.findTrip(tripId);
    if (!trip) throw new NotFoundException('Không tìm thấy chuyến đi.');
    if (account.role === Role.DRIVER_ESCORT) {
      if (!(await repo.getDriverAssignment(tripId, String(account.id)))) {
        throw new NotFoundException('Không tìm thấy chuyến đi hoặc bạn không được phân công chuyến này.');
      }
    } else if (account.role === Role.COORDINATOR && trip.plannedBy !== String(account.id)) {
      throw new NotFoundException('Không tìm thấy chuyến đi.');
    }
    return trip;
  }

  /** Nhật ký cũ (không `reportStatus`) hoặc báo cáo sức khỏe nháp / gửi ngay. Ghi được khi đơn READY (chặng đầu) hoặc IN_TRANSIT (chặng đã xuất phát). */
  async createHorseLog(account: User, rawLegId: string, body: unknown, files: Upload[] = []): Promise<IHorseLog> {
    if (account.role !== Role.DRIVER_ESCORT) {
      throw new ForbiddenException('Chỉ tài xế / người hộ tống được phân công mới được ghi nhật ký ngựa.');
    }
    const legId = parse(legIdSchema, rawLegId);
    const input = parse(createHorseLogSchema, normalizeForm(body));
    // G2: hàng chờ gửi lại sau khi mất phản hồi thì trả bản đã ghi, không tạo thêm và không báo lại cho khách.
    const replay = async () => {
      if (!input.clientRequestId) return null;
      const found = await this.repository.findHorseLogByClientRequest(String(account.id), input.clientRequestId, legId);
      if (!found) return null;
      return (await this.loadHorseLogs(this.repository, found.tripId, String(account.id))).find(item => item.id === found.id) ?? null;
    };
    const replayed = await replay();
    if (replayed) return replayed;
    assertPhotos(files);
    if (input.captions.length > files.length) {
      throw new BadRequestException('Số nhãn ảnh không được nhiều hơn số ảnh.');
    }

    const saved: StoredFile[] = [];
    try {
      saved.push(...(await saveFiles(files)));
      let outbox = null as ReportOutbox | null;
      const log = await this.repository.transaction(async repo => {
        const leg = await repo.lockLegForUpdate(legId);
        if (!leg) throw new NotFoundException('Không tìm thấy chặng.');
        const assignment = await repo.getDriverAssignment(leg.tripId, String(account.id));
        if (!assignment) throw new ForbiddenException('Bạn không được phân công chuyến này.');
        if (assignment.role !== CrewRole.ESCORT) throw new ForbiddenException('Nhật ký ngựa do hộ tống ghi.');
        const writable = leg.orderStatus === OrderStatus.READY
          ? (await repo.getFirstLegId(leg.tripId)) === legId
          : leg.orderStatus === OrderStatus.IN_TRANSIT && leg.status !== LegStatus.NOT_STARTED;
        if (!writable) {
          throw new ConflictException('Chỉ ghi nhật ký ngựa khi đơn READY (ghi vào chặng đầu) hoặc đang vận chuyển và chặng đã xuất phát.');
        }
        if (!(await repo.checkHorseBelongsToOrder(input.horseId, leg.orderId))) {
          throw new BadRequestException('Ngựa không thuộc đơn hàng của chuyến này.');
        }
        if (input.correctsLogId) {
          const original = await repo.findHorseLog(input.correctsLogId, input.reportStatus === HorseReportStatus.SENT);
          if (!original || original.tripId !== leg.tripId || original.horseId !== input.horseId) {
            throw new BadRequestException('Bản ghi được đính chính phải thuộc cùng chuyến và cùng con ngựa.');
          }
          if (original.reportStatus === HorseReportStatus.DRAFT) {
            throw new BadRequestException('Nháp chưa gửi không cần đính chính: hãy sửa nháp.');
          }
          if (original.reportStatus && original.corrected) {
            throw new ConflictException('Báo cáo này đã được đính chính; hãy đính chính bản mới nhất.');
          }
          // Nháp vẫn lưu được; kiểm khi gửi để khách luôn chỉ thấy một phiên bản.
          if (input.reportStatus === HorseReportStatus.SENT) this.assertCorrectionAudience(original, input.sendToCustomer ?? false);
        }
        const report = input.reportStatus ? {
          reportStatus: input.reportStatus,
          bodyTempC: input.bodyTempC ?? null,
          heartRateBpm: input.heartRateBpm ?? null,
          appetite: input.appetite ?? null,
          customerNote: input.customerNote || null,
          sendToCustomer: input.sendToCustomer ?? false,
        } : undefined;
        if (report?.reportStatus === HorseReportStatus.SENT) {
          this.assertReportSendable(input.conditionStatus, report.customerNote, report.sendToCustomer, saved.length);
        }

        const logId = await repo.insertHorseLog(
          input.horseId, legId, input.conditionStatus, input.note || null, input.loggedAt, String(account.id), input.correctsLogId ?? null, report, input.clientRequestId ?? null
        );
        for (const [index, file] of saved.entries()) {
          await repo.insertAttachmentRecord(file.name, file.type, file.size, file.key, String(account.id), logId, null, input.captions[index] || null);
        }
        await repo.audit(
          String(account.id), 'HORSE_LOG', logId, 'CREATE_HORSE_LOG', null,
          JSON.stringify({ horseId: input.horseId, legId, conditionStatus: input.conditionStatus, correctsLogId: input.correctsLogId ?? null, photos: saved.length, reportStatus: input.reportStatus ?? null })
        );

        const logs = await this.loadHorseLogs(repo, leg.tripId, String(account.id));
        const created = logs.find(item => item.id === logId)!;
        if (report?.reportStatus === HorseReportStatus.SENT) outbox = await this.recordReportSent(repo, created, leg);
        return created;
      });
      if (outbox) await this.publishReportSent(outbox);
      return log;
    } catch (error) {
      await Promise.all(saved.map(file => removeFile(file.key)));
      if (isDuplicateKey(error)) {
        const existing = await replay();
        if (existing) return existing;
      }
      throw error;
    }
  }

  // ─── Báo cáo sức khỏe: nháp → gửi ─────────────────────────────────────────────

  /** Gửi báo cáo cần đủ ảnh (với trạng thái cần chú ý) và ghi chú cho khách (khi gửi khách). Nháp thì chưa bắt buộc. */
  private assertReportSendable(status: HorseConditionStatus, customerNote: string | null, sendToCustomer: boolean, photos: number) {
    if (HORSE_REPORT_PHOTO_REQUIRED_STATUSES.includes(status) && photos < 1) {
      throw new BadRequestException(`Báo cáo "${HORSE_CONDITION_META[status].label}" bắt buộc có ít nhất 1 ảnh.`);
    }
    if (sendToCustomer && !customerNote?.trim()) {
      throw new BadRequestException('Gửi cho khách hàng cần có ghi chú gửi khách (customerNote).');
    }
  }

  /**
   * Báo cáo gốc đã gửi khách thì bản đính chính cũng phải gửi khách, nếu không chuỗi khách → nội bộ → khách làm khách thấy hai phiên bản
   * (quyết định 6.5: khách chỉ thấy bản mới nhất).
   */
  private assertCorrectionAudience(original: { reportStatus: HorseReportStatus | null; sendToCustomer: boolean }, sendToCustomer: boolean) {
    if (original.reportStatus === HorseReportStatus.SENT && original.sendToCustomer && !sendToCustomer) {
      throw new BadRequestException('Báo cáo gốc đã gửi cho khách hàng nên bản đính chính cũng phải gửi cho khách hàng (sendToCustomer = true).');
    }
  }

  /** Thông báo trong cùng transaction với việc gửi; trả việc cần phát sau commit. */
  private async recordReportSent(
    repo: TrackingRepository,
    log: IHorseLog,
    ctx: { tripId: string; orderId: string; orderCode: string; customerId: string; plannedBy: string }
  ): Promise<ReportOutbox> {
    const label = HORSE_CONDITION_META[log.conditionStatus].label;
    const createdAt = new Date().toISOString();
    const outbox: ReportOutbox = {};
    if (log.sendToCustomer) {
      const content = `Báo cáo sức khỏe ngựa ${log.horseName} (đơn ${ctx.orderCode}): ${label}.`;
      outbox.customer = {
        userId: ctx.customerId, content, createdAt,
        notificationId: await repo.notify(ctx.customerId, 'HORSE_REPORT', content, 'ORDER', ctx.orderId),
        payload: { reportId: log.id, orderId: ctx.orderId, horseId: log.horseId, horseName: log.horseName, conditionStatus: log.conditionStatus, sentAt: log.sentAt },
      };
    }
    if (HORSE_CONDITION_META[log.conditionStatus].attention) {
      const content = `Cảnh báo sức khỏe ngựa ${log.horseName} (đơn ${ctx.orderCode}): ${label}. Hãy chủ động liên hệ khách hàng.`;
      outbox.alert = {
        userId: ctx.plannedBy, content, createdAt,
        notificationId: await repo.notify(ctx.plannedBy, 'HORSE_REPORT_ALERT', content, 'TRIP', ctx.tripId),
      };
    }
    return outbox;
  }

  private async publishReportSent(outbox: ReportOutbox) {
    await this.publish('horse_report', async () => {
      if (outbox.customer) {
        const { userId, notificationId, content, createdAt, payload } = outbox.customer;
        this.realtime.emitToUsers([userId], 'tracking:horse_report', payload);
        this.realtime.emitToUsers([userId], 'notification:new', { id: notificationId, content, createdAt, eventType: 'HORSE_REPORT' });
      }
      if (outbox.alert) {
        const { userId, notificationId, content, createdAt } = outbox.alert;
        this.realtime.emitToUsers([userId], 'notification:new', { id: notificationId, content, createdAt, eventType: 'HORSE_REPORT_ALERT' });
      }
    });
  }

  /** Khóa báo cáo để sửa / xóa / gửi: chỉ hộ tống người tạo, chỉ khi còn là nháp. */
  private async lockOwnDraft(repo: TrackingRepository, account: User, logId: string): Promise<HorseLogContext> {
    const log = await repo.findHorseLog(logId, true);
    if (!log) throw new NotFoundException('Không tìm thấy báo cáo.');
    const assignment = await repo.getDriverAssignment(log.tripId, String(account.id));
    if (!assignment) throw new NotFoundException('Không tìm thấy báo cáo.');
    if (assignment.role !== CrewRole.ESCORT) throw new ForbiddenException('Báo cáo sức khỏe do hộ tống ghi.');
    if (log.createdBy !== String(account.id)) throw new ForbiddenException('Chỉ người tạo báo cáo mới được sửa, xóa hoặc gửi nháp.');
    if (log.reportStatus !== HorseReportStatus.DRAFT) {
      throw new ConflictException('Chỉ nháp mới sửa, xóa hoặc gửi được; báo cáo đã gửi và nhật ký cũ không đổi, hãy đính chính bằng bản mới.');
    }
    return log;
  }

  private assertOrderOpen(orderStatus: OrderStatus) {
    if (orderStatus !== OrderStatus.READY && orderStatus !== OrderStatus.IN_TRANSIT) {
      throw new ConflictException('Chỉ sửa hoặc gửi báo cáo khi đơn READY hoặc đang vận chuyển.');
    }
  }

  private async dropFiles(paths: string[]) {
    await Promise.all(paths.map(key => removeFile(key).catch(() => undefined)));
  }

  async updateHorseReport(account: User, rawId: string, body: unknown, files: Upload[] = []): Promise<IHorseLog> {
    if (account.role !== Role.DRIVER_ESCORT) throw new ForbiddenException('Chỉ hộ tống được sửa báo cáo sức khỏe.');
    const logId = parse(legIdSchema, rawId);
    const input = parse(updateHorseReportSchema, normalizeForm(body));
    assertPhotos(files);
    if (input.captions.length > files.length) throw new BadRequestException('Số nhãn ảnh không được nhiều hơn số ảnh.');

    const saved: StoredFile[] = [];
    try {
      saved.push(...(await saveFiles(files)));
      const result = await this.repository.transaction(async repo => {
        const log = await this.lockOwnDraft(repo, account, logId);
        this.assertOrderOpen(log.orderStatus);
        const existing = await repo.getLogAttachmentRefs(logId);
        const removeIds = [...new Set(input.removeAttachmentIds)];
        if (removeIds.some(id => !existing.some(item => item.id === id))) {
          throw new BadRequestException('Ảnh cần xóa không thuộc báo cáo này.');
        }
        if (existing.length - removeIds.length + saved.length > HORSE_REPORT_MAX_PHOTOS) {
          throw new BadRequestException(`Mỗi báo cáo tối đa ${HORSE_REPORT_MAX_PHOTOS} ảnh.`);
        }
        const changed = await repo.updateHorseReport(logId, {
          conditionStatus: input.conditionStatus,
          note: input.note || null,
          loggedAt: input.loggedAt,
          customerNote: input.customerNote || null,
          bodyTempC: input.bodyTempC ?? null,
          heartRateBpm: input.heartRateBpm ?? null,
          appetite: input.appetite ?? null,
          sendToCustomer: input.sendToCustomer ?? false,
        });
        if (!changed) throw new ConflictException('Báo cáo không còn là nháp.');
        await repo.deleteAttachments(removeIds);
        for (const [index, file] of saved.entries()) {
          await repo.insertAttachmentRecord(file.name, file.type, file.size, file.key, String(account.id), logId, null, input.captions[index] || null);
        }
        await repo.audit(
          String(account.id), 'HORSE_LOG', logId, 'UPDATE_HORSE_REPORT_DRAFT', null,
          JSON.stringify({ conditionStatus: input.conditionStatus, addedPhotos: saved.length, removedPhotos: removeIds.length })
        );
        const logs = await this.loadHorseLogs(repo, log.tripId, String(account.id));
        return { log: logs.find(item => item.id === logId)!, removed: existing.filter(item => removeIds.includes(item.id)).map(item => item.storagePath) };
      });
      await this.dropFiles(result.removed);
      return result.log;
    } catch (error) {
      await this.dropFiles(saved.map(file => file.key));
      throw error;
    }
  }

  async deleteHorseReport(account: User, rawId: string): Promise<void> {
    if (account.role !== Role.DRIVER_ESCORT) throw new ForbiddenException('Chỉ hộ tống được xóa nháp báo cáo sức khỏe.');
    const logId = parse(legIdSchema, rawId);
    const paths = await this.repository.transaction(async repo => {
      const log = await this.lockOwnDraft(repo, account, logId);
      const existing = await repo.getLogAttachmentRefs(logId);
      await repo.deleteAttachments(existing.map(item => item.id));
      if (!(await repo.deleteHorseReport(logId))) throw new ConflictException('Báo cáo không còn là nháp.');
      await repo.audit(String(account.id), 'HORSE_LOG', logId, 'DELETE_HORSE_REPORT_DRAFT', null, JSON.stringify({ horseId: log.horseId, photos: existing.length }));
      return existing.map(item => item.storagePath);
    });
    await this.dropFiles(paths);
  }

  async sendHorseReport(account: User, rawId: string, body: unknown): Promise<IHorseLog> {
    if (account.role !== Role.DRIVER_ESCORT) throw new ForbiddenException('Chỉ hộ tống được gửi báo cáo sức khỏe.');
    const logId = parse(legIdSchema, rawId);
    const input = parse(sendHorseReportSchema, body ?? {});
    let outbox = null as ReportOutbox | null;
    const sent = await this.repository.transaction(async repo => {
      const log = await this.lockOwnDraft(repo, account, logId);
      this.assertOrderOpen(log.orderStatus);
      const sendToCustomer = input.sendToCustomer ?? log.sendToCustomer;
      const photos = (await repo.getLogAttachmentRefs(logId)).length;
      this.assertReportSendable(log.conditionStatus, log.customerNote, sendToCustomer, photos);
      if (log.correctsLogId) {
        // Khóa bản gốc rồi kiểm lại: hai nháp cùng đính chính một bản chỉ gửi được một.
        const original = await repo.findHorseLog(log.correctsLogId, true);
        if (original) {
          if (original.reportStatus && original.corrected) {
            throw new ConflictException('Báo cáo gốc đã được đính chính bởi một bản khác; hãy bỏ nháp này hoặc đính chính bản mới nhất.');
          }
          this.assertCorrectionAudience(original, sendToCustomer);
        }
      }
      if (!(await repo.markHorseReportSent(logId, sendToCustomer))) throw new ConflictException('Báo cáo không còn là nháp.');
      await repo.audit(String(account.id), 'HORSE_LOG', logId, 'SEND_HORSE_REPORT', null, JSON.stringify({ horseId: log.horseId, sendToCustomer, photos }));
      const logs = await this.loadHorseLogs(repo, log.tripId, String(account.id));
      const result = logs.find(item => item.id === logId)!;
      outbox = await this.recordReportSent(repo, result, log);
      return result;
    });
    if (outbox) await this.publishReportSent(outbox);
    return sent;
  }

  // ─── Khách xem báo cáo sức khỏe của đơn mình ──────────────────────────────────

  /** Đơn của khách; đơn người khác trả 404 như không tồn tại. */
  private async requireOwnOrder(account: User, rawOrderId: string): Promise<string> {
    if (account.role !== Role.CUSTOMER) {
      throw new ForbiddenException('Chỉ khách hàng mới xem báo cáo sức khỏe ngựa của đơn mình.');
    }
    const orderId = parse(legIdSchema, rawOrderId);
    const header = await this.repository.findOrderForTimeline(orderId);
    if (!header || header.customerId !== String(account.id)) throw new NotFoundException('Không tìm thấy đơn hàng.');
    return orderId;
  }

  async getCustomerHorseReports(account: User, rawOrderId: string): Promise<IHorseReport[]> {
    const orderId = await this.requireOwnOrder(account, rawOrderId);
    const rows = await this.repository.getCustomerHorseReports(orderId);
    const attachments = await this.repository.getHorseLogAttachments(rows.map(row => row.id));
    return rows.map(row => ({
      id: row.id,
      horseId: row.horseId,
      horseName: row.horseName,
      conditionStatus: row.conditionStatus,
      bodyTempC: row.bodyTempC === null || row.bodyTempC === undefined ? null : Number(row.bodyTempC),
      heartRateBpm: row.heartRateBpm ?? null,
      appetite: row.appetite ?? null,
      customerNote: row.customerNote ?? null,
      photos: attachments.filter(a => a.horseLogId === row.id).map(a => ({ id: a.id, caption: a.caption ?? null, fileType: a.fileType })),
      loggedAt: row.loggedAt.toISOString(),
      sentAt: row.sentAt.toISOString(),
      viewedAt: row.viewedAt ? row.viewedAt.toISOString() : null,
      escortName: row.escortName,
    }));
  }

  /** Đánh dấu khách đã mở chi tiết: lần đầu đặt thời điểm và báo cho hộ tống; các lần sau giữ nguyên. */
  async viewHorseReport(account: User, rawOrderId: string, rawId: string): Promise<{ viewedAt: string }> {
    const orderId = await this.requireOwnOrder(account, rawOrderId);
    const reportId = parse(legIdSchema, rawId);
    const report = (await this.repository.getCustomerHorseReports(orderId)).find(row => row.id === reportId);
    if (!report) throw new NotFoundException('Không tìm thấy báo cáo.');
    const first = (await this.repository.markHorseReportViewed(reportId)) === 1;
    const viewedAt = ((await this.repository.getHorseReportViewedAt(reportId)) ?? new Date()).toISOString();
    if (first) {
      await this.publish('horse_report_viewed', async () => {
        this.realtime.emitToUsers([report.createdBy], 'tracking:horse_report_viewed', { reportId, viewedAt });
      });
    }
    return { viewedAt };
  }

  async getTripHorseLogs(account: User, rawTripId: string): Promise<IHorseLog[]> {
    const tripId = parse(legIdSchema, rawTripId);
    await this.authorizeTrip(this.repository, account, tripId, [Role.MANAGER, Role.COORDINATOR, Role.SPECIALIST, Role.DRIVER_ESCORT]);
    return this.loadHorseLogs(this.repository, tripId, String(account.id));
  }

  // ─── Hoạt động chăm sóc ngựa (cho ăn / uống nước / nghỉ chân) ──────────────────

  private toCareActivity(row: import('./tracking.dto').CareActivityRow, photos: import('./tracking.dto').AttachmentRow[] = []): ICareActivity {
    return {
      id: row.id,
      tripId: row.tripId,
      legId: row.legId ?? null,
      horseId: row.horseId ?? null,
      horseName: row.horseName ?? null,
      activityType: row.activityType,
      feedDescription: row.feedDescription ?? null,
      amountLiters: row.amountLiters === null || row.amountLiters === undefined ? null : Number(row.amountLiters),
      durationMinutes: row.durationMinutes ?? null,
      note: row.note ?? null,
      performedAt: row.performedAt.toISOString(),
      createdBy: row.createdBy,
      createdByName: row.createdByName,
      createdAt: row.createdAt.toISOString(),
      correctsActivityId: row.correctsActivityId ?? null,
      photos: photos.filter(photo => photo.careActivityId === row.id).map(toAttachment),
    };
  }

  /** Hoạt động chăm sóc kèm ảnh (một truy vấn ảnh cho cả danh sách). */
  private async careActivitiesWithPhotos(repo: TrackingRepository, rows: import('./tracking.dto').CareActivityRow[]): Promise<ICareActivity[]> {
    const photos = await repo.getCareActivityAttachments(rows.map(row => row.id));
    return rows.map(row => this.toCareActivity(row, photos));
  }

  async createCareActivity(account: User, rawTripId: string, body: unknown, files: Upload[] = []): Promise<ICareActivity> {
    if (account.role !== Role.DRIVER_ESCORT) {
      throw new ForbiddenException('Chỉ hộ tống của chuyến mới được ghi nhật ký chăm sóc ngựa.');
    }
    const tripId = parse(legIdSchema, rawTripId);
    const input = parse(buildCareActivitySchema(await this.repository.getMaxRetroactiveMinutes()), files.length ? careFormBody(body) : body);
    await this.authorizeTrip(this.repository, account, tripId, [Role.DRIVER_ESCORT]);
    // G2: gửi lại cùng mục hàng chờ thì trả bản đã ghi.
    const replay = async () => {
      if (!input.clientRequestId) return null;
      const id = await this.repository.findCareActivityByClientRequest(String(account.id), input.clientRequestId, tripId);
      if (!id) return null;
      const [activity] = await this.careActivitiesWithPhotos(this.repository, await this.repository.getCareActivities(tripId, undefined, id));
      return activity ?? null;
    };
    const replayed = await replay();
    if (replayed) return replayed;
    assertPhotos(files);
    if (PHOTO_REQUIRED.CARE_ACTIVITY && !files.length && !input.correctsActivityId) {
      throw new BadRequestException('Cần ít nhất 1 ảnh để cập nhật nhật ký cho khách.');
    }

    const saved: StoredFile[] = [];
    try {
      saved.push(...(await saveFiles(files)));
      const created = await this.repository.transaction(async repo => {
        const trip = await this.authorizeTrip(repo, account, tripId, [Role.DRIVER_ESCORT]);
        const assignment = await repo.getDriverAssignment(tripId, String(account.id));
        if (assignment?.role !== CrewRole.ESCORT) throw new ForbiddenException('Chỉ hộ tống của chuyến mới được ghi nhật ký chăm sóc ngựa.');
        // Quyết định 6.2: ghi được khi đơn READY (chất ngựa) hoặc IN_TRANSIT; DELIVERED và các trạng thái khác bị chặn.
        if (trip.orderStatus !== OrderStatus.READY && trip.orderStatus !== OrderStatus.IN_TRANSIT) {
          throw new ConflictException('Chỉ ghi nhật ký chăm sóc khi chuyến sẵn sàng khởi hành (READY) hoặc đang vận chuyển (IN_TRANSIT).');
        }
        const horseId = input.horseId ?? null;
        if (horseId && !(await repo.checkHorseBelongsToOrder(horseId, trip.orderId))) {
          throw new BadRequestException('Ngựa không thuộc đơn hàng của chuyến này.');
        }
        if (input.correctsActivityId) {
          const original = await repo.findCareActivity(input.correctsActivityId);
          if (!original || original.tripId !== tripId || original.horseId !== horseId || original.activityType !== input.activityType) {
            throw new BadRequestException('Bản ghi được đính chính phải thuộc cùng chuyến, cùng ngựa và cùng loại hoạt động.');
          }
          if (original.corrected) {
            throw new ConflictException('Bản ghi này đã được đính chính; hãy đính chính bản mới nhất.');
          }
        }

        const activityId = await repo.insertCareActivity({
          tripId,
          legId: await repo.getCurrentLegId(tripId),
          horseId,
          activityType: input.activityType,
          feedDescription: input.feedDescription ?? null,
          amountLiters: input.amountLiters ?? null,
          durationMinutes: input.durationMinutes ?? null,
          note: input.note || null,
          performedAt: input.performedAt,
          createdBy: String(account.id),
          correctsActivityId: input.correctsActivityId ?? null,
          clientRequestId: input.clientRequestId ?? null,
        });
        for (const file of saved) {
          await repo.insertAttachmentRecord(file.name, file.type, file.size, file.key, String(account.id), null, null, null, activityId);
        }
        // Đính chính không kèm ảnh mới: giữ ảnh của bản gốc.
        if (!saved.length && input.correctsActivityId) await repo.copyCareActivityAttachments(input.correctsActivityId, activityId);
        await repo.audit(
          String(account.id), 'CARE_ACTIVITY', activityId, 'CREATE_CARE_ACTIVITY', null,
          JSON.stringify({ tripId, horseId, activityType: input.activityType, correctsActivityId: input.correctsActivityId ?? null, photos: saved.length })
        );
        const [activity] = await this.careActivitiesWithPhotos(repo, await repo.getCareActivities(tripId, undefined, activityId));
        let notice: { id: string; content: string } | null = null;
        if (!input.correctsActivityId && !(await repo.hasRecentNotification(trip.customerId, 'CARE_ACTIVITY', 'ORDER', trip.orderId, CARE_NOTICE_GAP_MINUTES))) {
          const content = `Đơn ${trip.orderCode}: hộ tống vừa ghi ${CARE_ACTIVITY_LABEL[input.activityType].toLowerCase()} cho ${activity.horseName ?? 'cả đoàn'}. Xem nhật ký trong hành trình.`;
          notice = { id: await repo.notify(trip.customerId, 'CARE_ACTIVITY', content, 'ORDER', trip.orderId), content };
        }
        return { activity, notice, customerId: trip.customerId, orderId: trip.orderId };
      });
      if (created.notice) {
        const { id, content } = created.notice;
        await this.publish('care_activity', async () => {
          this.realtime.emitToUsers([created.customerId], 'notification:new', { id, content, createdAt: new Date().toISOString(), eventType: 'CARE_ACTIVITY', relatedType: 'ORDER', relatedId: created.orderId });
        });
      }
      return created.activity;
    } catch (error) {
      await Promise.all(saved.map(file => removeFile(file.key)));
      if (isDuplicateKey(error)) {
        const existing = await replay();
        if (existing) return existing;
      }
      throw error;
    }
  }

  /**
   * Customer xem nhật ký chăm sóc (cho ăn / uống nước / nghỉ chân) của đơn mình. Cùng điều kiện hiển thị với timeline khách:
   * chỉ khi kế hoạch đã duyệt và đơn READY / IN_TRANSIT / DELIVERED; trước đó trả danh sách rỗng.
   */
  async getCustomerCareActivities(account: User, rawOrderId: string): Promise<ICareActivityList> {
    const orderId = await this.requireOwnOrder(account, rawOrderId);
    const header = (await this.repository.findOrderForTimeline(orderId))!;
    const visible = header.tripId !== null && header.planStatus === PlanStatus.APPROVED
      && [OrderStatus.READY, OrderStatus.IN_TRANSIT, OrderStatus.DELIVERED].includes(header.orderStatus);
    const activities = visible ? await this.careActivitiesWithPhotos(this.repository, await this.repository.getCareActivities(header.tripId!)) : [];
    const lastFeed = visible ? await this.repository.getLastFeedByHorse(header.tripId!) : [];
    return { activities, summary: careSummary(activities, lastFeed) };
  }

  async getCareActivities(account: User, rawTripId: string, rawQuery: unknown): Promise<ICareActivityList> {
    const tripId = parse(legIdSchema, rawTripId);
    const rawRange = (rawQuery ?? {}) as Record<string, unknown>;
    const query = parse(careRangeSchema, { from: rawRange.from, to: rawRange.to });
    // Customer bị chặn bằng vai trò (403); người ngoài phạm vi chuyến nhận 404.
    await this.authorizeTrip(this.repository, account, tripId, [Role.MANAGER, Role.COORDINATOR, Role.SPECIALIST, Role.DRIVER_ESCORT]);
    const range = query.from && query.to ? { from: new Date(query.from), to: new Date(query.to) } : undefined;
    const activities = await this.careActivitiesWithPhotos(this.repository, await this.repository.getCareActivities(tripId, range));
    // Chuyến chạy qua đêm: "lần cho ăn gần nhất" nhìn toàn chuyến, không bị cắt theo from/to.
    return { activities, summary: careSummary(activities, await this.repository.getLastFeedByHorse(tripId)) };
  }

  async createIncident(account: User, rawTripId: string, body: unknown, files: Upload[] = []): Promise<IIncident> {
    if (account.role !== Role.DRIVER_ESCORT) {
      throw new ForbiddenException('Chỉ tài xế / người hộ tống được phân công mới được báo sự cố.');
    }
    const tripId = parse(legIdSchema, rawTripId);
    const input = parse(createIncidentSchema, normalizeForm(body));
    // Kiểm tra phân công trước mọi kiểm tra nội dung: người ngoài chuyến luôn nhận 404, không biết thêm gì về chuyến.
    await this.authorizeTrip(this.repository, account, tripId, [Role.DRIVER_ESCORT]);
    // G2: gửi lại cùng mục hàng chờ thì trả sự cố đã có, không báo lại cho điều phối.
    const replay = async (): Promise<IIncident | null> => {
      if (!input.clientRequestId) return null;
      const id = await this.repository.findIncidentByClientRequest(String(account.id), input.clientRequestId, tripId);
      const row = id ? await this.repository.getIncidentById(id) : null;
      if (!row) return null;
      const [{ orderId: _o, orderCode: _c, routeLabel: _r, reporterRole: _p, ...incident }] = await this.toIncidents(this.repository, [row]);
      return incident;
    };
    const replayed = await replay();
    if (replayed) return replayed;
    assertPhotos(files);
    // Sự cố giao ngựa thường không có gì để chụp (người nhận không nghe máy), ảnh là tùy chọn.
    if (PHOTO_REQUIRED.INCIDENT && !files.length && input.incidentType !== IncidentType.DELIVERY_ISSUE) {
      throw new BadRequestException('Cần ít nhất 1 ảnh hiện trường để điều phối viên xử lý sự cố.');
    }
    if (input.captions.length > files.length) {
      throw new BadRequestException('Số nhãn ảnh không được nhiều hơn số ảnh.');
    }

    const saved: StoredFile[] = [];
    try {
      saved.push(...(await saveFiles(files)));
      const created = await this.repository.transaction(async repo => {
        const trip = await this.authorizeTrip(repo, account, tripId, [Role.DRIVER_ESCORT]);
        // 5.4: cho báo sự cố cả lúc chuẩn bị khởi hành (chất ngựa lên xe, trước giờ chạy).
        if (trip.orderStatus !== OrderStatus.READY && trip.orderStatus !== OrderStatus.IN_TRANSIT) {
          throw new ConflictException('Chỉ báo sự cố khi chuyến sẵn sàng khởi hành (READY) hoặc đang vận chuyển (IN_TRANSIT).');
        }
        if (input.legId && !(await repo.legBelongsToTrip(input.legId, tripId))) {
          throw new BadRequestException('Chặng không thuộc chuyến này.');
        }
        if (input.horseId && !(await repo.checkHorseBelongsToOrder(input.horseId, trip.orderId))) {
          throw new BadRequestException('Ngựa không thuộc đơn hàng của chuyến này.');
        }

        // 5.1: mức đỏ hoặc y tế ngựa là khẩn cấp cao; không tự đổi lộ trình/chặng (BR-INC-03).
        const urgency = input.severity === IncidentSeverity.RED || input.incidentType === IncidentType.HORSE_MEDICAL
          ? IncidentUrgency.HIGH : IncidentUrgency.NORMAL;
        const subType = input.subType || null;
        const incidentId = await repo.insertIncident({
          tripId, legId: input.legId ?? null, horseId: input.horseId ?? null, incidentType: input.incidentType, description: input.description,
          urgency, severity: input.severity, subType, damageTarget: input.damageTarget ?? null,
          latitude: input.latitude ?? null, longitude: input.longitude ?? null, locationText: input.locationText || null,
          reportedBy: String(account.id), reportedAt: new Date().toISOString(), clientRequestId: input.clientRequestId ?? null,
        });
        for (const [index, file] of saved.entries()) {
          await repo.insertAttachmentRecord(file.name, file.type, file.size, file.key, String(account.id), null, incidentId, input.captions[index] || null);
        }
        await repo.audit(
          String(account.id), 'INCIDENT', incidentId, 'REPORT_INCIDENT', null,
          JSON.stringify({
            tripId, legId: input.legId ?? null, horseId: input.horseId ?? null, incidentType: input.incidentType, urgency,
            severity: input.severity, subType, damageTarget: input.damageTarget,
          })
        );
        // Thông báo gắn với sự cố (related_type INCIDENT) để từ chuông mở thẳng sự cố đó.
        const content = `${urgency === IncidentUrgency.HIGH ? '[KHẨN] ' : ''}Sự cố ${INCIDENT_LABELS[input.incidentType]} · đơn ${trip.orderCode}: ${input.description.slice(0, 200)}`;
        const { plannerId, managerIds } = await repo.getIncidentRecipients(tripId);
        const notices: { userId: string; id: string }[] = [];
        for (const userId of new Set([plannerId, ...managerIds].filter(Boolean))) {
          notices.push({ userId, id: await repo.notify(userId, 'INCIDENT_REPORTED', content, 'INCIDENT', incidentId) });
        }
        // Khách của đơn và tổ lái còn lại trên chuyến cũng được báo (popup đỏ trên app). Thông báo gắn với ĐƠN để mở màn theo dõi chuyến;
        // socket `notification:new` cho các thông báo này do NotificationRelay phát.
        const others = await repo.getIncidentAudience(tripId, String(account.id));
        const publicContent = `Sự cố ${INCIDENT_LABELS[input.incidentType]} trên chuyến của đơn ${trip.orderCode}: ${input.description.slice(0, 200)}`;
        for (const userId of others) await repo.notify(userId, 'INCIDENT_REPORTED', publicContent, 'ORDER', trip.orderId);

        const [detail] = await this.toIncidents(repo, [(await repo.getIncidentById(incidentId))!]);
        return { detail, plannerId, notices, content };
      });
      await this.publish('incident_reported', async () => {
        if (created.plannerId) this.realtime.emitToUsers([created.plannerId], 'tracking:incident_reported', { incident: created.detail });
        const createdAt = new Date().toISOString();
        for (const notice of created.notices) {
          this.realtime.emitToUsers([notice.userId], 'notification:new', {
            id: notice.id, content: created.content, createdAt, eventType: 'INCIDENT_REPORTED', relatedType: 'INCIDENT', relatedId: created.detail.id,
          });
        }
      });
      const { orderId: _o, orderCode: _c, routeLabel: _r, reporterRole: _p, ...incident } = created.detail;
      return incident;
    } catch (error) {
      await Promise.all(saved.map(file => removeFile(file.key)));
      if (isDuplicateKey(error)) {
        const existing = await replay();
        if (existing) return existing;
      }
      throw error;
    }
  }

  async getTripIncidents(account: User, rawTripId: string): Promise<IIncident[]> {
    const tripId = parse(legIdSchema, rawTripId);
    await this.authorizeTrip(this.repository, account, tripId, [Role.MANAGER, Role.COORDINATOR, Role.DRIVER_ESCORT]);
    return this.loadIncidents(this.repository, tripId);
  }

  /**
   * Điều phối viên xử lý sự cố (2 bước): ACKNOWLEDGED = "Gửi hướng xử lý" (gửi được nhiều lần, kèm thời gian chờ dự kiến),
   * CLOSED = "Đã xử lý xong". Mỗi lần ghi một dòng incident_responses; cả tổ lái của chuyến nhận thông báo realtime.
   */
  async updateIncident(account: User, rawIncidentId: string, body: unknown): Promise<ICoordinatorIncident> {
    if (account.role !== Role.COORDINATOR) {
      throw new ForbiddenException('Chỉ Điều phối viên phụ trách mới được tiếp nhận hoặc đóng sự cố.');
    }
    const incidentId = parse(legIdSchema, rawIncidentId);
    const input = parse(patchIncidentSchema, body);
    const note = input.handlingNote!.trim();
    const waitMinutes = input.status === IncidentStatus.CLOSED ? null : input.waitMinutes ?? null;
    const closing = input.status === IncidentStatus.CLOSED;

    const result = await this.repository.transaction(async repo => {
      const incident = await repo.findIncident(incidentId);
      if (!incident || incident.plannedBy !== String(account.id)) {
        throw new NotFoundException('Không tìm thấy sự cố.');
      }
      if (incident.status === IncidentStatus.CLOSED) {
        throw new ConflictException('Sự cố đã đóng, không thể cập nhật.');
      }

      await repo.updateIncidentStatus(incidentId, input.status, String(account.id), note);
      await repo.insertIncidentResponse(incidentId, closing ? 'RESOLVED' : 'RESPONSE', note, waitMinutes, String(account.id));
      await repo.audit(
        String(account.id), 'INCIDENT', incidentId, 'UPDATE_INCIDENT',
        JSON.stringify({ status: incident.status }),
        JSON.stringify({ status: input.status, handlingNote: note, waitMinutes })
      );
      const expected = waitMinutes ? ` Dự kiến xử lý xong lúc ${hhmmVN.format(new Date(Date.now() + waitMinutes * 60_000))}.` : '';
      const content = closing ? `Sự cố #${incidentId} đã xử lý xong: ${note}` : `Điều phối viên phản hồi sự cố #${incidentId}: ${note}.${expected}`;
      const crew = [...new Set([incident.reportedBy, ...(await repo.getTripCrewIds(incident.tripId))])];
      for (const userId of crew) await repo.notify(userId, closing ? 'INCIDENT_CLOSED' : 'INCIDENT_ACKNOWLEDGED', content, 'TRIP', incident.tripId);

      const [saved] = await this.toIncidents(repo, [(await repo.getIncidentById(incidentId))!]);
      return { saved, crew, tripId: incident.tripId };
    });
    await this.publish('incident_updated', async () => {
      const latest = result.saved.responses[result.saved.responses.length - 1];
      this.realtime.emitToUsers(result.crew, 'tracking:incident_updated', {
        incidentId, tripId: result.tripId, status: result.saved.status, handlingNote: result.saved.handlingNote ?? null,
        waitMinutes: latest?.waitMinutes ?? null, expectedAt: latest?.expectedAt ?? null,
      });
      await this.emitNewNotifications(result.crew, closing ? 'INCIDENT_CLOSED' : 'INCIDENT_ACKNOWLEDGED', result.tripId);
    });
    return result.saved;
  }

  async createAlert(account: User, rawTripId: string, body: unknown): Promise<IAlert> {
    if (account.role !== Role.COORDINATOR) {
      throw new ForbiddenException('Chỉ Điều phối viên phụ trách mới được phát cảnh báo.');
    }
    const tripId = parse(legIdSchema, rawTripId);
    const input = parse(createAlertSchema, body);

    const saved = await this.repository.transaction(async repo => {
      const trip = await this.authorizeTrip(repo, account, tripId, [Role.COORDINATOR]);
      if (trip.orderStatus !== OrderStatus.READY && trip.orderStatus !== OrderStatus.IN_TRANSIT) {
        throw new ConflictException('Chỉ phát cảnh báo cho chuyến đang chuẩn bị xuất phát hoặc đang vận chuyển.');
      }

      const alertId = await repo.insertAlert(tripId, input.alertType, input.content, String(account.id), new Date().toISOString());
      await repo.audit(
        String(account.id), 'ALERT', alertId, 'SEND_ALERT', null,
        JSON.stringify({ tripId, alertType: input.alertType })
      );
      await repo.notifyCrewAndManagers(tripId, 'TRIP_ALERT', `Cảnh báo ${ALERT_LABELS[input.alertType]} chuyến ${tripId} (đơn ${trip.orderCode}): ${input.content}`, true);

      const alerts = await this.loadAlerts(repo, tripId);
      return alerts.find(alert => alert.id === alertId)!;
    });
    await this.publish('alert', async () => {
      const crew = await this.repository.getTripCrewIds(tripId);
      this.realtime.emitToUsers(crew, 'tracking:alert', {
        alertId: saved.id, tripId, alertType: saved.alertType, content: saved.content, sentByName: saved.sentByName, sentAt: saved.sentAt,
      });
      await this.emitNewNotifications(crew, 'TRIP_ALERT', tripId);
    });
    return saved;
  }

  async getTripAlerts(account: User, rawTripId: string): Promise<IAlert[]> {
    const tripId = parse(legIdSchema, rawTripId);
    await this.authorizeTrip(this.repository, account, tripId, [Role.MANAGER, Role.COORDINATOR, Role.SPECIALIST, Role.DRIVER_ESCORT]);
    return this.loadAlerts(this.repository, tripId, String(account.id));
  }

  async getAttachmentFile(account: User, rawId: string): Promise<{ buffer: Buffer; originalName: string; fileType: 'PDF' | 'JPG' | 'PNG' }> {
    const id = parse(legIdSchema, rawId);
    const attachment = await this.repository.findAttachment(id);
    if (!attachment) throw new NotFoundException('Không tìm thấy tệp đính kèm.');
    if (account.role === Role.CUSTOMER) {
      // Khách chỉ xem ảnh của báo cáo đã gửi, ảnh nhật ký chăm sóc và ảnh bằng chứng mốc hành trình của đơn mình.
      const visible = attachment.horseLogId ? await this.repository.isReportPhotoVisibleToCustomer(attachment.id, String(account.id))
        : attachment.careActivityId ? await this.repository.isCarePhotoVisibleToCustomer(attachment.id, String(account.id))
        : (attachment.legMilestoneId || attachment.waypointCheckinId) ? await this.repository.isJourneyPhotoVisibleToCustomer(attachment.id, String(account.id))
        : false;
      if (!visible) {
        throw new NotFoundException('Không tìm thấy tệp đính kèm.');
      }
      return { buffer: await loadFile(attachment.storagePath), originalName: attachment.originalName, fileType: attachment.fileType };
    }
    // Ảnh của nháp chỉ người tạo xem được.
    if (attachment.reportStatus === HorseReportStatus.DRAFT && attachment.logCreatedBy !== String(account.id)) {
      throw new NotFoundException('Không tìm thấy tệp đính kèm.');
    }
    // Ảnh nhật ký ngựa: cả Specialist được xem; ảnh sự cố chỉ Manager/Coordinator/Driver.
    const allowed = attachment.incidentId
      ? [Role.MANAGER, Role.COORDINATOR, Role.DRIVER_ESCORT]
      : [Role.MANAGER, Role.COORDINATOR, Role.SPECIALIST, Role.DRIVER_ESCORT];
    try {
      await this.authorizeTrip(this.repository, account, attachment.tripId, allowed);
    } catch (error) {
      if (error instanceof ForbiddenException) throw new NotFoundException('Không tìm thấy tệp đính kèm.');
      throw error;
    }
    return { buffer: await loadFile(attachment.storagePath), originalName: attachment.originalName, fileType: attachment.fileType };
  }

  // ─── Giai đoạn 3: timeline và dashboard vận hành ──────────────────────────────

  /** Customer xem tiến độ đơn của mình. Đơn của người khác trả 404 như đơn không tồn tại (BR-SEC-01). */
  async getOrderTimeline(account: User, rawOrderId: string): Promise<IOrderTimeline> {
    if (account.role !== Role.CUSTOMER) {
      throw new ForbiddenException('Chỉ khách hàng mới xem timeline theo đơn hàng của mình.');
    }
    const orderId = parse(legIdSchema, rawOrderId);
    const header = await this.repository.findOrderForTimeline(orderId);
    if (!header || header.customerId !== String(account.id)) {
      throw new NotFoundException('Không tìm thấy đơn hàng.');
    }

    // Kế hoạch nháp/chờ duyệt chưa phải thông tin vận chuyển cam kết với khách.
    const visible = header.tripId !== null && header.planStatus === PlanStatus.APPROVED
      && [OrderStatus.READY, OrderStatus.IN_TRANSIT, OrderStatus.DELIVERED].includes(header.orderStatus);
    const legRows = visible ? await this.repository.getTripLegs(header.tripId!) : [];
    const milestones = await this.repository.getLegMilestones(legRows.map(l => l.id));
    const checkins = await this.repository.getWaypointCheckins(legRows.map(l => l.id));
    const { photosByMilestone, photosByCheckin } = await this.loadJourneyPhotoMaps(milestones, checkins);
    const now = Date.now();

    const legs: ITimelineLeg[] = legRows.map(leg => {
      const own = milestones.filter(m => m.legId === leg.id);
      const latest = own[own.length - 1];
      return {
        seqNo: leg.seqNo,
        fromLocationName: leg.fromLocationName,
        toLocationName: leg.toLocationName,
        plannedDepartureAt: leg.plannedDepartureAt.toISOString(),
        plannedArrivalAt: leg.plannedArrivalAt.toISOString(),
        status: leg.status,
        actualDepartureAt: leg.actualDepartureAt ? leg.actualDepartureAt.toISOString() : null,
        actualArrivalAt: leg.actualArrivalAt ? leg.actualArrivalAt.toISOString() : null,
        milestones: own.map(m => ({ milestoneType: m.milestoneType, occurredAt: m.occurredAt.toISOString(), recordedByName: m.recordedByName, photos: photosByMilestone.get(m.id) ?? [] })),
        waypointCheckins: checkins.filter(c => c.legId === leg.id).map(c => waypointCheckinView(c, photosByCheckin)),
        latestMilestone: latest ? latest.milestoneType : null,
        latestMilestoneAt: latest ? latest.occurredAt.toISOString() : null,
        lastUpdatedByName: leg.updatedByName,
        lastUpdatedAt: leg.updatedAt ? leg.updatedAt.toISOString() : null,
        isOverdue: isLegOverdue(leg, now),
      };
    });
    const last = latestUpdate(legRows);

    return {
      orderId: header.orderId,
      orderCode: header.orderCode,
      orderStatus: header.orderStatus,
      plannedDepartureAt: visible && header.plannedDepartureAt ? header.plannedDepartureAt.toISOString() : null,
      plannedArrivalAt: visible && header.plannedArrivalAt ? header.plannedArrivalAt.toISOString() : null,
      lastUpdatedAt: last.at,
      lastUpdatedByName: last.byName,
      legs,
    };
  }

  /** Timeline nội bộ: chặng (kế hoạch vs thực tế), nhật ký ngựa, sự cố và cảnh báo của một chuyến. */
  async getTripTimeline(account: User, rawTripId: string): Promise<ITripTimeline> {
    const tripId = parse(legIdSchema, rawTripId);
    const trip = await this.authorizeTrip(this.repository, account, tripId, [Role.DRIVER_ESCORT, Role.COORDINATOR, Role.MANAGER, Role.SPECIALIST]);

    const legRows = await this.repository.getTripLegs(tripId);
    const milestones = await this.repository.getLegMilestones(legRows.map(l => l.id));
    const checkins = await this.repository.getWaypointCheckins(legRows.map(l => l.id));
    const { photosByMilestone, photosByCheckin } = await this.loadJourneyPhotoMaps(milestones, checkins);
    const now = Date.now();
    const last = latestUpdate(legRows);

    return {
      tripId: trip.id,
      orderId: trip.orderId,
      orderCode: trip.orderCode,
      orderStatus: trip.orderStatus,
      planStatus: trip.planStatus,
      plannedDepartureAt: trip.plannedDepartureAt ? trip.plannedDepartureAt.toISOString() : null,
      plannedArrivalAt: trip.plannedArrivalAt ? trip.plannedArrivalAt.toISOString() : null,
      lastUpdatedAt: last.at,
      lastUpdatedByName: last.byName,
      legs: legRows.map(leg => ({ ...mapLegWithMilestones(leg, milestones, checkins, photosByMilestone, photosByCheckin), isOverdue: isLegOverdue(leg, now) })),
      horseLogs: await this.loadHorseLogs(this.repository, tripId, String(account.id)),
      incidents: account.role === Role.SPECIALIST ? [] : await this.loadIncidents(this.repository, tripId),
      alerts: await this.loadAlerts(this.repository, tripId, String(account.id)),
    };
  }

  /** Dashboard vận hành: chuyến đang chạy hoặc còn sự cố chưa đóng. Manager và Specialist (chỉ đọc) xem tất cả, Coordinator chỉ chuyến mình lập. */
  async getActiveTrips(account: User): Promise<IActiveTrips> {
    if (account.role !== Role.MANAGER && account.role !== Role.COORDINATOR && account.role !== Role.SPECIALIST) {
      throw new ForbiddenException('Chỉ Quản lý, Điều phối viên hoặc Chuyên viên hồ sơ mới xem dashboard vận hành.');
    }
    const trips = await this.repository.getActiveTrips(account.role === Role.COORDINATOR ? String(account.id) : null, ACTIVE_TRIPS_LIMIT);
    const tripIds = trips.map(t => t.tripId);
    const [legRows, incidentCounts] = await Promise.all([
      this.repository.getLegsForTrips(tripIds),
      this.repository.getOpenIncidentCounts(tripIds),
    ]);
    const now = Date.now();

    const items: IActiveTripItem[] = trips.map(trip => {
      const legs = legRows.filter(l => l.tripId === trip.tripId);
      const counts = incidentCounts.find(c => c.tripId === trip.tripId);
      const current = legs.find(l => l.status === LegStatus.MOVING || l.status === LegStatus.AT_STOP)
        ?? legs.find(l => l.status !== LegStatus.COMPLETED);
      const last = latestUpdate(legs);
      return {
        tripId: trip.tripId,
        orderId: trip.orderId,
        orderCode: trip.orderCode,
        orderStatus: trip.orderStatus,
        customerName: trip.customerName,
        plannedDepartureAt: trip.plannedDepartureAt ? trip.plannedDepartureAt.toISOString() : null,
        plannedArrivalAt: trip.plannedArrivalAt ? trip.plannedArrivalAt.toISOString() : null,
        legCount: legs.length,
        completedLegs: legs.filter(l => l.status === LegStatus.COMPLETED).length,
        currentLeg: current
          ? { seqNo: current.seqNo, fromLocationName: current.fromLocationName, toLocationName: current.toLocationName, status: current.status }
          : null,
        openIncidents: counts?.open ?? 0,
        highUrgencyOpenIncidents: counts?.high ?? 0,
        isOverdue: trip.orderStatus === OrderStatus.IN_TRANSIT && legs.some(l => isLegOverdue(l, now)),
        lastUpdatedAt: last.at,
        lastUpdatedByName: last.byName,
      };
    });

    // Khẩn cấp lên đầu, rồi chuyến trễ, rồi chuyến mới nhất.
    items.sort((a, b) =>
      b.highUrgencyOpenIncidents - a.highUrgencyOpenIncidents
      || Number(b.isOverdue) - Number(a.isOverdue)
      || Number(b.tripId) - Number(a.tripId)
    );

    return {
      summary: {
        inTransit: items.filter(i => i.orderStatus === OrderStatus.IN_TRANSIT).length,
        openIncidents: items.reduce((sum, i) => sum + i.openIncidents, 0),
        overdueTrips: items.filter(i => i.isOverdue).length,
      },
      items,
    };
  }

  private async loadHorseLogs(repo: TrackingRepository, tripId: string, viewerId: string): Promise<IHorseLog[]> {
    const rows = await repo.getTripHorseLogs(tripId, viewerId);
    const attachments = await repo.getHorseLogAttachments(rows.map(row => row.id));
    return rows.map(row => ({
      id: row.id,
      horseId: row.horseId,
      horseName: row.horseName,
      legId: row.legId,
      conditionStatus: row.conditionStatus,
      note: row.note,
      loggedAt: row.loggedAt.toISOString(),
      createdBy: row.createdBy,
      createdByName: row.createdByName,
      createdByCrewRole: row.createdByCrewRole ?? null,
      correctsLogId: row.correctsLogId,
      bodyTempC: row.bodyTempC === null || row.bodyTempC === undefined ? null : Number(row.bodyTempC),
      heartRateBpm: row.heartRateBpm ?? null,
      appetite: row.appetite ?? null,
      customerNote: row.customerNote ?? null,
      reportStatus: row.reportStatus ?? null,
      sendToCustomer: Boolean(Number(row.sendToCustomer ?? 0)),
      sentAt: row.sentAt ? row.sentAt.toISOString() : null,
      customerViewedAt: row.customerViewedAt ? row.customerViewedAt.toISOString() : null,
      attachments: attachments.filter(a => a.horseLogId === row.id).map(toAttachment),
    }));
  }

  private async loadIncidents(repo: TrackingRepository, tripId: string): Promise<IIncident[]> {
    return (await this.toIncidents(repo, await repo.getTripIncidents(tripId))).map(({ orderId: _o, orderCode: _c, routeLabel: _r, reporterRole: _p, ...incident }) => incident);
  }

  /** Sự cố kèm ảnh và lịch sử phản hồi (một truy vấn cho mỗi loại, dùng cho cả danh sách). */
  private async toIncidents(repo: TrackingRepository, rows: import('./tracking.dto').IncidentRow[]): Promise<ICoordinatorIncident[]> {
    const ids = rows.map(row => row.id);
    const [attachments, responses] = await Promise.all([repo.getIncidentAttachments(ids), repo.getIncidentResponses(ids)]);
    return rows.map(row => ({
      id: row.id, tripId: row.tripId, legId: row.legId, horseId: row.horseId, horseName: row.horseName,
      incidentType: row.incidentType, description: row.description, urgency: row.urgency,
      // Rows written before the D2 fields existed (and test doubles) may lack them entirely.
      severity: row.severity ?? null,
      subType: row.subType ?? null,
      damageTarget: row.damageTarget ?? null,
      latitude: row.latitude ?? null,
      longitude: row.longitude ?? null,
      locationText: row.locationText ?? null,
      status: row.status, reportedBy: row.reportedBy, reportedByName: row.reportedByName,
      reportedAt: row.reportedAt.toISOString(),
      receivedBy: row.receivedBy ?? null,
      handlingNote: row.handlingNote ?? null,
      closedAt: row.closedAt ? row.closedAt.toISOString() : null,
      attachments: attachments.filter(a => a.incidentId === row.id).map(toAttachment),
      responses: responses.filter(r => r.incidentId === row.id).map(toIncidentResponse),
      orderId: row.orderId ?? '',
      orderCode: row.orderCode ?? '',
      routeLabel: [row.fromName, row.toName].filter(Boolean).join(' → '),
      reporterRole: row.reporterRole ?? null,
    }));
  }

  /** Trang "Xử lý sự cố": Coordinator thấy sự cố các chuyến mình phụ trách, Manager thấy tất cả. */
  async getCoordinatorIncidents(account: User, rawQuery: unknown): Promise<ICoordinatorIncident[]> {
    if (account.role !== Role.COORDINATOR && account.role !== Role.MANAGER) {
      throw new ForbiddenException('Chỉ Điều phối viên hoặc Quản lý mới xem danh sách sự cố.');
    }
    const { scope } = parse(incidentScopeSchema, rawQuery ?? {});
    const plannerId = account.role === Role.COORDINATOR ? String(account.id) : null;
    return this.toIncidents(this.repository, await this.repository.getCoordinatorIncidents(plannerId, scope));
  }

  async getIncident(account: User, rawIncidentId: string): Promise<ICoordinatorIncident> {
    if (account.role !== Role.COORDINATOR && account.role !== Role.MANAGER) {
      throw new ForbiddenException('Chỉ Điều phối viên hoặc Quản lý mới xem chi tiết sự cố.');
    }
    const incidentId = parse(legIdSchema, rawIncidentId);
    const row = await this.repository.getIncidentById(incidentId);
    if (!row) throw new NotFoundException('Không tìm thấy sự cố.');
    await this.authorizeTrip(this.repository, account, row.tripId, [Role.COORDINATOR, Role.MANAGER]);
    const [incident] = await this.toIncidents(this.repository, [row]);
    return incident;
  }

  /** `recipientId`: người xem (để ghép thông báo của chính họ); bỏ trống thì `notificationId` là null. */
  private async loadAlerts(repo: TrackingRepository, tripId: string, recipientId: string | null = null): Promise<IAlert[]> {
    const rows = await repo.getTripAlerts(tripId, recipientId);
    return rows.map(row => ({
      id: row.id, tripId: row.tripId, alertType: row.alertType, content: row.content, sentBy: row.sentBy, sentByName: row.sentByName,
      sentAt: row.sentAt.toISOString(),
      notificationId: row.notificationId ?? null,
      notificationRead: row.notificationId ? Boolean(Number(row.notificationRead ?? 0)) : null,
    }));
  }

  // ─── Bản đồ chuyến + GPS (kế hoạch Bước 4 + 6) ──────────────────────────────

  /**
   * Bản đồ một chuyến: Driver/Escort được phân công, Coordinator chuyến mình lập, Manager, Specialist (quyết định #4:
   * Specialist và Manager xem GPS mọi chuyến). Customer không gọi API này. Không trả sự cố, nên Specialist không bị lọc thêm.
   */
  async getTripMap(account: User, rawTripId: string): Promise<ITripMap> {
    const tripId = parse(legIdSchema, rawTripId);
    const trip = await this.authorizeTrip(this.repository, account, tripId, [Role.DRIVER_ESCORT, Role.COORDINATOR, Role.MANAGER, Role.SPECIALIST]);
    const [legs, latest, speedLimitKmh] = await Promise.all([
      this.repository.getTripMapLegs(tripId),
      this.repository.getLatestPosition(tripId),
      this.repository.getSpeedLimitKmh(),
    ]);
    const routes = new Map<string, ResolvedRoute | null>();
    await Promise.all(legs.map(async leg => {
      const { from, to } = legEnds(leg);
      if (leg.routeCoordinates?.length) {
        routes.set(leg.id,{mode:'ROAD',coordinates:leg.routeCoordinates,distanceKm:(leg.routeDistanceM ?? 0)/1000});
      } else {
        routes.set(leg.id, from && to ? await this.routes.route(leg.fromId, leg.toId, from, to, modeForVehicle(leg.vehicleType)) : null);
      }
    }));
    const checkins = await this.repository.getWaypointCheckins(legs.map(leg => leg.id));
    return buildTripMap({ trip: { id: trip.id, orderCode: trip.orderCode, orderStatus: trip.orderStatus }, legs, routes, latest, speedLimitKmh, now: Date.now(), checkins });
  }

  /**
   * Bản đồ cho khách chủ đơn: tuyến, điểm dừng và vị trí xe **theo mốc tài xế đã ghi**, không dùng GPS (khách không xem GPS).
   * Xe đứng ở điểm cuối cùng đã tới: chưa xuất phát / vừa xuất phát → điểm đầu chặng; đã đến / hoàn thành → điểm cuối chặng.
   * Chỉ có dữ liệu khi kế hoạch đã duyệt và đơn READY / IN_TRANSIT / DELIVERED; trước đó 404 như chưa có hành trình.
   */
  async getCustomerOrderMap(account: User, rawOrderId: string): Promise<ITripMap> {
    const orderId = await this.requireOwnOrder(account, rawOrderId);
    const header = (await this.repository.findOrderForTimeline(orderId))!;
    const visible = header.tripId !== null && header.planStatus === PlanStatus.APPROVED
      && [OrderStatus.READY, OrderStatus.IN_TRANSIT, OrderStatus.DELIVERED].includes(header.orderStatus);
    if (!visible) throw new NotFoundException('Hành trình chưa sẵn sàng để hiển thị.');
    const tripId = header.tripId!;
    const legs = await this.repository.getTripMapLegs(tripId);
    const routes = new Map<string, ResolvedRoute | null>();
    await Promise.all(legs.map(async leg => {
      const { from, to } = legEnds(leg);
      if (leg.routeCoordinates?.length) routes.set(leg.id, { mode: 'ROAD', coordinates: leg.routeCoordinates, distanceKm: (leg.routeDistanceM ?? 0) / 1000 });
      else routes.set(leg.id, from && to ? await this.routes.route(leg.fromId, leg.toId, from, to, modeForVehicle(leg.vehicleType)) : null);
    }));
    const checkins = await this.repository.getWaypointCheckins(legs.map(leg => leg.id));
    const map = buildTripMap({ trip: { id: tripId, orderCode: header.orderCode, orderStatus: header.orderStatus }, legs, routes, latest: undefined, speedLimitKmh: null, now: Date.now(), checkins });
    // Chặng đang chạy (MOVING): khách không thấy ước tính theo giờ; xe đứng ở mốc gần nhất tài xế đã ghi:
    // điểm nghỉ, cửa khẩu vừa check-in, hoặc điểm xuất phát của chặng.
    const moving = legs.findIndex(leg => leg.status === LegStatus.MOVING);
    const line = moving >= 0 ? routes.get(legs[moving].id)?.coordinates : null;
    if (moving >= 0 && line?.length) {
      const leg = legs[moving];
      const progress = checkpointProgress(leg, line as LngLat[], checkins);
      const last = progress?.last ?? null;
      const departed = leg.actualDepartureAt ? ` lúc ${VN_CLOCK.format(leg.actualDepartureAt)}` : '';
      const point = last?.point ?? line[0];
      map.position = { source: 'ESTIMATED', lng: point[0], lat: point[1], asOf: (last?.at ?? leg.actualDepartureAt ?? new Date()).toISOString(), legId: leg.id,
        label: last
          ? `Đã qua ${last.name} lúc ${VN_CLOCK.format(last.at)}, đang trên đường đến ${progress!.nextName}`
          : `Đã xuất phát từ ${leg.fromName}${departed}, đang trên đường đến ${leg.toName}` };
      const rest = map.legs.slice(moving).map(item => item.distanceKm);
      map.remainingKm = rest.every(km => km !== null)
        ? Math.round((rest.reduce<number>((sum, km) => sum + (km ?? 0), 0) - (rest[0] ?? 0) * (last?.fraction ?? 0)) * 10) / 10 : null;
    }
    // Khách không thấy cảnh báo kỹ thuật của bản đồ nội bộ.
    return { ...map, latestPosition: null, speedLimitKmh: null, warnings: [] };
  }

  /**
   * Nhận lô vị trí từ Driver/Escort được phân công. Chỉ khi đơn IN_TRANSIT, có chặng đang MOVING/AT_STOP và chặng đó
   * không phải chặng bay (409). Gửi lại cùng `recordedAt` không tạo bản ghi trùng (INSERT IGNORE theo khóa duy nhất).
   */
  async recordPositions(account: User, rawTripId: string, body: unknown): Promise<ITripPositionBatchResult> {
    if (account.role !== Role.DRIVER_ESCORT) {
      throw new ForbiddenException('Chỉ tài xế / người hộ tống được phân công mới gửi vị trí.');
    }
    const tripId = parse(legIdSchema, rawTripId);
    const input = parse(positionsBatchSchema, body);
    const trip = await this.authorizeTrip(this.repository, account, tripId, [Role.DRIVER_ESCORT]);
    const assignment = await this.repository.getDriverAssignment(tripId, String(account.id));
    if (assignment?.role !== CrewRole.DRIVER && assignment?.role !== CrewRole.ESCORT) {
      throw new ForbiddenException('Chỉ tài xế hoặc hộ tống được phân công mới gửi vị trí chuyến này.');
    }
    if (trip.orderStatus !== OrderStatus.IN_TRANSIT) {
      throw new ConflictException('Chỉ nhận vị trí khi chuyến đang vận chuyển (IN_TRANSIT).');
    }
    const legs = await this.repository.getTripMapLegs(tripId);
    const leg = legs.find(item => item.status === LegStatus.MOVING || item.status === LegStatus.AT_STOP);
    if (!leg) throw new ConflictException('Chưa có chặng nào đang chạy để gắn vị trí.');
    if (modeForVehicle(leg.vehicleType) === 'AIR') {
      throw new ConflictException('Chặng bay không nhận GPS; vị trí được ước tính theo kế hoạch.');
    }
    const accepted = await this.repository.insertPositions(tripId, leg.id, String(account.id), input.points.map(point => ({
      latitude: point.latitude,
      longitude: point.longitude,
      accuracyM: point.accuracyM ?? null,
      speedMps: point.speedMps ?? null,
      headingDeg: point.headingDeg ?? null,
      recordedAt: new Date(point.recordedAt),
    })));
    return { legId: leg.id, accepted, duplicates: input.points.length - accepted };
  }

  /** Vệt đường đã đi (tối đa 500 điểm mới nhất sau `since`). Cùng quyền với bản đồ chuyến. */
  async getTrackPoints(account: User, rawTripId: string, query: unknown): Promise<ITripTrackPoint[]> {
    const tripId = parse(legIdSchema, rawTripId);
    const { since } = parse(trackQuerySchema, query);
    await this.authorizeTrip(this.repository, account, tripId, [Role.DRIVER_ESCORT, Role.COORDINATOR, Role.MANAGER, Role.SPECIALIST]);
    const rows = await this.repository.getTrackPoints(tripId, since ? new Date(since) : null, MAX_TRACK_POINTS);
    return rows.map(row => {
      const point = toLatestPosition(row, Date.now())!;
      return { lat: point.lat, lng: point.lng, speedKmh: point.speedKmh, recordedAt: point.recordedAt, legId: point.legId };
    });
  }

  /** Xóa vị trí cũ hơn TRACK_POSITION_RETENTION_DAYS (dữ liệu cá nhân); chạy mỗi giờ, không chạy chồng. */
  startPositionRetentionJob() {
    if (this.retentionTimer) return;
    this.retentionTimer = setInterval(() => void this.purgeOldPositions(), RETENTION_INTERVAL_MS);
    this.retentionTimer.unref();
    void this.purgeOldPositions();
  }

  async stopPositionRetentionJob() {
    if (this.retentionTimer) clearInterval(this.retentionTimer);
    this.retentionTimer = undefined;
    await this.retentionRun;
  }

  purgeOldPositions(): Promise<number> {
    if (this.retentionRun) return this.retentionRun;
    this.retentionRun = this.runRetention().finally(() => { this.retentionRun = undefined; });
    return this.retentionRun;
  }

  private async runRetention(): Promise<number> {
    let removed = 0;
    try {
      // Xóa theo lô để không khóa bảng lâu; giới hạn số lô mỗi lần chạy.
      for (let i = 0; i < 20; i++) {
        const batch = await this.repository.deletePositionsOlderThan(retentionDays(), RETENTION_BATCH);
        removed += batch;
        if (batch < RETENTION_BATCH) break;
      }
      if (removed) retentionLogger.info('positions_purged', { removed, days: retentionDays() });
    } catch (error) {
      retentionLogger.error('positions_purge_failed', { message: error instanceof Error ? error.message : String(error) });
    }
    return removed;
  }
}

/** Tổng hợp nước / bữa ăn / nghỉ chân trên đúng các hoạt động trả về; lần cho ăn gần nhất theo từng ngựa. */
function careSummary(activities: ICareActivity[], lastFeed: { horseId: string; performedAt: Date }[]): ICareSummary {
  const summary: ICareSummary = { waterLiters: 0, meals: 0, rests: 0, restMinutes: 0, lastFeedAtByHorse: {} };
  for (const item of activities) {
    if (item.activityType === CareActivityType.WATER) summary.waterLiters += item.amountLiters ?? 0;
    else if (item.activityType === CareActivityType.FEED) summary.meals += 1;
    else {
      summary.rests += 1;
      summary.restMinutes += item.durationMinutes ?? 0;
    }
  }
  summary.waterLiters = Math.round(summary.waterLiters * 10) / 10;
  for (const feed of lastFeed) summary.lastFeedAtByHorse[feed.horseId] = new Date(feed.performedAt).toISOString();
  return summary;
}

const VN_CLOCK = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' });
