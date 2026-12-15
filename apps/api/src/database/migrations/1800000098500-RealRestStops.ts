import { MigrationInterface, QueryRunner } from 'typeorm';
import { REST_STOPS } from '../seed/rest-stops';

const TIMEZONES = { VN: 'Asia/Ho_Chi_Minh', CN: 'Asia/Shanghai', KH: 'Asia/Phnom_Penh' } as const;

/** Danh mục trạm dừng nghỉ, cây xăng có thật dọc các tuyến phục vụ. Trạm trùng tên trong cùng nước thì giữ dòng đang có. */
export class RealRestStops1800000098500 implements MigrationInterface {
  name = 'RealRestStops1800000098500';

  async up(q: QueryRunner): Promise<void> {
    for (const [name, type, country, latitude, longitude, place] of REST_STOPS) {
      await q.query(`INSERT INTO locations(name,location_type,country,timezone,address,latitude,longitude) VALUES (?,?,?,?,?,?,?)
        ON DUPLICATE KEY UPDATE id=id`, [name, type, country, TIMEZONES[country], place, latitude, longitude]);
    }
  }

  /** Giữ lại trạm đã nằm trong chặng của chuyến. */
  async down(q: QueryRunner): Promise<void> {
    for (const [name, , country, latitude, longitude] of REST_STOPS) {
      await q.query(`DELETE FROM locations WHERE name=? AND country=? AND latitude=? AND longitude=?
        AND NOT EXISTS (SELECT 1 FROM legs l WHERE l.from_location_id=locations.id OR l.to_location_id=locations.id)`, [name, country, latitude, longitude]);
    }
  }
}
