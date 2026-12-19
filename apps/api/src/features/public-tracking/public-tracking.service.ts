import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'crypto';
import { loadFile } from '../documents/file-storage';
import type { ApprovalRow, CheckinPhotoRow, PublicTrackingStore, StoredTime, TrackingOrder } from './public-tracking.repository';
import { officialRecipientPhone, snapshotSchema, type LookupInput, type PublicTrackingSnapshot } from './public-tracking.validation';
import { projectPublicMap } from './public-tracking-map';

const PHOTO_TTL_MS = 15 * 60 * 1000;
const CHECKIN_TOKEN_VERSION = 'v2';
const CHECKIN_AAD = Buffer.from('v2:CHECKIN', 'utf8');
const CHECKIN_IV_BYTES = 12;
const CHECKIN_TAG_BYTES = 16;
const CHECKIN_TOKEN_MAX_LEN = 350;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const fallbackPhotoSecret = randomBytes(32).toString('hex');
function photoSecret(): string { return process.env.JWT_SECRET || fallbackPhotoSecret; }
function checkinEncryptionKey(): Buffer {
  return Buffer.from(hkdfSync('sha256', photoSecret(), 'horseroute-public-tracking', 'public-checkin-photo-v2', 32));
}
function checkinPhotoKey(sourceKind: string, sourceId: string, attachmentId: string): string {
  const keySecret = Buffer.from(hkdfSync('sha256', photoSecret(), 'horseroute-public-tracking', 'public-checkin-photo-key-v2', 32));
  return createHmac('sha256', keySecret).update(`${sourceKind}:${sourceId}:${attachmentId}`).digest('hex').slice(0, 24);
}
function signPhotoToken(attachmentId: string, orderId: string, tripId: string, now: number): string {
  const payload = Buffer.from(JSON.stringify({ a: attachmentId, o: orderId, t: tripId, e: now + PHOTO_TTL_MS })).toString('base64url');
  const sig = createHmac('sha256', photoSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function verifyPhotoToken(token: string, now: number): { a: string; o: string; t: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1] || token.length > 350) return null;
  const expected = createHmac('sha256', photoSecret()).update(parts[0]).digest();
  const actual = Buffer.from(parts[1], 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as Record<string, unknown>;
    if (typeof data.a !== 'string' || typeof data.o !== 'string' || typeof data.t !== 'string' || typeof data.e !== 'number') return null;
    if (data.e < now) return null;
    return { a: data.a, o: data.o, t: data.t };
  } catch { return null; }
}
function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && !/[\r\n\0]/.test(value);
}
export function encryptCheckinPhotoToken(attachmentId: string, orderId: string, tripId: string, now: number): string {
  const iv = randomBytes(CHECKIN_IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', checkinEncryptionKey(), iv);
  cipher.setAAD(CHECKIN_AAD);
  const plaintext = Buffer.from(JSON.stringify({ a: attachmentId, o: orderId, t: tripId, e: now + PHOTO_TTL_MS, k: 'CHECKIN' }), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${CHECKIN_TOKEN_VERSION}.${iv.toString('base64url')}.${ciphertext.toString('base64url')}.${tag.toString('base64url')}`;
}
export function decryptCheckinPhotoToken(token: string, now: number): { a: string; o: string; t: string } | null {
  if (!token || token.length > CHECKIN_TOKEN_MAX_LEN) return null;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== CHECKIN_TOKEN_VERSION) return null;
  const [, ivPart, ctPart, tagPart] = parts;
  if (!ivPart || !ctPart || !tagPart || !BASE64URL_RE.test(ivPart) || !BASE64URL_RE.test(ctPart) || !BASE64URL_RE.test(tagPart)) return null;
  try {
    const iv = Buffer.from(ivPart, 'base64url');
    const ciphertext = Buffer.from(ctPart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');
    if (iv.length !== CHECKIN_IV_BYTES || tag.length !== CHECKIN_TAG_BYTES || ciphertext.length === 0) return null;
    const decipher = createDecipheriv('aes-256-gcm', checkinEncryptionKey(), iv);
    decipher.setAAD(CHECKIN_AAD);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const data = JSON.parse(decrypted.toString('utf8')) as Record<string, unknown>;
    if (!isSafeId(data.a) || !isSafeId(data.o) || !isSafeId(data.t) || typeof data.e !== 'number' || !Number.isFinite(data.e)) return null;
    if (data.k !== 'CHECKIN' || data.e < now) return null;
    return { a: data.a, o: data.o, t: data.t };
  } catch { return null; }
}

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
      const international = origin !== destination;
      const tripId = order.tripId!;
      const overview = await reader.overview(order.id, tripId);
      const events = await reader.events(order.id, tripId, international);
      const reports = await reader.welfare(order.id, tripId);
      const careRows = reader.care ? await reader.care(order.id, tripId) : [];
      const carePhotoRows = reader.carePhotos ? await reader.carePhotos(order.id, tripId) : [];
      const checkinPhotoRows = reader.checkinPhotos ? await reader.checkinPhotos(order.id, tripId) : [];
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
      const photosByEvent = new Map<string, CheckinPhotoRow[]>();
      for (const row of checkinPhotoRows) {
        const listKey = `${row.sourceKind}:${row.sourceId}`;
        const list = photosByEvent.get(listKey);
        if (list) {
          if (list.length < 5) list.push(row);
        } else photosByEvent.set(listKey, [row]);
      }
      const originLabel = provinceLabel(order.originCity, origin);
      const destinationLabel = provinceLabel(order.destinationCity, destination);
      const countryCodes = { VN: 'VN', CN: 'TQ', KH: 'CAM' } as const;
      const originWithCode = `${originLabel} (${countryCodes[origin]})`;
      const destinationWithCode = `${destinationLabel} (${countryCodes[destination]})`;
      const publicEvents = events.slice(0, 200).reverse().map((event, index) => {
        const wpLabel = typeof event.waypointLabel === 'string' ? event.waypointLabel.trim().slice(0, 140) : '';
        let title = titles[event.kind];
        let detail: string | null = null;
        if (event.kind === 'WAYPOINT_CHECKIN') {
          if (event.waypointKind === 'BORDER' && wpLabel) {
            title = event.borderStage === 'CLEARED' ? `Đã qua cửa khẩu ${wpLabel}` : `Đã đến cửa khẩu ${wpLabel}`;
            detail = 'Thủ tục qua cửa khẩu';
          } else if (wpLabel && event.waypointKind !== 'ORIGIN' && event.waypointKind !== 'DESTINATION') {
            title = `Xe đã đến điểm dừng ${wpLabel}`;
            detail = 'Điểm nghỉ trên hành trình · xe sẽ tiếp tục sau khi nghỉ';
} else if (event.waypointKind === 'DESTINATION') {
              title = `Xe đã đến điểm giao (${destinationWithCode})`;
            detail = 'Đã tới khu vực giao ngựa';
          }
        } else if (event.kind === 'DEPARTED') {
          title = 'Tài xế đã bắt đầu chuyến đi';
          detail = `Xuất phát từ ${originWithCode}, đang trên đường đến ${destinationWithCode}`;
        } else if (event.kind === 'ARRIVED_AT_STOP') {
          title = `Xe đã đến điểm giao (${destinationWithCode})`;
          detail = 'Đã tới khu vực giao ngựa';
        } else if (event.kind === 'DELIVERED') {
          title = 'Đã bàn giao ngựa thành công';
          detail = 'Hoàn tất hành trình vận chuyển';
        } else if (event.kind === 'CUSTOMS_CLEARED') {
          title = 'Đã hoàn tất thông quan';
          detail = 'Hồ sơ qua cửa khẩu đã được xác nhận';
        }
        const matchedPhotos = event.sourceKind && event.sourceId
          ? (photosByEvent.get(`${event.sourceKind}:${event.sourceId}`) ?? []).flatMap(row => {
            const takenAt = iso(row.uploadedAt) ?? iso(event.at);
            if (!takenAt) return [];
            return [{
              key: checkinPhotoKey(row.sourceKind, row.sourceId, row.attachmentId),
              url: `/public/tracking/photos/${encryptCheckinPhotoToken(row.attachmentId, order.id, tripId, now)}`,
              takenAt,
            }];
          })
          : [];
        return {
          key: `event-${index}`,
          at: iso(event.at),
          title,
          ...(detail ? { detail } : {}),
          kind: event.kind,
          ...(matchedPhotos.length ? { photos: matchedPhotos } : {}),
        };
      });
      const careSummary = { meals: 0, waterLiters: 0, rests: 0, restMinutes: 0 };
      const careItems: NonNullable<PublicTrackingSnapshot['care']>['items'] = [];
      for (const row of careRows) {
        const at = iso(row.performedAt);
        if (!at || !['FEED', 'WATER', 'REST'].includes(row.activityType)) continue;
        const type = row.activityType as 'FEED' | 'WATER' | 'REST';
        const liters = row.amountLiters !== null && row.amountLiters !== undefined ? Number(row.amountLiters) : null;
        const mins = row.durationMinutes !== null && row.durationMinutes !== undefined ? Math.round(Number(row.durationMinutes)) : null;
        if (type === 'FEED') careSummary.meals += 1;
        else if (type === 'WATER' && liters !== null && Number.isFinite(liters) && liters >= 0) careSummary.waterLiters = Math.round((careSummary.waterLiters + liters) * 100) / 100;
        else if (type === 'REST') { careSummary.rests += 1; if (mins !== null && Number.isFinite(mins) && mins >= 0) careSummary.restMinutes += mins; }
        const parts: string[] = [];
        if (type === 'FEED' && row.feedDescription?.trim()) parts.push(row.feedDescription.trim());
        if (type === 'WATER' && liters !== null && Number.isFinite(liters)) parts.push(`${liters} L`);
        if (type === 'REST' && mins !== null && Number.isFinite(mins)) parts.push(`${mins} phút`);
        if (row.note?.trim()) parts.push(row.note.trim());
        careItems.push({
          key: `care-${careItems.length}`, activityType: type,
          horseName: row.horseName?.trim().slice(0, 100) || null,
          detail: parts.length ? parts.join(' · ').slice(0, 300) : null,
          performedAt: at,
        });
      }
      const carePhotos: NonNullable<NonNullable<PublicTrackingSnapshot['care']>['photos']> = [];
      for (const row of carePhotoRows) {
        const at = iso(row.performedAt);
        if (!at || !['FEED', 'WATER', 'REST'].includes(row.activityType)) continue;
        carePhotos.push({
          key: `photo-${carePhotos.length}`,
          url: `/public/tracking/photos/${signPhotoToken(row.attachmentId, order.id, tripId, now)}`,
          activityType: row.activityType as 'FEED' | 'WATER' | 'REST',
          horseName: row.horseName?.trim().slice(0, 100) || null,
          performedAt: at,
        });
      }
      const latestCareAt = latest(careItems.map(item => item.performedAt));
      const plannedArrivalAt = iso(order.plannedArrivalAt);
      const deliveredAt = iso(overview.deliveredAt);
      return snapshotSchema.parse({
        schemaVersion: 1, status: order.status, international,
        origin: { country: origin, label: originLabel },
        destination: { country: destination, label: destinationLabel }, horseCount,
        plannedDepartureAt: iso(order.plannedDepartureAt), actualDepartureAt: iso(overview.actualDepartureAt),
        plannedArrivalAt, actualArrivalAt: iso(overview.actualArrivalAt), deliveredAt,
        lastTrackingUpdateAt: latest([iso(overview.lastMilestoneAt), lastReportedAt, latestCareAt, ...events.map(event => iso(event.at))]),
        fetchedAt: new Date(now).toISOString(),
        map: projectPublicMap(journey, order.id, tripId, origin, destination, now, originLabel, destinationLabel),
        progress: progress[order.status], events: publicEvents, eventsTruncated: events.length > 200,
        welfare: { state: !reportedCount ? 'NOT_REPORTED' : attentionCount ? 'ATTENTION' :
          notReportedCount ? 'PARTIAL' : 'REPORTED_STABLE', reportedCount, notReportedCount, attentionCount, lastReportedAt },
        ...(careItems.length || carePhotos.length ? { care: { summary: careSummary, items: careItems, ...(carePhotos.length ? { photos: carePhotos } : {}) } } : {}),
        delay: order.status === 'IN_TRANSIT' && !deliveredAt && plannedArrivalAt && Date.parse(plannedArrivalAt) < now
          ? { kind: 'SCHEDULE_OVERDUE', since: plannedArrivalAt } : null,
        refresh: { enabled: order.status === 'IN_TRANSIT', intervalSeconds: 60 },
      });
    });
  }
  photo(token: string): Promise<{ buffer: Buffer; mimeType: 'image/jpeg' | 'image/png' } | null> {
    const now = this.now();
    const parts = token.split('.');
    if (parts.length === 2) {
      const verified = verifyPhotoToken(token, now);
      if (!verified) return Promise.resolve(null);
      return this.repository.read(async reader => {
        if (!reader.carePhotoFile) return null;
        const row = await reader.carePhotoFile(verified.a, verified.o, verified.t);
        if (!row || !['JPG', 'PNG'].includes(row.fileType)) return null;
        try {
          const buffer = await loadFile(row.storagePath);
          return { buffer, mimeType: row.fileType === 'PNG' ? 'image/png' : 'image/jpeg' };
        } catch { return null; }
      });
    }
    if (parts.length === 4 && parts[0] === CHECKIN_TOKEN_VERSION) {
      const verified = decryptCheckinPhotoToken(token, now);
      if (!verified) return Promise.resolve(null);
      return this.repository.read(async reader => {
        if (!reader.checkinPhotoFile || !reader.orderById) return null;
        if (reader.orderById) {
          const order = await reader.orderById(verified.o);
          const audits = await reader.approvals(verified.o);
          const phone = officialRecipientPhone(order?.recipientPhone, order?.bookingPhone);
          const pair = order ? `${order.originCountry}-${order.destinationCountry}` : '';
          if (!order || order.tripId !== verified.t || !phone || !approvalEligible(order, audits, now) ||
            !['VN-VN', 'VN-KH', 'KH-VN', 'VN-CN', 'CN-VN'].includes(pair)) return null;
        }
        const row = await reader.checkinPhotoFile(verified.a, verified.o, verified.t);
        if (!row || !['JPG', 'PNG'].includes(row.fileType)) return null;
        try {
          const buffer = await loadFile(row.storagePath);
          return { buffer, mimeType: row.fileType === 'PNG' ? 'image/png' : 'image/jpeg' };
        } catch { return null; }
      });
    }
    return Promise.resolve(null);
  }
}
