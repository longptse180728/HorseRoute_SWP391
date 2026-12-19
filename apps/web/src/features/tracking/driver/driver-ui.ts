import type { CSSProperties } from 'react';
import { INCIDENT_SEVERITY_META, INCIDENT_SUB_TYPES, type DamageTarget, type ILegTracking, type ITripMapStop, type IncidentSeverity, type IncidentType } from '@my-project/shared';
import type { NextAction } from '../tracking.format';
import { headingLeg, isStopped, tripPhase } from './trip-phase';

// Semantic preset colors: every status and action has its own color so the driver reads state at a glance.
export const ORDER_TAG: Record<string, { label: string; color: string }> = {
  READY: { label: 'Sẵn sàng khởi hành', color: 'blue' },
  IN_TRANSIT: { label: 'Đang di chuyển', color: 'gold' },
  DELIVERED: { label: 'Đã giao xong', color: 'green' },
  CANCELLED: { label: 'Đã hủy', color: 'default' },
};
/** Trạng thái chặng: kiểu trung tính (màu chỉ dành cho tag cần chú ý: cửa khẩu cần thông quan, tình trạng ngựa bất thường). */
export const LEG_TAG: Record<string, { label: string }> = {
  NOT_STARTED: { label: 'Chưa bắt đầu' },
  MOVING: { label: 'Đang di chuyển' },
  AT_STOP: { label: 'Đã đến điểm dừng' },
  COMPLETED: { label: 'Hoàn thành' },
};
export const CONDITION_COLOR: Record<string, string> = { STABLE: 'green', OFF_FEED: 'orange', STRESSED: 'red', CLIMATE_CHANGE: 'blue' };
export const INCIDENT_COLOR: Record<string, string> = { VEHICLE_BREAKDOWN: 'orange', LONG_TRAFFIC_JAM: 'gold', HORSE_MEDICAL: 'red', DELIVERY_ISSUE: 'blue' };
export const INCIDENT_STATUS_COLOR: Record<string, string> = { NEW: 'red', ACKNOWLEDGED: 'gold', CLOSED: 'green' };
export const ALERT_COLOR: Record<string, string> = { TRAFFIC: 'orange', WEATHER: 'blue', BORDER: 'gold' };
export const LOCATION_TYPE_LABEL: Record<string, string> = {
  BORDER: 'Cửa khẩu', QUARANTINE_STATION: 'Trạm kiểm dịch', AIRPORT: 'Sân bay', REST_STOP: 'Điểm dừng nghỉ', FUEL_STOP: 'Trạm nhiên liệu', GARAGE: 'Gara xe',
};

/** Color of the one primary action button, by what it records. */
export function actionColor(action: NextAction): 'primary' | 'blue' | 'gold' | 'purple' | 'green' {
  if (action.kind === 'complete') return 'purple';
  return ({ DEPARTED: 'primary', ARRIVED_AT_STOP: 'blue', CUSTOMS_CLEARED: 'gold', DELIVERED: 'green' } as const)[action.milestone];
}

export function routeStops(legs: ILegTracking[]) {
  return legs.length ? [legs[0].fromLocationName, ...legs.map(leg => leg.toLocationName)] : [];
}

export const tripProgress = (legs: ILegTracking[]) => {
  const done = legs.filter(leg => leg.status === 'COMPLETED').length;
  return { done, total: legs.length, percent: legs.length ? Math.round((done / legs.length) * 100) : 0 };
};

/**
 * D1b (chỉ khi `running`): `current` = điểm đến của chặng đang chạy ("đang tới"); `stopped` = điểm xe đang dừng (AT_STOP, hoặc chặng trước
 * đã xong còn chặng sau chưa xuất phát); `next` = điểm kế tiếp khi xe đang dừng. Một điểm chỉ mang tối đa một trong ba cờ.
 */
export type TripStop = { key: string; name: string; note: string; plannedAt: string | null; dayOffset: number; reached: boolean; current: boolean; stopped: boolean; next: boolean };

const STOP_NOTE: Record<string, string> = {
  REST_STOP: 'Dừng nghỉ', FUEL_STOP: 'Tiếp nhiên liệu', BORDER: 'Thông quan cửa khẩu', QUARANTINE_STATION: 'Kiểm dịch', AIRPORT: 'Sân bay',
};

