import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Gara cố định của công ty: xe đậu ở gara, giao xong về gara gần điểm giao nhất. Mỗi lần xe đi một chuyến lưu gara xuất phát,
 * gara về và số phút chạy rỗng, để biết xe bận từ lúc rời gara tới lúc về gara. Chạy lại được.
 */
const TYPES = "'BORDER','QUARANTINE_STATION','REST_STOP','AIRPORT','FUEL_STOP'";
const GARAGES: [string, string, string, string, number, number][] = [
  ['Gara TP.HCM', 'VN', 'Asia/Ho_Chi_Minh', 'Bình Chánh, TP. Hồ Chí Minh', 10.7205, 106.6010],
  ['Gara Bắc Ninh', 'VN', 'Asia/Ho_Chi_Minh', 'TP. Bắc Ninh, Bắc Ninh', 21.1650, 106.0600],
  ['Gara Nam Ninh', 'CN', 'Asia/Shanghai', 'Nam Ninh, Quảng Tây', 22.7560, 108.3100],
  ['Gara Bằng Tường', 'CN', 'Asia/Shanghai', 'Bằng Tường, Quảng Tây', 22.1080, 106.7660],
  ['Gara Thiên Tân', 'CN', 'Asia/Shanghai', 'Thiên Tân', 39.0500, 117.2500],
  ['Gara Phnom Penh', 'KH', 'Asia/Phnom_Penh', 'Phnom Penh', 11.5300, 104.8700],
  ['Gara Siem Reap', 'KH', 'Asia/Phnom_Penh', 'Siem Reap', 13.3600, 103.8100],
];
const has = async (q: QueryRunner, table: string, column: string) =>
  (await q.query('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?', [table, column])).length > 0;

export class VehicleGarages1800000099000 implements MigrationInterface {
  name = 'VehicleGarages1800000099000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE locations MODIFY COLUMN location_type ENUM(${TYPES},'GARAGE') NOT NULL`);
    if (!await has(q, 'vehicles', 'current_garage_id')) {
      await q.query(`ALTER TABLE vehicles ADD COLUMN current_garage_id BIGINT UNSIGNED NULL,
        ADD CONSTRAINT fk_vehicle_garage FOREIGN KEY(current_garage_id) REFERENCES locations(id)`);
    }
    if (!await has(q, 'trip_vehicles', 'return_garage_id')) {
      await q.query(`ALTER TABLE trip_vehicles
        ADD COLUMN depart_garage_id BIGINT UNSIGNED NULL, ADD COLUMN approach_min INT UNSIGNED NULL,
        ADD COLUMN return_garage_id BIGINT UNSIGNED NULL, ADD COLUMN return_min INT UNSIGNED NULL, ADD COLUMN return_eta DATETIME NULL,
        ADD CONSTRAINT fk_trip_vehicle_depart FOREIGN KEY(depart_garage_id) REFERENCES locations(id),
        ADD CONSTRAINT fk_trip_vehicle_return FOREIGN KEY(return_garage_id) REFERENCES locations(id)`);
    }
    for (const g of GARAGES) await q.query(`INSERT INTO locations(name,location_type,country,timezone,address,latitude,longitude)
      SELECT ?,'GARAGE',?,?,?,?,? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM locations WHERE name=? AND country=?)`, [...g, g[0], g[1]]);
    // Chia đều xe chưa có gara vào các gara.
    const garages: { id: string }[] = await q.query("SELECT CAST(id AS CHAR) id FROM locations WHERE location_type='GARAGE' ORDER BY id");
    const vehicles: { id: string }[] = await q.query('SELECT CAST(id AS CHAR) id FROM vehicles WHERE current_garage_id IS NULL ORDER BY vehicle_type,id');
    for (const [i, v] of vehicles.entries()) await q.query('UPDATE vehicles SET current_garage_id=? WHERE id=?', [garages[i % garages.length].id, v.id]);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE trip_vehicles DROP FOREIGN KEY fk_trip_vehicle_depart, DROP FOREIGN KEY fk_trip_vehicle_return,
      DROP COLUMN depart_garage_id, DROP COLUMN approach_min, DROP COLUMN return_garage_id, DROP COLUMN return_min, DROP COLUMN return_eta`);
    await q.query('ALTER TABLE vehicles DROP FOREIGN KEY fk_vehicle_garage, DROP COLUMN current_garage_id');
    await q.query("DELETE FROM locations WHERE location_type='GARAGE'");
    await q.query(`ALTER TABLE locations MODIFY COLUMN location_type ENUM(${TYPES}) NOT NULL`);
  }
}
