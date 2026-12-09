import { DataSource, EntityManager } from 'typeorm';
import { ClearanceDeclaration, ClearanceKind, declarationProblem, Role } from '@my-project/shared';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '../../shared/core/error.response';
import { parse } from '../../shared/utils/validation.util';
import { User } from '../users/users.model';
import { removeFile, saveFile, Upload } from '../documents/file-storage';
import { clearanceState, orderArrival } from './clearance.gate';
import { clearanceDeclarationSchema, clearanceReviewSchema } from './clearance.validation';

/** Khách nộp được khi đơn còn ở giai đoạn đặt chuyến, thẩm định hoặc chuẩn bị. */
const UPLOADABLE = ['DRAFT', 'NEED_INFO', 'PENDING', 'APPROVED', 'PREPARING'];
/** Chuyên viên duyệt khi đơn đã qua bước quản lý duyệt và chưa chạy. */
const REVIEWABLE = ['APPROVED', 'PREPARING'];

const vn = (isoDay: string) => isoDay.split('-').reverse().join('/');
const day = (value: unknown) => value ? (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10) : null;

export class ClearanceService {
  constructor(private db: DataSource) {}

  private async order(m: EntityManager, user: User, id: string) {
    const [order] = await m.query(`SELECT o.id, o.order_code, o.customer_id, o.status, o.origin_country, o.destination_country,
      (SELECT a.specialist_id FROM specialist_assessments a WHERE a.order_id=o.id) specialist_id FROM orders o WHERE o.id=? FOR UPDATE`, [id]);
    if (!order || (user.role === Role.CUSTOMER && String(order.customer_id) !== String(user.id))
      || (user.role !== Role.CUSTOMER && order.status === 'DRAFT')) throw new NotFoundException('Không tìm thấy đơn.');
    return order;
  }

  async list(user: User, orderId: string) {
    return this.db.transaction(async m => {
      await this.order(m, user, orderId);
      const { required, byKind } = await clearanceState(m, orderId);
      const versions: any[] = required.length ? await m.query(`SELECT d.kind, CAST(v.attachment_id AS CHAR) attachmentId, v.version_no versionNo, a.original_name fileName,
        v.doc_number, v.issued_date, v.expiry_date
        FROM order_clearance_documents d JOIN order_clearance_versions v ON v.clearance_document_id=d.id JOIN attachments a ON a.id=v.attachment_id
        WHERE d.order_id=? ORDER BY v.version_no DESC`, [orderId]) : [];
      return {
        international: required.length > 0,
        arrival: required.length ? await orderArrival(m, orderId) : null,
        items: required.map(need => {
          const row = byKind.get(need.kind), latest = versions.find(v => v.kind === need.kind);
          return { ...need, id: row?.id ?? null, status: row?.status ?? 'MISSING', expiryDate: day(row?.expiry_date), invalidReason: row?.invalid_reason ?? null,
            attachmentId: latest?.attachmentId ?? null, fileName: latest?.fileName ?? null, versionNo: latest ? Number(latest.versionNo) : 0,
            // F-15: số khách khai ở lần nộp mới nhất và số đã được chuyên viên xác thực.
            declared: latest?.doc_number ? { docNumber: latest.doc_number, issuedDate: day(latest.issued_date), expiryDate: day(latest.expiry_date) } : null,
            verified: row?.status === 'VALID' && row.doc_number ? { docNumber: row.doc_number, issuedDate: day(row.issued_date), expiryDate: day(row.expiry_date) } : null };
        }),
      };
    });
  }