/** Cửa khẩu có hai điểm: phía rời đi (tới cửa khẩu, kiểm tra giấy tờ) và phía bên kia (nhãn kết thúc bằng "đã qua cửa khẩu"). */
export const stopNote = (locationType: string, name = '') => locationType === 'BORDER'
  ? (/đã qua cửa khẩu$/.test(name) ? 'Đã qua cửa khẩu' : 'Đến cửa khẩu · kiểm tra giấy tờ')
  : STOP_NOTE[locationType] ?? 'Điểm dừng';
/** Khóa một điểm dừng giữa đường của lộ trình mới (cũng là khóa lưu check-in trên máy tài xế). */
export const viaKey = (stop: ITripMapStop, index: number) => `via-${stop.locationId}-${index}`;

const localDay = (iso: string) => {
  const date = new Date(iso);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
};

/**
 * Các chặng thành danh sách điểm dừng: điểm 1 = legs[0].from (giờ xuất phát dự kiến), điểm i = legs[i].to (giờ đến dự kiến).
 * `dayOffset` là số ngày sau ngày khởi hành (hiển thị "+1", "+2"). Ghi chú suy theo mục 2.1: không có dữ liệu "nghỉ đêm".
 */
export function tripStops(legs: ILegTracking[], horseCount: number, running = false, mapStops: ITripMapStop[] = [], visited: Record<string, string> = {}): TripStop[] {
  if (!legs.length) return [];
  // Lộ trình mới: một chặng đại diện, các điểm dừng giữa nằm trong route_plan (GET /map trả ở `stops`); chưa có giờ dự kiến riêng.
  if (legs.length === 1 && mapStops.length > 2) return routePlanStops(legs[0], horseCount, running, mapStops, visited);
  const phase = running ? tripPhase(legs) : ({ kind: 'none' } as const);
  const stoppedId = phase.kind === 'stopped' ? phase.stop.id : phase.kind === 'between' ? phase.prev?.id ?? null : null;
  const headingId = headingLeg(phase)?.id ?? null;
  const waiting = isStopped(phase);
  const first = legs[0];
  const startDay = localDay(first.plannedDepartureAt);
  const start: TripStop = {
    key: 'start', name: first.fromLocationName, note: `Nhận ${horseCount} ngựa`,
    plannedAt: first.plannedDepartureAt, dayOffset: 0, reached: first.status !== 'NOT_STARTED', current: false, stopped: false, next: false,
  };
  return [start, ...legs.map((leg, index) => ({
    key: leg.id,
    name: leg.toLocationName,
    note: leg.id === stoppedId ? 'Đang dừng' : (waiting && leg.id === headingId ? 'Kế tiếp · ' : '') + (index === legs.length - 1 ? 'Bàn giao' : STOP_NOTE[leg.toLocationType] ?? 'Điểm dừng'),
    plannedAt: leg.plannedArrivalAt,
    dayOffset: localDay(leg.plannedArrivalAt) - startDay,
    reached: leg.status === 'AT_STOP' || leg.status === 'COMPLETED',
    current: phase.kind === 'moving' && leg.id === headingId,
    stopped: leg.id === stoppedId,
    next: waiting && leg.id === headingId,
  }))];
}

function routePlanStops(leg: ILegTracking, horseCount: number, running: boolean, mapStops: ITripMapStop[], visited: Record<string, string>): TripStop[] {
  const started = leg.status !== 'NOT_STARTED';
  const done = leg.status === 'AT_STOP' || leg.status === 'COMPLETED';
  const moving = running && leg.status === 'MOVING';
  const startDay = localDay(leg.plannedDepartureAt);
  const last = mapStops.length - 1;
  // Điểm nghỉ đầu tiên chưa check-in là điểm xe đang tới; hết điểm nghỉ thì mới tới điểm nhận.
  const headingVia = moving ? mapStops.findIndex((stop, index) => index > 0 && index < last && !visited[stop.locationId]) : -1;
  return mapStops.map((stop, index) => {
    const end = index === last;
    const via = index > 0 && !end;
    const key = via ? viaKey(stop, index) : '';
    const at = via ? visited[stop.locationId] ?? null : null;
    return {
      key: index === 0 ? 'start' : end ? leg.id : key,
      name: stop.name,
      note: index === 0 ? `Nhận ${horseCount} ngựa` : end ? 'Bàn giao' : at ? `Đã check-in · ${stopNote(stop.locationType, stop.name)}` : stopNote(stop.locationType, stop.name),
      plannedAt: index === 0 ? leg.plannedDepartureAt : end ? leg.plannedArrivalAt : at,
      dayOffset: end ? localDay(leg.plannedArrivalAt) - startDay : at ? Math.max(0, localDay(at) - startDay) : 0,
      reached: index === 0 ? started : end ? done : !!at || done,
      current: moving && (end ? headingVia < 0 : index === headingVia),
      stopped: running && end && leg.status === 'AT_STOP',
      next: false,
    };
  });
}

