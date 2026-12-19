import { DataSource } from 'typeorm';
/** Chuyến liên quan tới thông báo `n`, để màn hình mở thẳng được chuyến dù thông báo gắn với đơn hay sự cố. */
export const NOTICE_TRIP_SQL = `CASE n.related_type WHEN 'TRIP' THEN n.related_id WHEN 'INCIDENT' THEN (SELECT i.trip_id FROM incidents i WHERE i.id=n.related_id)
    WHEN 'ORDER' THEN (SELECT MAX(t.id) FROM trips t WHERE t.order_id=n.related_id) END`;
/** Đơn liên quan; thông báo gắn với chuyến hoặc sự cố thì lấy đơn của chuyến đó. Cần JOIN sẵn `horses h`. */
export const NOTICE_ORDER_SQL = `CASE n.related_type WHEN 'ORDER' THEN n.related_id WHEN 'TRIP' THEN (SELECT t.order_id FROM trips t WHERE t.id=n.related_id)
    WHEN 'INCIDENT' THEN (SELECT t.order_id FROM incidents i JOIN trips t ON t.id=i.trip_id WHERE i.id=n.related_id) ELSE h.order_id END`;

export class NotificationsRepository {
  constructor(private readonly db: DataSource) {}
  list(recipient: string) { return this.db.query(`SELECT n.id,n.content,n.event_type,n.is_read,n.created_at,n.related_type,n.related_id,
    ${NOTICE_ORDER_SQL} order_id,
    d.id document_id,d.status document_status,h.id horse_id,${NOTICE_TRIP_SQL} trip_id
    FROM notifications n LEFT JOIN documents d ON n.related_type='DOCUMENT' AND d.id=n.related_id
    LEFT JOIN horses h ON h.id=d.horse_id
    WHERE n.recipient_id=? ORDER BY n.created_at DESC,n.id DESC LIMIT 100`, [recipient]); }
  readAll(recipient: string) { return this.db.query('UPDATE notifications SET is_read=1 WHERE recipient_id=? AND is_read=0', [recipient]); }
  read(id: string, recipient: string) { return this.db.query('UPDATE notifications SET is_read=1 WHERE id=? AND recipient_id=?', [id, recipient]); }
  async recordOperationalError(recipient: string, eventType: string, content: string) {
    const [recent] = await this.db.query(`SELECT CAST(id AS CHAR) id FROM notifications
      WHERE recipient_id=? AND event_type=? AND content=? AND is_read=0 AND created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 MINUTE)
      ORDER BY id DESC LIMIT 1`, [recipient, eventType, content]);
    if (recent) return { id: String(recent.id), content, eventType };
    const result = await this.db.query(`INSERT INTO notifications(recipient_id,event_type,content,related_type,related_id,channel)
      VALUES (?,?,?,NULL,NULL,'IN_APP')`, [recipient, eventType, content]);
    return { id: String(result.insertId), content, eventType };
  }
}

