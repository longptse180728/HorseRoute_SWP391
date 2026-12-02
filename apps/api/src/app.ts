import compression from 'compression';
import cors from 'cors';
import express, { Router } from 'express';
import helmet from 'helmet';
import type { Pool } from 'mysql2/promise';
import type { Env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middlewares/error.js';
import { requestContext } from './middlewares/request.js';

export type AppDeps = {
  env: Pick<Env, 'CORS_ORIGIN' | 'NODE_ENV'>;
  pool: Pool;
  /** Gắn thêm router của các module vào /api/v1 (dùng trong test và khi khởi tạo module). */
  mount?: (api: Router) => void;
};

/** Tạo ứng dụng Express. Tách khỏi index.ts để test bằng Supertest không cần mở cổng. */
export function createApp({ env, pool, mount }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // đứng sau Nginx: lấy đúng IP người dùng cho rate limit (BE-07)
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN.split(',').map((s) => s.trim()), credentials: true }));
  app.use(compression());
  app.use(requestContext);
  app.use(express.json({ limit: '1mb' }));

  const api = Router();
  api.get('/health', async (_req, res) => {
    let db: 'ok' | 'down' = 'ok';
    try {
      await pool.query('SELECT 1');
    } catch {
      db = 'down';
    }
    res.status(db === 'ok' ? 200 : 503).json({ status: db === 'ok' ? 'ok' : 'degraded', db });
  });
  mount?.(api);
  app.use('/api/v1', api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
