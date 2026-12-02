import type { Pool, PoolConnection } from 'mysql2/promise';

/**
 * Chạy một khối việc trong transaction (BE-02): tự BEGIN, COMMIT khi xong, ROLLBACK khi lỗi, luôn trả kết nối về pool.
 * Mọi đổi trạng thái nghiệp vụ, ghi audit và thông báo dùng chung một `conn` trong khối này.
 */
export async function withTx<T>(pool: Pool, work: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => undefined);
    throw err;
  } finally {
    conn.release();
  }
}