/** 5 mục kiểm tra trước khi chạy (Figma D1); tick lưu ở client theo chuyến (quyết định 5.3). */
export const PRE_DEPARTURE_CHECKS = [
  { id: 'vehicle', label: 'Lốp, phanh, đèn đã kiểm tra' },
  { id: 'stall', label: 'Khoang ngựa vệ sinh, có lót sàn' },
  { id: 'supplies', label: 'Nước 120 L, thức ăn đủ 3 ngày' },
  { id: 'papers', label: 'Giấy kiểm dịch mang theo' },
  { id: 'loaded', label: 'Ngựa đã lên xe và cố định' },
];

/** Mức độ sự cố (Figma D2): nguồn duy nhất là INCIDENT_SEVERITY_META trong shared. */
export const SEVERITIES = (Object.keys(INCIDENT_SEVERITY_META) as IncidentSeverity[]).map(value => ({ value, ...INCIDENT_SEVERITY_META[value] }));

/** Biến CSS màu của một mức độ, gắn vào phần tử (style) để CSS dùng chung `--sev*`. */
export const severityVars = (severity: IncidentSeverity): CSSProperties => {
  const meta = INCIDENT_SEVERITY_META[severity];
  return { '--sev': meta.color, '--sev-soft': meta.soft, '--sev-text': meta.text } as CSSProperties;
};

export const DAMAGE_TARGETS: { value: DamageTarget; label: string }[] = [
  { value: 'VEHICLE' as DamageTarget, label: 'Xe' },
  { value: 'HORSE' as DamageTarget, label: 'Ngựa' },
  { value: 'BOTH' as DamageTarget, label: 'Cả hai' },
];

const TYPE_LABEL: Record<IncidentType, string> = { VEHICLE_BREAKDOWN: 'Hỏng xe', LONG_TRAFFIC_JAM: 'Tắc đường', HORSE_MEDICAL: 'Y tế ngựa', DELIVERY_ISSUE: 'Giao ngựa' } as Record<IncidentType, string>;

/** Dropdown "Loại sự cố" gộp loại + loại con, giá trị dạng `TYPE:SUB_TYPE`. */
export const INCIDENT_KIND_GROUPS = (Object.keys(INCIDENT_SUB_TYPES) as IncidentType[]).map(type => ({
  label: TYPE_LABEL[type],
  options: INCIDENT_SUB_TYPES[type].map(sub => ({ value: `${type}:${sub.code}`, label: `${TYPE_LABEL[type]} · ${sub.label}` })),
}));

export function splitIncidentKind(kind: string): { incidentType: IncidentType; subType: string } | null {
  const [incidentType, subType] = kind.split(':');
  return incidentType && subType ? { incidentType: incidentType as IncidentType, subType } : null;
}

export function incidentKindLabel(type: string, subType: string | null) {
  const sub = subType ? INCIDENT_SUB_TYPES[type as IncidentType]?.find(item => item.code === subType)?.label : null;
  return [TYPE_LABEL[type as IncidentType] ?? type, sub].filter(Boolean).join(' · ');
}

/** 3 việc an toàn trong lúc chờ (Figma D2, nội dung tĩnh). */
export const WAITING_STEPS = [
  { id: 'hazard', label: 'Bật đèn khẩn cấp, đặt biển cảnh báo' },
  { id: 'horses', label: 'Kiểm tra ngựa cùng hộ tống' },
  { id: 'stall', label: 'Không mở khoang trên đường cao tốc' },
];

