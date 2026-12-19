import { MigrationInterface, QueryRunner } from 'typeorm';

/** Xác nhận của khách khi điểm đón khác nơi HorseRoute giao ngựa lần gần nhất. */
export class HorseLocationCheck1800000100000 implements MigrationInterface {
  name = 'HorseLocationCheck1800000100000';

  async up(q: QueryRunner): Promise<void> {
    const [column] = await q.query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='orders' AND COLUMN_NAME='horse_location_check'");
    if (!column) await q.query('ALTER TABLE orders ADD COLUMN horse_location_check JSON NULL');
  }

  async down(): Promise<void> { throw new Error('Không tự động xóa xác nhận vị trí ngựa của khách.'); }
}
