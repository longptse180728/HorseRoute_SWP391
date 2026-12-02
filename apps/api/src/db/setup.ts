/**
 * pnpm db:setup — dựng cơ sở dữ liệu từ repo (task DB-03).
 *
 * Thứ tự: đợi MySQL → tạo DB nếu chưa có → database/schema.sql → database/migrations/NNN-*.sql chưa chạy → database/seed.sql.
 * Chạy lại bao nhiêu lần cũng được: schema dùng IF NOT EXISTS, migration ghi vào schema_migrations, seed dựa vào khóa duy nhất.
 * Chỉ chạy với MySQL trên máy này; DB ở xa phải thêm --allow-remote (và cả nhóm đã đồng ý).
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql, { type Connection, type RowDataPacket } from 'mysql2/promise';

const here = path.dirname(fileURLToPath(import.meta.url));
const SQL_DIR = process.env.DB_SQL_DIR ?? path.resolve(here, '../../../../database');
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', 'db', 'mysql']);

export type SetupOptions = {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl?: boolean;
  allowRemote?: boolean;
  log?: (msg: string) => void;
};

export function optionsFromEnv(argv = process.argv): SetupOptions {
  const need = (k: string) => {
    const v = process.env[k];
    if (v === undefined || v === '') throw new Error(`Thiếu biến môi trường ${k} (xem .env.example)`);
    return v;
  };
  return {
    host: need('DB_HOST'),
    port: Number(process.env.DB_PORT ?? 3306),
    user: need('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database: need('DB_NAME'),
    ssl: process.env.DB_SSL === 'true',
    allowRemote: argv.includes('--allow-remote'),
  };
}

async function connectWithRetry(opts: SetupOptions, log: (m: string) => void): Promise<Connection> {
  const deadline = Date.now() + 90_000;
  for (let attempt = 1; ; attempt++) {
    try {
      return await mysql.createConnection({
        host: opts.host,
        port: opts.port,
        user: opts.user,
        password: opts.password,
        multipleStatements: true,
        charset: 'utf8mb4',
        timezone: 'Z',
        // MySQL 8.4 (caching_sha2_password): máy này thì lấy khóa công khai được; DB ở xa phải dùng TLS (DB_SSL=true)
        ssl: opts.ssl ? { rejectUnauthorized: true } : undefined,
        allowPublicKeyRetrieval: !opts.ssl && LOCAL_HOSTS.has(opts.host),
      });
    } catch (err) {
      if (Date.now() > deadline) throw err;
      if (attempt === 1) log(`Đợi MySQL ở ${opts.host}:${opts.port} sẵn sàng…`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

export async function setupDatabase(opts: SetupOptions): Promise<{ migrationsApplied: string[] }> {
  const log = opts.log ?? ((m: string) => console.info(m));
  if (!LOCAL_HOSTS.has(opts.host) && !opts.allowRemote) {
    throw new Error(
      `DB_HOST=${opts.host} không phải máy này. Chỉ chạy trên DB ở xa khi cả nhóm đồng ý: thêm --allow-remote.`,
    );
  }
  if (!/^[A-Za-z0-9_]+$/.test(opts.database)) throw new Error(`Tên database không hợp lệ: ${opts.database}`);

  const conn = await connectWithRetry(opts, log);
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${opts.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await conn.query(`USE \`${opts.database}\``);

    log('1/3 Chạy database/schema.sql');
    await conn.query(await readFile(path.join(SQL_DIR, 'schema.sql'), 'utf8'));

    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename varchar(200) NOT NULL PRIMARY KEY,
      checksum char(16) NOT NULL,
      applied_at datetime NOT NULL DEFAULT (utc_timestamp())
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    const dir = path.join(SQL_DIR, 'migrations');
    const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => /^\d{3}-[\w-]+\.sql$/.test(f)).sort();
    const numbers = files.map((f) => f.slice(0, 3));
    const dup = numbers.find((n, i) => numbers.indexOf(n) !== i);
    if (dup) throw new Error(`Hai file migration trùng số ${dup}: đổi số một file`);

    const [rows] = await conn.query<RowDataPacket[]>('SELECT filename, checksum FROM schema_migrations');
    const done = new Map(rows.map((r) => [r.filename as string, r.checksum as string]));
    const applied: string[] = [];
    log(`2/3 Migration: ${files.length} file`);
    for (const f of files) {
      const sql = await readFile(path.join(dir, f), 'utf8');
      const prev = done.get(f);
      if (prev) {
        if (prev !== sha(sql))
          log(`   Cảnh báo: ${f} đã chạy nhưng nội dung đã đổi. Không sửa migration đã chạy, tạo file mới.`);
        continue;
      }
      await conn.query(sql);
      await conn.query('INSERT INTO schema_migrations (filename, checksum) VALUES (?, ?)', [f, sha(sql)]);
      applied.push(f);
      log(`   Đã chạy ${f}`);
    }

    log('3/3 Chạy database/seed.sql');
    await conn.query(await readFile(path.join(SQL_DIR, 'seed.sql'), 'utf8'));

    const [[count]] = await conn.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ?',
      [opts.database],
    );
    log(`Xong: database ${opts.database} có ${count?.n} bảng.`);
    return { migrationsApplied: applied };
  } finally {
    await conn.end();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  setupDatabase(optionsFromEnv()).catch((err: Error) => {
    console.error(`db:setup lỗi: ${err.message}`);
    process.exit(1);
  });
}