  async upload(user: User, orderId: string, kind: ClearanceKind, file: Upload | undefined, body: unknown = {}) {
    const declared = parse(clearanceDeclarationSchema, body);
    if (!file) throw new BadRequestException('Chọn file PDF/JPG/PNG, tối đa 5 MB.');
    const stored = await saveFile(file);
    try {
      return await this.db.transaction(async m => {
        const order = await this.order(m, user, orderId);
        if (!UPLOADABLE.includes(order.status)) throw new ConflictException('Đơn ở trạng thái này không nộp thêm giấy tờ thông quan được.');
        const { required, byKind } = await clearanceState(m, orderId, true);
        if (!required.length) throw new BadRequestException('Chuyến trong nước không cần giấy tờ thông quan.');
        const need = required.find(r => r.kind === kind);
        if (!need) throw new BadRequestException('Chiều đi này không yêu cầu loại giấy tờ đó.');
        const problem = declarationProblem(declared, need, new Date().toISOString().slice(0, 10));
        if (problem) throw new BadRequestException(`${need.label}: ${problem}`);
        const before = byKind.get(kind);
        if (before?.status === 'VALID') throw new ConflictException('Giấy tờ đã được duyệt hợp lệ, không thay được.');
        const id = before?.id ?? String((await m.query('INSERT INTO order_clearance_documents(order_id,kind) VALUES (?,?)', [orderId, kind])).insertId);
        if (before) await m.query("UPDATE order_clearance_documents SET status='SUBMITTED',invalid_reason=NULL,reviewed_by=NULL,reviewed_at=NULL,doc_number=NULL,issued_date=NULL,expiry_date=NULL WHERE id=?", [id]);
        const attachment = String((await m.query('INSERT INTO attachments(original_name,file_type,size_bytes,storage_path,uploaded_by) VALUES (?,?,?,?,?)',
          [stored.name, stored.type, stored.size, stored.key, user.id])).insertId);
        const [max] = await m.query('SELECT COALESCE(MAX(version_no),0) n FROM order_clearance_versions WHERE clearance_document_id=?', [id]);
        const versionNo = Number(max.n) + 1;
        await m.query('INSERT INTO order_clearance_versions(clearance_document_id,version_no,attachment_id,uploaded_by,doc_number,issued_date,expiry_date) VALUES (?,?,?,?,?,?,?)',
          [id, versionNo, attachment, user.id, declared.docNumber, declared.issuedDate, declared.expiryDate]);
        await m.query("INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value) VALUES (?,'ORDER',?,'UPLOAD_CLEARANCE',?,?)",
          [user.id, orderId, JSON.stringify({ kind, status: before?.status ?? 'MISSING' }), JSON.stringify({ kind, status: 'SUBMITTED', versionNo, attachmentId: attachment, declared })]);
        if (order.specialist_id) await m.query("INSERT INTO notifications(recipient_id,event_type,content,related_type,related_id,channel) VALUES (?,'DOCUMENT_RESUBMITTED',?,'ORDER',?,'IN_APP')",
          [order.specialist_id, `Đơn ${order.order_code}: khách đã nộp ${need.label}, chờ thẩm định.`, orderId]);
        return { id, kind, status: 'SUBMITTED', versionNo };
      });
    } catch (error) { await removeFile(stored.key); throw error; }
  }

