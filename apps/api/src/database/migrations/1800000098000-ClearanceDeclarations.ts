import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * F-15: người khai, người kiểm cho giấy tờ thông quan.
 * - order_clearance_versions: số liệu khách khai theo từng lần nộp.
 * - order_clearance_documents: số liệu đã được chuyên viên xác thực (expiry_date có sẵn là ngày hết hạn đã xác thực).
 * Chạy lại được: chỉ thêm cột còn thiếu.
 */
const COLUMNS: [string, string, string][] = [
  ['order_clearance_versions', 'doc_number', "VARCHAR(50) NULL COMMENT 'Số giấy khách khai'"],
  ['order_clearance_versions', 'issued_date', "DATE NULL COMMENT 'Ngày cấp khách khai'"],
  ['order_clearance_versions', 'expiry_date', "DATE NULL COMMENT 'Ngày hết hạn khách khai'"],
  ['order_clearance_documents', 'doc_number', "VARCHAR(50) NULL COMMENT 'Số giấy đã xác thực'"],
  ['order_clearance_documents', 'issued_date', "DATE NULL COMMENT 'Ngày cấp đã xác thực'"],
];

export class ClearanceDeclarations1800000098000 implements MigrationInterface {
  name = 'ClearanceDeclarations1800000098000';

  private async has(q: QueryRunner, table: string, column: string) {
    const [row] = await q.query('SELECT COUNT(*) n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?', [table, column]);
    return Number(row?.n) > 0;
  }

  async up(q: QueryRunner): Promise<void> {
    for (const [table, column, type] of COLUMNS) if (!(await this.has(q, table, column))) await q.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const [table, column] of [...COLUMNS].reverse()) if (await this.has(q, table, column)) await q.query(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}
