import { ClearanceRequirement, companyClearance, requiredClearance } from '@my-project/shared';

type Query = { query(sql: string, args?: unknown[]): Promise<any> };
export type ClearanceRow = { id: string; kind: string; status: string; invalid_reason: string | null };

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
    `SELECT CAST(id AS CHAR) id, kind, status, invalid_reason FROM order_clearance_documents WHERE order_id=?${lock ? ' FOR UPDATE' : ''}`, [orderId]) : [];
  return { required, rows, byKind: new Map(rows.map(r => [r.kind, r])) };
}

/**
 * Các giấy nhóm A chưa đạt yêu cầu.
 * - `submitted`: đủ để gửi đơn (đã nộp, chưa bị trả về).
 * - `valid`: chuyên viên đã duyệt hợp lệ.
 */
export async function clearanceProblems(db: Query, orderId: string, level: 'submitted' | 'valid', lock = false, withCompany = false): Promise<string[]> {
  const { required, byKind } = await clearanceState(db, orderId, lock, withCompany);
  const problems: string[] = [];
  for (const need of required) {
    const row = byKind.get(need.kind);
    if (!row) problems.push(need.party === 'COMPANY' ? `Chưa có ${need.label} (chuyên viên tải lên).` : `Chưa nộp ${need.label}.`);
    else if (row.status === 'INVALID') problems.push(`${need.label} bị trả về: ${row.invalid_reason ?? 'cần nộp lại'}.`);
    else if (level === 'valid' && row.status !== 'VALID') problems.push(`${need.label} chưa được chuyên viên duyệt.`);
  }
  return problems;
}