  async review(user: User, orderId: string, kind: ClearanceKind, body: unknown) {
    if (user.role !== Role.SPECIALIST) throw new ForbiddenException('Chỉ chuyên viên duyệt giấy tờ thông quan.');
    const input = parse(clearanceReviewSchema, body);
    return this.db.transaction(async m => {
      const order = await this.order(m, user, orderId);
      if (String(order.specialist_id ?? '') !== String(user.id)) throw new ForbiddenException('Bạn phải tiếp nhận thẩm định đơn này trước.');
      if (!REVIEWABLE.includes(order.status)) throw new ConflictException('Đơn không còn ở giai đoạn thẩm định.');
      const { required, byKind } = await clearanceState(m, orderId, true);
      const need = required.find(r => r.kind === kind), row = byKind.get(kind);
      if (!need || !row) throw new NotFoundException('Khách chưa nộp giấy tờ này.');
      // Giấy đang chờ thì duyệt hoặc trả về; giấy đã hợp lệ thì chỉ được yêu cầu giấy mới (trả về).
      if (row.status !== 'SUBMITTED' && !(row.status === 'VALID' && input.decision === 'INVALID')) {
        throw new ConflictException(row.status === 'VALID' ? 'Giấy tờ đã hợp lệ. Muốn thay thì yêu cầu khách cung cấp giấy mới.' : 'Chỉ duyệt giấy tờ đang chờ thẩm định.');
      }
      const today = new Date().toISOString().slice(0, 10);
      let expiry: string | null = null, verified: ClearanceDeclaration | null = null;
      const overrides: { field: keyof ClearanceDeclaration; from: string | null; to: string | null }[] = [];
      if (input.decision === 'VALID') {
        // F-15: lấy số khách khai ở lần nộp mới nhất; chuyên viên gửi trường nào thì trường đó được ghi đè.
        const [latest] = await m.query(`SELECT doc_number, issued_date, expiry_date FROM order_clearance_versions WHERE clearance_document_id=? ORDER BY version_no DESC LIMIT 1`, [row.id]);
        const declared: ClearanceDeclaration = { docNumber: latest?.doc_number ?? '', issuedDate: day(latest?.issued_date) ?? '', expiryDate: day(latest?.expiry_date) };
        verified = { docNumber: input.docNumber ?? declared.docNumber, issuedDate: input.issuedDate ?? declared.issuedDate,
          expiryDate: need.hasExpiry ? input.expiryDate ?? declared.expiryDate : null };
        if (need.hasExpiry && !verified.expiryDate) throw new BadRequestException(`Nhập ngày hết hạn của ${need.label}.`);
        if (need.hasExpiry && verified.expiryDate! < today) throw new BadRequestException('Giấy tờ đã hết hạn, hãy trả về để khách nộp lại.');
        const problem = declarationProblem(verified, need, today);
        if (problem) throw new BadRequestException(`${need.label}: ${problem}`);
        for (const field of ['docNumber', 'issuedDate', 'expiryDate'] as const) {
          const from = declared[field] || null, to = verified[field] || null;
          if (from !== to) overrides.push({ field, from, to });
        }
        if (need.hasExpiry) {
          const arrival = await orderArrival(m, orderId);
          if (verified.expiryDate! < arrival.minExpiryDate) throw new BadRequestException({ code: 'CLEARANCE_EXPIRES_TOO_SOON',
            message: `${need.label} hết hạn ${vn(verified.expiryDate!)}, phải còn hạn tới ít nhất ${vn(arrival.minExpiryDate)} (10 ngày sau ngày nhận ngựa dự kiến ${vn(arrival.arrivalDate)}). Hãy yêu cầu khách cung cấp giấy mới.` });
          expiry = verified.expiryDate;
        }
      }
      const reason = input.decision === 'INVALID' ? input.reason : null;
      await m.query('UPDATE order_clearance_documents SET status=?,expiry_date=?,doc_number=?,issued_date=?,invalid_reason=?,reviewed_by=?,reviewed_at=UTC_TIMESTAMP() WHERE id=?',
        [input.decision, expiry, verified?.docNumber.trim() ?? null, verified?.issuedDate ?? null, reason, user.id, row.id]);
      await m.query("INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,old_value,new_value,reason) VALUES (?,'ORDER',?,'REVIEW_CLEARANCE',?,?,?)",
        [user.id, orderId, JSON.stringify({ kind, status: row.status }), JSON.stringify({ kind, status: input.decision, expiryDate: expiry, verified, overrides }), reason]);
      const content = input.decision === 'VALID' ? `Đơn ${order.order_code}: ${need.label} đã được duyệt hợp lệ.`
        : row.status === 'VALID' ? `Đơn ${order.order_code}: chuyên viên cần ${need.label} mới. ${reason} Vui lòng nộp giấy mới.`
        : `Đơn ${order.order_code}: ${need.label} bị trả về. ${reason} Vui lòng nộp lại.`;
      await m.query("INSERT INTO notifications(recipient_id,event_type,content,related_type,related_id,channel) VALUES (?,'DOCUMENT_REVIEWED',?,'ORDER',?,'IN_APP')",
        [order.customer_id, content.slice(0, 500), orderId]);
      return { id: row.id, kind, status: input.decision, expiryDate: expiry, verified, overrides, invalidReason: reason };
    });
  }
}
