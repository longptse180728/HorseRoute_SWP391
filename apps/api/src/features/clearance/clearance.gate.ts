import { ClearanceRequirement, companyClearance, estimateArrival, requiredClearance } from '@my-project/shared';

type Query = { query(sql: string, args?: unknown[]): Promise<any> };
export type ClearanceRow = { id: string; kind: string; status: string; expiry_date: Date | string | null; invalid_reason: string | null };

const day = (value: Date | string | null) => value === null ? null : (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);

/** Đơn đã qua bước quản lý duyệt thì có thêm giấy nhóm B do công ty làm. */
export const COMPANY_STAGE = ['APPROVED', 'PREPARING', 'READY', 'IN_TRANSIT', 'DELIVERED'];

/**
 * Giấy bắt buộc của đơn kèm dòng đã nộp (nếu có). Khóa các dòng khi `lock`.
 * `withCompany`: thêm giấy nhóm B (chỉ khi đơn đã được quản lý duyệt).
 */
export async function clearanceState(db: Query, orderId: string, lock = false, withCompany = false) {
  const [order] = await db.query('SELECT origin_country, destination_country, status FROM orders WHERE id=?', [orderId]);
  const required: ClearanceRequirement[] = [
    ...requiredClearance(order?.origin_country, order?.destination_country).map(r => ({ ...r, party: 'CUSTOMER' as const })),
    ...(withCompany && COMPANY_STAGE.includes(order?.status) ? companyClearance(order?.origin_country, order?.destination_country) : []),
  ];
  const rows: ClearanceRow[] = required.length ? await db.query(
    `SELECT CAST(id AS CHAR) id, kind, status, expiry_date, invalid_reason FROM order_clearance_documents WHERE order_id=?${lock ? ' FOR UPDATE' : ''}`, [orderId]) : [];
  return { required, rows, byKind: new Map(rows.map(r => [r.kind, r])) };
}

/**
 * Các giấy nhóm A chưa đạt yêu cầu.
 * - `submitted`: đủ để gửi đơn (đã nộp, chưa bị trả về).
 * - `valid`: chuyên viên đã duyệt hợp lệ và còn hạn tới ngày `until` (YYYY-MM-DD).
 */
export async function clearanceProblems(db: Query, orderId: string, level: 'submitted' | 'valid', until: string, lock = false, withCompany = false): Promise<string[]> {
  const { required, byKind } = await clearanceState(db, orderId, lock, withCompany);
  const problems: string[] = [];
  for (const need of required) {
    const row = byKind.get(need.kind);
    if (!row) problems.push(need.party === 'COMPANY' ? `Chưa có ${need.label} (chuyên viên tải lên).` : `Chưa nộp ${need.label}.`);
    else if (row.status === 'INVALID') problems.push(`${need.label} bị trả về: ${row.invalid_reason ?? 'cần nộp lại'}.`);
    else if (level === 'valid' && row.status !== 'VALID') problems.push(`${need.label} chưa được chuyên viên duyệt.`);
    else if (level === 'valid' && need.hasExpiry && (!row.expiry_date || (day(row.expiry_date) as string) < until)) {
      problems.push(`${need.label} hết hạn trước ngày ${until}.`);
    }
  }
  return problems;
}

/** Ngày nhận ngựa dự kiến của đơn: theo kế hoạch chuyến nếu điều phối đã lập, không thì ngày đi + quãng đường khách đặt. */
export async function orderArrival(db: Query, orderId: string) {
  const [o] = await db.query(`SELECT o.origin_country, o.destination_country, DATE_FORMAT(o.desired_departure_date,'%Y-%m-%d') departure,
    JSON_UNQUOTE(JSON_EXTRACT(o.booking_details,'$.distanceKm')) distance,
    (SELECT DATE_FORMAT(MAX(t.planned_arrival_at),'%Y-%m-%d') FROM trips t WHERE t.order_id=o.id) planned
    FROM orders o WHERE o.id=?`, [orderId]);
  const foreign = o?.destination_country !== 'VN' ? o?.destination_country : o?.origin_country;
  return estimateArrival({ plannedArrival: o?.planned ?? null, departureDate: o?.departure ?? null, distanceKm: Number(o?.distance) || null,
    foreignCountry: foreign ?? 'CN', today: new Date().toISOString().slice(0, 10) });
}
