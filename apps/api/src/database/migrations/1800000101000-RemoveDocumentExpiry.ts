import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Giấy tờ không còn hạn sử dụng: chuyên viên chỉ xem và xác nhận hợp lệ.
 * Giấy EXPIRED trước đây đều là giấy đã duyệt hợp lệ rồi bị hệ thống tự đóng theo ngày, nên trả về VALID.
 * Cột expiry_date, has_expiry được giữ để không mất dữ liệu cũ; ứng dụng không đọc hay ghi nữa.
 */
export class RemoveDocumentExpiry1800000101000 implements MigrationInterface {
  name = 'RemoveDocumentExpiry1800000101000';

  async up(q: QueryRunner): Promise<void> {
    await q.query("UPDATE documents SET status='VALID' WHERE status='EXPIRED'");
  }

  async down(): Promise<void> { throw new Error('Không khôi phục được trạng thái hết hạn của giấy tờ.'); }
}
