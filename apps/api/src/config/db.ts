import mysql, { type Pool } from 'mysql2/promise';
import type { Env } from './env.js';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', 'db', 'mysql']);

/** Pool kết nối MySQL dùng chung cả API (BE-02). Thời gian luôn là UTC. */
export function createPool(env: Env): Pool {
  return mysql.createPool({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    connectionLimit: 10,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: false,
    decimalNumbers: true,
    ssl: env.DB_SSL ? { rejectUnauthorized: true } : undefined,
    allowPublicKeyRetrieval: !env.DB_SSL && LOCAL_HOSTS.has(env.DB_HOST),
  });
}
