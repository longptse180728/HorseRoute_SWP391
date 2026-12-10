import { timingSafeEqual } from 'crypto';
import type { ApprovalRow, PublicTrackingStore, StoredTime, TrackingOrder } from './public-tracking.repository';
import { officialRecipientPhone, snapshotSchema, type LookupInput, type PublicTrackingSnapshot } from './public-tracking.validation';
import { projectPublicMap } from './public-tracking-map';

export function iso(value: StoredTime): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(value) ? value.replace(' ', 'T') + 'Z' : value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function object(value: unknown): Record<string, unknown> | null {
  try {
    const result = typeof value === 'string' ? JSON.parse(value) : value;
    return result && typeof result === 'object' && !Array.isArray(result) ? result : null;
  } catch { return null; }
}
const allowed = new Set(['APPROVED', 'PREPARING', 'READY', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'REJECTED']);
export function approvalEligible(order: TrackingOrder | null, audits: ApprovalRow[], now: number): boolean {
  if (!order || !allowed.has(order.status) || !order.tripId || !order.reviewedBy || !order.plannedBy ||
    !iso(order.reviewedAt) || audits.length === 0 || audits.length > 100) return false;
  let approvals = 0;
  for (const audit of audits) {
    const before = object(audit.oldValue), after = object(audit.newValue), at = iso(audit.occurredAt);
    if (!before || !after || !at || !audit.actorId || Date.parse(at) > now + 1000) return false;
    if (after.status !== 'APPROVED') {
      if (!['NEED_INFO', 'REJECTED'].includes(String(after.status)) || before.status !== 'PENDING') return false;
      if (Date.parse(at) > Date.parse(iso(order.reviewedAt)!)) return false;
      continue;
    }
    if (before.status !== 'PENDING' || audit.actorId !== order.reviewedBy ||
      String(after.coordinatorId) !== order.plannedBy ||
      Date.parse(at) < Date.parse(iso(order.reviewedAt)!) ||
      Date.parse(at) - Date.parse(iso(order.reviewedAt)!) > 300000) return false;
    approvals++;
  }
  return approvals === 1;
}

const countries = { VN: 'Việt Nam', KH: 'Campuchia', CN: 'Trung Quốc' } as const;
function provinceLabel(rawCity: unknown, country: keyof typeof countries): string {
  if (typeof rawCity !== 'string') return countries[country];
  const primary = rawCity.split('·')[0].trim().replace(/^(?:Tỉnh|Thành phố)\s+/i, '').trim();
  if (!primary || primary.length > 80 || /[\r\n\t]/.test(primary)) return countries[country];
  return primary;
}
const progress: Record<string, { step: number; label: string }> = {
  APPROVED: { step: 0, label: 'Đã duyệt' }, PREPARING: { step: 1, label: 'Đang chuẩn bị' },
  READY: { step: 2, label: 'Sẵn sàng' }, IN_TRANSIT: { step: 3, label: 'Đang vận chuyển' },
  DELIVERED: { step: 4, label: 'Đã giao' }, CANCELLED: { step: 0, label: 'Đã hủy' },
  REJECTED: { step: 0, label: 'Đã từ chối' },
};
const titles: Record<string, string> = {
  DEPARTED: 'Đã khởi hành', ARRIVED_AT_STOP: 'Đã đến điểm dừng', CUSTOMS_CLEARED: 'Đã thông quan',
  DELIVERED: 'Đã giao', WAYPOINT_CHECKIN: 'Đã xác nhận điểm hành trình',
};

export class PublicTrackingService {
  constructor(private readonly repository: PublicTrackingStore, private readonly now = Date.now) {}
  lookup(input: LookupInput): Promise<PublicTrackingSnapshot | null> {
    return this.repository.read(async reader => {
      const order = await reader.order(input.orderCode);
      // Same audit query and fixed-size comparison for every well-formed lookup, including nonexistent codes.
      const audits = await reader.approvals(order?.id ?? '0');
      const phone = officialRecipientPhone(order?.recipientPhone, order?.bookingPhone);
      const matches = timingSafeEqual(Buffer.from(phone?.slice(-4) ?? '----'), Buffer.from(input.phoneLast4));
      const now = this.now();
      const eligible = approvalEligible(order, audits, now);
      if (!order || !phone || !matches || !eligible) return null;
      const pair = `${order.originCountry}-${order.destinationCountry}`;
      if (!['VN-VN', 'VN-KH', 'KH-VN', 'VN-CN', 'CN-VN'].includes(pair)) return null;
      const origin = order.originCountry as keyof typeof countries;
      const destination = order.destinationCountry as keyof typeof countries;
      const originLabel = provinceLabel(order.originCity, origin);
      const destinationLabel = provinceLabel(order.destinationCity, destination);
      const international = origin !== destination;
      const tripId = order.tripId!;
      const overview = await reader.overview(order.id, tripId);
      const events = await reader.events(order.id, tripId, international);
      const reports = await reader.welfare(order.id, tripId);
      const journey = await reader.journey(order.id, tripId);
      const eligibleReports = reports.filter(report =>
        ['STABLE', 'OFF_FEED', 'STRESSED', 'CLIMATE_CHANGE'].includes(report.conditionStatus ?? '') && iso(report.loggedAt));
      const reportedCount = eligibleReports.length;
      const attentionCount = eligibleReports.filter(report => report.conditionStatus !== 'STABLE').length;
      const horseCount = Number(overview.horseCount);
      if (reports.length !== horseCount || reportedCount > horseCount) throw new Error('Invalid public coverage');
      const notReportedCount = horseCount - reportedCount;
      const latest = (values: (string | null)[]) => values.filter((value): value is string => value !== null).sort().slice(-1)[0] ?? null;
      const lastReportedAt = latest(eligibleReports.map(report => iso(report.loggedAt)));
      const publicEvents = events.slice(0, 200).reverse().map((event, index) => ({
        key: `event-${index}`, at: iso(event.at), title: titles[event.kind], kind: event.kind,
      }));
      const plannedArrivalAt = iso(order.plannedArrivalAt);
      const deliveredAt = iso(overview.deliveredAt);
      return snapshotSchema.parse({
        schemaVersion: 1, status: order.status, international,
        origin: { country: origin, label: originLabel },
        destination: { country: destination, label: destinationLabel }, horseCount,
        plannedDepartureAt: iso(order.plannedDepartureAt), actualDepartureAt: iso(overview.actualDepartureAt),
        plannedArrivalAt, actualArrivalAt: iso(overview.actualArrivalAt), deliveredAt,
        lastTrackingUpdateAt: latest([iso(overview.lastMilestoneAt), lastReportedAt, ...events.map(event => iso(event.at))]),
        fetchedAt: new Date(now).toISOString(),
        map: projectPublicMap(journey, order.id, tripId, origin, destination, now, originLabel, destinationLabel),
        progress: progress[order.status], events: publicEvents, eventsTruncated: events.length > 200,
        welfare: { state: !reportedCount ? 'NOT_REPORTED' : attentionCount ? 'ATTENTION' :
          notReportedCount ? 'PARTIAL' : 'REPORTED_STABLE', reportedCount, notReportedCount, attentionCount, lastReportedAt },
        delay: order.status === 'IN_TRANSIT' && !deliveredAt && plannedArrivalAt && Date.parse(plannedArrivalAt) < now
          ? { kind: 'SCHEDULE_OVERDUE', since: plannedArrivalAt } : null,
        refresh: { enabled: order.status === 'IN_TRANSIT', intervalSeconds: 60 },
      });
    });
  }
}
