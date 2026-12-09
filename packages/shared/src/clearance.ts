/**
 * F-13: giấy tờ thông quan nhóm A, khách nộp ngay lúc đặt chuyến quốc tế (ngoài 3 giấy mặc định của ngựa).
 * Danh sách cố định theo chiều đi, không làm bảng luật theo nước (nhóm đã bỏ quarantine_rules).
 * Nguồn: Thông tư 25/2016/TT-BNNPTNT (sửa bởi TT 04/2024), nghị định thư kiểm dịch ngựa của GACC,
 * quy định nhập khẩu động vật sống của MAFF/GDAHP Campuchia. Cần xác nhận với Cục Thú y trước khi dùng thật.
 */
export const CLEARANCE_KINDS = ['IMPORT_PERMIT', 'TRADE_CONTRACT', 'PARTY_IDENTITY', 'ORIGIN_HEALTH_CERT'] as const;
export type ClearanceKind = typeof CLEARANCE_KINDS[number];

export const CLEARANCE_STATUSES = ['SUBMITTED', 'VALID', 'INVALID'] as const;
export type ClearanceStatus = typeof CLEARANCE_STATUSES[number];

/** Cơ quan cấp giấy phép nhập khẩu theo nước nhận. */
const IMPORT_AUTHORITY: Record<string, string> = {
  VN: 'Cục Thú y Việt Nam',
  CN: 'Tổng cục Hải quan Trung Quốc (GACC)',
  KH: 'Bộ Nông nghiệp Campuchia (MAFF/GDAHP)',
};
const COUNTRY: Record<string, string> = { VN: 'Việt Nam', CN: 'Trung Quốc', KH: 'Campuchia' };

export type ClearanceRequirement = { kind: ClearanceKind; label: string; hint: string; hasExpiry: boolean; numberLabel: string };

/** F-15: số liệu trên giấy. Khách khai khi nộp; chuyên viên đối chiếu, sửa nếu sai rồi mới có hiệu lực. */
export type ClearanceDeclaration = { docNumber: string; issuedDate: string; expiryDate: string | null };
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Kiểm tra số liệu khai báo; trả câu lỗi tiếng Việt hoặc null. Dùng chung cho form khách, hộp duyệt và API. */
export function declarationProblem(input: Partial<ClearanceDeclaration>, need: Pick<ClearanceRequirement, 'hasExpiry' | 'numberLabel'>, today: string): string | null {
  const docNumber = (input.docNumber ?? '').trim();
  if (!docNumber) return `Nhập ${need.numberLabel.toLowerCase()}.`;
  if (docNumber.length > 50) return `${need.numberLabel} tối đa 50 ký tự.`;
  if (!input.issuedDate || !ISO_DAY.test(input.issuedDate)) return 'Nhập ngày cấp.';
  if (input.issuedDate > today) return 'Ngày cấp không được ở tương lai.';
  if (need.hasExpiry) {
    if (!input.expiryDate || !ISO_DAY.test(input.expiryDate)) return 'Nhập ngày hết hạn ghi trên giấy.';
    if (input.expiryDate <= input.issuedDate) return 'Ngày hết hạn phải sau ngày cấp.';
  } else if (input.expiryDate) return 'Giấy này không có thời hạn, bỏ trống ngày hết hạn.';
  return null;
}

const upper = (value: string | null | undefined) => (value ?? '').trim().toUpperCase();

export function isInternationalRoute(origin: string | null | undefined, destination: string | null | undefined) {
  return !!upper(origin) && !!upper(destination) && upper(origin) !== upper(destination);
}

