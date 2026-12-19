import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * F-15 nhóm B: giấy công ty làm (Mẫu 13a, C/O, giấy kiểm dịch nhập khẩu, tờ khai hải quan) dùng chung bảng
 * order_clearance_documents. Giá trị ENUM khớp CLEARANCE_KINDS trong packages/shared/src/clearance.ts. Chạy lại được.
 */
const A = "'IMPORT_PERMIT','TRADE_CONTRACT','PARTY_IDENTITY','ORIGIN_HEALTH_CERT'";
const B = "'EXPORT_HEALTH_CERT','CERT_OF_ORIGIN','IMPORT_QUARANTINE_CERT','CUSTOMS_DECLARATION'";

export class CompanyClearanceKinds1800000098000 implements MigrationInterface {
  name = 'CompanyClearanceKinds1800000098000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE order_clearance_documents MODIFY COLUMN kind ENUM(${A},${B}) NOT NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query(`SELECT COUNT(*) n FROM order_clearance_documents WHERE kind IN (${B})`);
    if (Number(row?.n) > 0) throw new Error('Đã có giấy nhóm B; cần migration giữ dữ liệu trước khi bỏ loại giấy.');
    await q.query(`ALTER TABLE order_clearance_documents MODIFY COLUMN kind ENUM(${A}) NOT NULL`);
  }
}
