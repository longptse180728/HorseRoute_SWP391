/**
 * F-13: giấy tờ thông quan nhóm A, khách nộp ngay lúc đặt chuyến quốc tế (ngoài 3 giấy mặc định của ngựa).
 * Danh sách cố định theo chiều đi, không làm bảng luật theo nước (nhóm đã bỏ quarantine_rules).
 * Nguồn: Thông tư 25/2016/TT-BNNPTNT (sửa bởi TT 04/2024), nghị định thư kiểm dịch ngựa của GACC,
 * quy định nhập khẩu động vật sống của MAFF/GDAHP Campuchia. Cần xác nhận với Cục Thú y trước khi dùng thật.
 */
export const CLEARANCE_KINDS = ['IMPORT_PERMIT', 'TRADE_CONTRACT', 'PARTY_IDENTITY', 'ORIGIN_HEALTH_CERT',
  // F-15 nhóm B: công ty làm thủ tục, chuyên viên tải giấy cơ quan cấp lên.
  'EXPORT_HEALTH_CERT', 'CERT_OF_ORIGIN', 'IMPORT_QUARANTINE_CERT', 'CUSTOMS_DECLARATION'] as const;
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

/** CUSTOMER: khách nộp lúc đặt chuyến (nhóm A). COMPANY: công ty làm sau khi quản lý duyệt đơn (nhóm B). */
export type ClearanceParty = 'CUSTOMER' | 'COMPANY';
export type ClearanceRequirement = { kind: ClearanceKind; label: string; hint: string; hasExpiry: boolean; party?: ClearanceParty };

const upper = (value: string | null | undefined) => (value ?? '').trim().toUpperCase();

export function isInternationalRoute(origin: string | null | undefined, destination: string | null | undefined) {
  return !!upper(origin) && !!upper(destination) && upper(origin) !== upper(destination);
}

/** Giấy nhóm A bắt buộc cho chuyến từ `origin` tới `destination`; chuyến trong nước trả mảng rỗng. */
export function requiredClearance(origin: string | null | undefined, destination: string | null | undefined): ClearanceRequirement[] {
  if (!isInternationalRoute(origin, destination)) return [];
  const from = upper(origin), to = upper(destination);
  const list: ClearanceRequirement[] = [
    { kind: 'IMPORT_PERMIT', label: 'Giấy phép nhập khẩu của nước nhận', hasExpiry: true,
      hint: `Do ${IMPORT_AUTHORITY[to] ?? 'cơ quan thú y nước nhận'} cấp cho lô ngựa này. Bên nhận xin, khách tải bản chụp lên.` },
    { kind: 'TRADE_CONTRACT', label: 'Hợp đồng và hóa đơn thương mại', hasExpiry: false,
      hint: 'Hợp đồng mua bán, chuyển nhượng hoặc cho mượn thi đấu, kèm hóa đơn ghi giá trị lô ngựa (gộp một file PDF).' },
    { kind: 'PARTY_IDENTITY', label: 'Giấy tờ pháp lý người xuất và người nhập', hasExpiry: false,
      hint: 'Giấy đăng ký kinh doanh, hoặc CCCD/hộ chiếu nếu là cá nhân, của cả hai bên (gộp một file PDF).' },
  ];
  if (to === 'VN') list.push({ kind: 'ORIGIN_HEALTH_CERT', label: `Giấy chứng nhận kiểm dịch của ${COUNTRY[from] ?? 'nước xuất'}`, hasExpiry: true,
    hint: 'Giấy chứng nhận thú y do cơ quan kiểm dịch nước xuất cấp cho từng ngựa trong lô.' });
  return list;
}

/**
 * F-15: giấy nhóm B công ty làm, theo chiều đi. Hiện ra khi quản lý duyệt đơn; chuyên viên được giao
 * tải bản cơ quan cấp lên là có hiệu lực luôn. Chuyến chỉ được chuyển cho tài xế khi đủ nhóm A và nhóm B.
 */
export function companyClearance(origin: string | null | undefined, destination: string | null | undefined): ClearanceRequirement[] {
  if (!isInternationalRoute(origin, destination)) return [];
  const from = upper(origin), to = upper(destination), list: ClearanceRequirement[] = [];
  if (from === 'VN') {
    list.push({ kind: 'EXPORT_HEALTH_CERT', label: 'Giấy chứng nhận kiểm dịch động vật xuất khẩu (Mẫu 13a)', hasExpiry: true, party: 'COMPANY',
      hint: 'Cơ quan thú y vùng thuộc Cục Thú y cấp sau khi kiểm dịch lô ngựa.' });
    list.push({ kind: 'CERT_OF_ORIGIN', label: 'Giấy chứng nhận xuất xứ (C/O)', hasExpiry: false, party: 'COMPANY',
      hint: `Phòng quản lý xuất nhập khẩu thuộc Bộ Công Thương cấp${to === 'CN' ? ' (mẫu E cho ACFTA)' : ' (mẫu D cho ATIGA)'}.` });
  }
  if (to === 'VN') list.push({ kind: 'IMPORT_QUARANTINE_CERT', label: 'Giấy chứng nhận kiểm dịch động vật nhập khẩu', hasExpiry: false, party: 'COMPANY',
    hint: 'Chi cục kiểm dịch động vật vùng tại cửa khẩu cấp khi lô ngựa đạt kiểm dịch.' });
  list.push({ kind: 'CUSTOMS_DECLARATION', label: `Tờ khai hải quan ${from === 'VN' ? 'xuất khẩu' : to === 'VN' ? 'nhập khẩu' : 'quá cảnh'}`, hasExpiry: false, party: 'COMPANY',
    hint: 'Bản tờ khai đã được hải quan thông quan, trùng số tờ khai ở mục Thông quan.' });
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
