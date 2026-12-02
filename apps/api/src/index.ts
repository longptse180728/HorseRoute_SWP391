import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createPool } from './config/db.js';
import { loadEnv } from './config/env.js';
import { errorInfo, logger } from './core/logger.js';

/** Khởi động theo thứ tự: env → MySQL → HTTP. Tắt ngược lại: HTTP → MySQL (BE-01). */
async function main() {
  let stage = 'env';
  try {
    const env = loadEnv();
    stage = 'mysql';
    const pool = createPool(env);
    await pool.query('SELECT 1');
    stage = 'http';
    const server = createServer(createApp({ env, pool }));
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(env.PORT, resolve);
    });
    logger.info('api_started', { port: env.PORT, env: env.NODE_ENV });

    let stopping = false;
    const stop = async (signal: string) => {
      if (stopping) return;
      stopping = true;
      logger.info('api_stopping', { signal });
      const deadline = setTimeout(() => {
        logger.error('api_stop_timeout');
        process.exit(1);
      }, 15_000);
      deadline.unref();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end().catch((err) => logger.error('mysql_close_failed', errorInfo(err)));
      logger.info('api_stopped');
      process.exit(0);
    };
    process.on('SIGTERM', () => void stop('SIGTERM'));
    process.on('SIGINT', () => void stop('SIGINT'));
  } catch (err) {
    logger.error('api_start_failed', { stage, ...errorInfo(err) });
    process.exit(1);
  }
}

void main();
