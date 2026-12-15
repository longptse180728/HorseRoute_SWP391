import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Task 09 — Ảnh bằng chứng tại mốc hành trình của tài xế:
 * Bổ sung 2 cột FK nullable trên bảng attachments:
 *  - leg_milestone_id -> leg_milestones(id) (ảnh bắt đầu chuyến DEPARTED chặng đầu, ảnh giao ngựa DELIVERED, v.v.)
 *  - waypoint_checkin_id -> leg_waypoint_checkins(id) (ảnh check-in tại trạm nghỉ)
 * Không tạo bảng mới, không ảnh hưởng dữ liệu cũ, an toàn khi chạy lại (re-runnable).
 */
const MILESTONE_COL = 'leg_milestone_id';
const MILESTONE_IDX = 'idx_attachments_leg_milestone_id';
const MILESTONE_FK = 'fk_attachments_leg_milestone_id';

const WAYPOINT_COL = 'waypoint_checkin_id';
const WAYPOINT_IDX = 'idx_attachments_waypoint_checkin_id';
const WAYPOINT_FK = 'fk_attachments_waypoint_checkin_id';

async function hasColumn(q: QueryRunner, column: string): Promise<boolean> {
  const rows = await q.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attachments' AND COLUMN_NAME = ?",
    [column],
  );
  return rows.length > 0;
}

async function hasIndex(q: QueryRunner, index: string): Promise<boolean> {
  const rows = await q.query(
    "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attachments' AND INDEX_NAME = ?",
    [index],
  );
  return rows.length > 0;
}

async function hasForeignKey(q: QueryRunner, fk: string): Promise<boolean> {
  const rows = await q.query(
    "SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attachments' AND CONSTRAINT_NAME = ?",
    [fk],
  );
  return rows.length > 0;
}

export class JourneyCheckinPhotos1800000097000 implements MigrationInterface {
  name = 'JourneyCheckinPhotos1800000097000';

  async up(q: QueryRunner): Promise<void> {
    if (!(await hasColumn(q, MILESTONE_COL))) {
      await q.query(
        `ALTER TABLE attachments ADD COLUMN ${MILESTONE_COL} BIGINT UNSIGNED NULL COMMENT 'FK -> leg_milestones.id' AFTER care_activity_id`,
      );
    }
    if (!(await hasIndex(q, MILESTONE_IDX))) {
      await q.query(`ALTER TABLE attachments ADD INDEX ${MILESTONE_IDX} (${MILESTONE_COL})`);
    }
    if (!(await hasForeignKey(q, MILESTONE_FK))) {
      await q.query(
        `ALTER TABLE attachments ADD CONSTRAINT ${MILESTONE_FK} FOREIGN KEY (${MILESTONE_COL}) REFERENCES leg_milestones (id)`,
      );
    }

    if (!(await hasColumn(q, WAYPOINT_COL))) {
      await q.query(
        `ALTER TABLE attachments ADD COLUMN ${WAYPOINT_COL} BIGINT UNSIGNED NULL COMMENT 'FK -> leg_waypoint_checkins.id' AFTER ${MILESTONE_COL}`,
      );
    }
    if (!(await hasIndex(q, WAYPOINT_IDX))) {
      await q.query(`ALTER TABLE attachments ADD INDEX ${WAYPOINT_IDX} (${WAYPOINT_COL})`);
    }
    if (!(await hasForeignKey(q, WAYPOINT_FK))) {
      await q.query(
        `ALTER TABLE attachments ADD CONSTRAINT ${WAYPOINT_FK} FOREIGN KEY (${WAYPOINT_COL}) REFERENCES leg_waypoint_checkins (id)`,
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    if (await hasForeignKey(q, WAYPOINT_FK)) {
      await q.query(`ALTER TABLE attachments DROP FOREIGN KEY ${WAYPOINT_FK}`);
    }
    if (await hasIndex(q, WAYPOINT_IDX)) {
      await q.query(`ALTER TABLE attachments DROP INDEX ${WAYPOINT_IDX}`);
    }
    if (await hasColumn(q, WAYPOINT_COL)) {
      await q.query(`DELETE FROM attachments WHERE ${WAYPOINT_COL} IS NOT NULL`);
      await q.query(`ALTER TABLE attachments DROP COLUMN ${WAYPOINT_COL}`);
    }

    if (await hasForeignKey(q, MILESTONE_FK)) {
      await q.query(`ALTER TABLE attachments DROP FOREIGN KEY ${MILESTONE_FK}`);
    }
    if (await hasIndex(q, MILESTONE_IDX)) {
      await q.query(`ALTER TABLE attachments DROP INDEX ${MILESTONE_IDX}`);
    }
    if (await hasColumn(q, MILESTONE_COL)) {
      await q.query(`DELETE FROM attachments WHERE ${MILESTONE_COL} IS NOT NULL`);
      await q.query(`ALTER TABLE attachments DROP COLUMN ${MILESTONE_COL}`);
    }
  }
}