/** Giấy nhóm A bắt buộc cho chuyến từ `origin` tới `destination`; chuyến trong nước trả mảng rỗng. */
export function requiredClearance(origin: string | null | undefined, destination: string | null | undefined): ClearanceRequirement[] {
  if (!isInternationalRoute(origin, destination)) return [];
  const from = upper(origin), to = upper(destination);
  const list: ClearanceRequirement[] = [
    { kind: 'IMPORT_PERMIT', label: 'Giấy phép nhập khẩu của nước nhận', hasExpiry: true, numberLabel: 'Số giấy phép',
      hint: `Do ${IMPORT_AUTHORITY[to] ?? 'cơ quan thú y nước nhận'} cấp cho lô ngựa này. Bên nhận xin, khách tải bản chụp lên.` },
    { kind: 'TRADE_CONTRACT', label: 'Hợp đồng và hóa đơn thương mại', hasExpiry: false, numberLabel: 'Số hợp đồng',
      hint: 'Hợp đồng mua bán, chuyển nhượng hoặc cho mượn thi đấu, kèm hóa đơn ghi giá trị lô ngựa (gộp một file PDF).' },
    { kind: 'PARTY_IDENTITY', label: 'Giấy tờ pháp lý người xuất và người nhập', hasExpiry: false, numberLabel: 'Số ĐKKD hoặc CCCD người xuất',
      hint: 'Giấy đăng ký kinh doanh, hoặc CCCD/hộ chiếu nếu là cá nhân, của cả hai bên (gộp một file PDF).' },
  ];
  if (to === 'VN') list.push({ kind: 'ORIGIN_HEALTH_CERT', label: `Giấy chứng nhận kiểm dịch của ${COUNTRY[from] ?? 'nước xuất'}`, hasExpiry: true, numberLabel: 'Số giấy chứng nhận',
    hint: 'Giấy chứng nhận thú y do cơ quan kiểm dịch nước xuất cấp cho từng ngựa trong lô.' });
  return list;
}

/** Giấy có thời hạn phải còn hạn ít nhất ngần này ngày sau ngày nhận ngựa dự kiến thì chuyên viên mới duyệt. */
export const CLEARANCE_EXPIRY_BUFFER_DAYS = 10;
/**
 * Quãng đường bộ xa nhất trong vùng phục vụ (OSRM, đo 12/2026), dùng khi đơn chưa có quãng đường:
 * VN↔CN: Xã Đất Mũi (Cà Mau) → Tashkurgan (Tân Cương) 6.498 km; VN↔KH: Xã Lũng Cú (Tuyên Quang) → Botum Sakor (Koh Kong) 2.044 km.
 */
export const MAX_ROUTE_KM: Record<string, number> = { CN: 6498, KH: 2044 };
/** 500 km mỗi ngày, giống estimateDurationDays của bảng giá. */
const travelDays = (km: number) => Math.min(60, Math.max(1, Math.ceil(km / 500)));
const addDays = (isoDay: string, days: number) => {
  const d = new Date(isoDay + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
};

export type ArrivalEstimate = {
  /** Ngày người nhận nhận được ngựa (YYYY-MM-DD). */
  arrivalDate: string;
  /** PLAN: theo kế hoạch điều phối; ESTIMATE: ngày đi + thời gian chạy ước tính. */
  source: 'PLAN' | 'ESTIMATE';
  departureDate: string; distanceKm: number | null; travelDays: number;
  /** Giấy có hạn phải còn hạn tới ít nhất ngày này. */
  minExpiryDate: string;
};

/** Ngày nhận ngựa dự kiến và hạn tối thiểu của giấy thông quan. */
export function estimateArrival(input: { plannedArrival?: string | null; departureDate?: string | null; distanceKm?: number | null; foreignCountry: string; today: string }): ArrivalEstimate {
  const departure = input.departureDate && input.departureDate > input.today ? input.departureDate : input.today;
  const km = input.distanceKm && input.distanceKm > 0 ? input.distanceKm : null;
  const days = travelDays(km ?? MAX_ROUTE_KM[input.foreignCountry] ?? MAX_ROUTE_KM.CN);
  const arrivalDate = input.plannedArrival ? input.plannedArrival.slice(0, 10) : addDays(departure, days);
  return { arrivalDate, source: input.plannedArrival ? 'PLAN' : 'ESTIMATE', departureDate: departure, distanceKm: km, travelDays: days,
    minExpiryDate: addDays(arrivalDate, CLEARANCE_EXPIRY_BUFFER_DAYS) };
}
