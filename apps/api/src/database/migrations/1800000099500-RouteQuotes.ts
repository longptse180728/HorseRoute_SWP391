import { MigrationInterface, QueryRunner } from 'typeorm';
import { withRouteTolls } from '../../features/pricing/pricing.seed';

/** Báo giá theo tuyến đã duyệt: kết quả quét cầu đường của chuyến, báo giá hết hạn, và bảng giá mới tách cầu đường khỏi nhiên liệu. */
export class RouteQuotes1800000099500 implements MigrationInterface {
  name = 'RouteQuotes1800000099500';

  async up(q: QueryRunner): Promise<void> {
    const [column] = await q.query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='trips' AND COLUMN_NAME='toll_scan'");
    if (!column) await q.query('ALTER TABLE trips ADD COLUMN toll_scan JSON NULL');
    await q.query("ALTER TABLE order_quotes MODIFY COLUMN status ENUM('DRAFT','APPROVED','NEED_REVISION','EXPIRED') NOT NULL DEFAULT 'DRAFT'");
    // Không sửa phiên bản đã công bố: thêm phiên bản mới từ bảng giá đang hiệu lực.
    const [current] = await q.query("SELECT id,config FROM pricing_versions WHERE status='PUBLISHED' AND effective_from<=UTC_TIMESTAMP(3) ORDER BY effective_from DESC,id DESC LIMIT 1");
    const config = current && (typeof current.config === 'string' ? JSON.parse(current.config) : current.config);
    if (config && !config.tolls) await q.query(`INSERT INTO pricing_versions(title,note,status,config,effective_from,published_at)
      VALUES (?,?,'PUBLISHED',?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`, ['Tách phí cầu đường theo tuyến',
      `Tạo từ phiên bản #${current.id}. Cước xe đã gồm nhiên liệu; phí cầu đường tính riêng theo đoạn cao tốc và trạm thu phí trên tuyến được duyệt.`, JSON.stringify(withRouteTolls(config))]);
  }

  async down(): Promise<void> { throw new Error('Không tự động xóa bảng giá và báo giá đã phát hành.'); }
}