export const CAPTION_SUGGESTIONS = ['Lốp sau', 'Toàn xe', 'Khoang ngựa'];

/** Thời lượng dạng "6 giờ 40" / "40 phút". */
export function formatDuration(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} phút`;
  return rest ? `${hours} giờ ${String(rest).padStart(2, '0')}` : `${hours} giờ`;
}

/** Chữ trên nút check-in khi chuyến đang chạy: đã tới điểm nhận thì việc còn lại là giao ngựa, ghi rõ để không nhầm. */
export function checkInLabel(action: NextAction) {
  return action.kind === 'milestone' && action.milestone === 'DELIVERED' ? 'Xác nhận đã giao' : 'Check-in chặng';
}

/** Tiêu đề hộp thoại "Check-in chặng": ghi rõ hành động cụ thể vì nút chỉ ghi chung. */
export function checkInTitle(action: NextAction, leg: ILegTracking) {
  if (action.kind === 'complete') return `Hoàn thành chặng tới ${leg.toLocationName}`;
  switch (action.milestone) {
    case 'DEPARTED': return `Xác nhận: Xuất phát từ ${leg.fromLocationName}`;
    case 'ARRIVED_AT_STOP': return `Xác nhận: Đã đến ${leg.toLocationName}`;
    case 'CUSTOMS_CLEARED': return `Thông quan xong tại ${leg.toLocationName}`;
    default: return `Xác nhận: Đã giao ngựa tại ${leg.toLocationName}`;
  }
}

/** "17/11 10:00" (giờ địa phương), dùng cho ETA và giờ đến khác ngày. */
export function formatDayTime(value: string | Date) {
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Mọi số km của màn tài xế dùng hàm này: "1.116" (dấu chấm nghìn, làm tròn); dưới 10 km giữ 1 chữ số lẻ ("0,8").
 * Tự ghép chuỗi thay vì Intl để không phụ thuộc dữ liệu locale của trình duyệt (có máy trả "1,116").
 */
export function formatKm(km: number) {
  if (km < 10) return (Math.round(km * 10) / 10).toString().replace('.', ',');
  return Math.round(km).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

type VehicleLike = { id: string; code: string; capacityStalls: number };

const vehicleText = (v: VehicleLike) => `${v.code} · ${v.capacityStalls} chuồng`;

/**
 * "51C-482.19 · 4 chuồng" cho xe của một chặng; thiếu chi tiết xe thì chỉ biển số.
 * Chuyến theo lộ trình mới chỉ có một chặng đại diện không gắn xe: dùng các xe đã bố trí cho chuyến (trip_vehicles).
 */
export function vehicleLabel(leg: ILegTracking | undefined, vehicles: VehicleLike[] | undefined) {
  if (!leg?.vehicleCode) return vehicles?.length ? vehicles.map(vehicleText).join(', ') : null;
  const found = vehicles?.find(v => v.id === leg.vehicleId);
  return found ? vehicleText(found) : leg.vehicleCode;
}

/** Xe hiện thị ở ô "Xe": chặng đang chạy (IN_TRANSIT), chặng đầu (READY), chặng cuối (đã giao). */
export function headlineLeg(legs: ILegTracking[], orderStatus: string) {
  if (orderStatus === 'IN_TRANSIT') return legs.find(l => l.status === 'MOVING' || l.status === 'AT_STOP') ?? legs.find(l => l.status !== 'COMPLETED') ?? legs[0];
  if (orderStatus === 'DELIVERED') return legs[legs.length - 1];
  return legs[0];
}

/** Mục 6: tài xế chỉ check-in được khi cách điểm tối đa chừng này (có GPS); không có GPS thì không chặn. */
export const CHECKIN_RADIUS_KM = 2;
/** Khoảng cách đường chim bay (km) giữa vị trí GPS và điểm dừng; null khi thiếu tọa độ. */
export function distanceKm(a: { lat: number; lng: number } | null | undefined, b: { lat: number | null; lng: number | null } | null | undefined) {
  if (!a || !b || b.lat == null || b.lng == null) return null;
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
