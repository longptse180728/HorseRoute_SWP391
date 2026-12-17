import { MigrationInterface, QueryRunner } from 'typeorm';
import { withCrewInFare } from '../../features/pricing/pricing.seed';

/** Bảng giá mới: tiền tài xế và hộ tống nằm trong cước xe như nhiên liệu, chỉ còn phí cầu đường tính riêng. */
export class CrewInFare1800000102000 implements MigrationInterface {
  name = 'CrewInFare1800000102000';

  async up(q: QueryRunner): Promise<void> {
    // Không sửa phiên bản đã công bố và báo giá đã lập: thêm phiên bản mới từ bảng giá đang hiệu lực.
    const [current] = await q.query("SELECT id,config FROM pricing_versions WHERE status='PUBLISHED' AND effective_from<=UTC_TIMESTAMP(3) ORDER BY effective_from DESC,id DESC LIMIT 1");
    const config = current && (typeof current.config === 'string' ? JSON.parse(current.config) : current.config);
    if (config && config.fees.crewPerDay > 0) await q.query(`INSERT INTO pricing_versions(title,note,status,config,effective_from,published_at)
      VALUES (?,?,'PUBLISHED',?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`, ['Gộp tài xế, hộ tống vào cước xe',
      `Tạo từ phiên bản #${current.id}. Cước xe đã gồm tài xế và hộ tống, tính mỗi 500 km một ngày công.`, JSON.stringify(withCrewInFare(config))]);
  }

  async down(): Promise<void> { throw new Error('Không tự động xóa bảng giá đã áp dụng.'); }
}
