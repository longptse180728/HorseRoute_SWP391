import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * F-13: giấy tờ thông quan nhóm A gắn theo đơn (không theo ngựa), khách nộp lúc đặt chuyến quốc tế.
 * Giá trị ENUM khớp CLEARANCE_KINDS và CLEARANCE_STATUSES trong packages/shared/src/clearance.ts. Chạy lại được.
 */
export class OrderClearanceDocuments1800000097000 implements MigrationInterface {
  name = 'OrderClearanceDocuments1800000097000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS order_clearance_documents (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      order_id BIGINT UNSIGNED NOT NULL COMMENT 'FK -> orders.id',
      kind ENUM('IMPORT_PERMIT','TRADE_CONTRACT','PARTY_IDENTITY','ORIGIN_HEALTH_CERT') NOT NULL,
      status ENUM('SUBMITTED','VALID','INVALID') NOT NULL DEFAULT 'SUBMITTED',
      expiry_date DATE NULL,
      invalid_reason VARCHAR(255) NULL,
      reviewed_by BIGINT UNSIGNED NULL COMMENT 'FK -> users.id',
      reviewed_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_order_clearance_kind (order_id, kind),
      CONSTRAINT fk_order_clearance_order FOREIGN KEY (order_id) REFERENCES orders(id),
      CONSTRAINT fk_order_clearance_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Giấy tờ thông quan nhóm A của đơn quốc tế'`);
    await q.query(`CREATE TABLE IF NOT EXISTS order_clearance_versions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      clearance_document_id BIGINT UNSIGNED NOT NULL COMMENT 'FK -> order_clearance_documents.id',
      version_no INT UNSIGNED NOT NULL,
      attachment_id BIGINT UNSIGNED NOT NULL COMMENT 'FK -> attachments.id',
      uploaded_by BIGINT UNSIGNED NOT NULL COMMENT 'FK -> users.id',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_order_clearance_version (clearance_document_id, version_no),
      UNIQUE KEY uq_order_clearance_attachment (attachment_id),
      CONSTRAINT fk_clearance_version_document FOREIGN KEY (clearance_document_id) REFERENCES order_clearance_documents(id),
      CONSTRAINT fk_clearance_version_attachment FOREIGN KEY (attachment_id) REFERENCES attachments(id),
      CONSTRAINT fk_clearance_version_uploader FOREIGN KEY (uploaded_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Phiên bản file của giấy tờ thông quan'`);
  }

  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query('SELECT COUNT(*) n FROM order_clearance_documents');
    if (Number(row?.n) > 0) throw new Error('Đã có giấy tờ thông quan; cần migration giữ dữ liệu trước khi xóa bảng.');
    await q.query('DROP TABLE IF EXISTS order_clearance_versions');
    await q.query('DROP TABLE IF EXISTS order_clearance_documents');
  }
}
