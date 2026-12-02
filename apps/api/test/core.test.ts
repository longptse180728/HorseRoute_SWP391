import { Router } from 'express';
import type { Pool, PoolConnection } from 'mysql2/promise';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { conflict } from '../src/core/errors.js';
import { withTx } from '../src/core/tx.js';
import { validate } from '../src/middlewares/validate.js';

const env = { CORS_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test' as const };
const fakePool = (ok = true) =>
  ({ query: vi.fn(async () => (ok ? [[{ 1: 1 }]] : Promise.reject(new Error('down')))) }) as unknown as Pool;

describe('BE-01 loadEnv', () => {
  it('báo đủ tên các biến thiếu', () => {
    expect(() => loadEnv({})).toThrow(/DB_HOST[\s\S]*DB_NAME[\s\S]*DB_USER[\s\S]*JWT_SECRET/);
  });
  it('chặn JWT_SECRET ngắn', () => {
    expect(() => loadEnv({ DB_HOST: 'h', DB_NAME: 'x', DB_USER: 'u', JWT_SECRET: 'ngan' })).toThrow(/32 ký tự/);
  });
  it('đọc đúng giá trị và mặc định', () => {
    const e = loadEnv({ DB_HOST: 'h', DB_NAME: 'x', DB_USER: 'u', JWT_SECRET: 'a'.repeat(32), DB_SSL: 'true' });
    expect(e.PORT).toBe(3000);
    expect(e.DB_SSL).toBe(true);
  });
});

describe('BE-02 withTx', () => {
  const conn = () =>
    ({
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(async () => undefined),
      release: vi.fn(),
    }) as unknown as PoolConnection & {
      commit: ReturnType<typeof vi.fn>;
      rollback: ReturnType<typeof vi.fn>;
      release: ReturnType<typeof vi.fn>;
    };
  it('commit khi xong', async () => {
    const c = conn();
    const pool = { getConnection: async () => c } as unknown as Pool;
    await expect(withTx(pool, async () => 42)).resolves.toBe(42);
    expect(c.commit).toHaveBeenCalled();
    expect(c.rollback).not.toHaveBeenCalled();
    expect(c.release).toHaveBeenCalled();
  });
  it('rollback khi lỗi giữa chừng và vẫn trả kết nối', async () => {
    const c = conn();
    const pool = { getConnection: async () => c } as unknown as Pool;
    await expect(withTx(pool, async () => Promise.reject(new Error('lỗi')))).rejects.toThrow('lỗi');
    expect(c.rollback).toHaveBeenCalled();
    expect(c.commit).not.toHaveBeenCalled();
    expect(c.release).toHaveBeenCalled();
  });
});

describe('BE-03, BE-04 app', () => {
  it('health trả ok khi DB sống, 503 khi DB chết', async () => {
    await request(createApp({ env, pool: fakePool(true) }))
      .get('/api/v1/health')
      .expect(200, { status: 'ok', db: 'ok' });
    await request(createApp({ env, pool: fakePool(false) }))
      .get('/api/v1/health')
      .expect(503);
  });

  it('404 đúng định dạng lỗi và có requestId khớp header', async () => {
    const res = await request(createApp({ env, pool: fakePool() })).get('/api/v1/khong-co');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('JSON hỏng trả 400', async () => {
    const res = await request(createApp({ env, pool: fakePool() }))
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{hỏng');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('validate trả lỗi từng trường theo đường dẫn', async () => {
    const r = Router();
    r.post(
      '/x',
      validate({
        body: z.object({ horses: z.array(z.object({ passportNo: z.string().min(1, 'Nhập số hộ chiếu') })) }),
      }),
      (_req, res) => {
        res.json({ ok: true });
      },
    );
    r.get('/conflict', () => {
      throw conflict('Đơn đã đổi trạng thái');
    });
    const app = createApp({ env, pool: fakePool(), mount: (api) => api.use('/t', r) });

    const bad = await request(app)
      .post('/api/v1/t/x')
      .send({ horses: [{ passportNo: '' }] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields).toEqual({ 'horses.0.passportNo': 'Nhập số hộ chiếu' });
    await request(app)
      .post('/api/v1/t/x')
      .send({ horses: [{ passportNo: 'VN-01' }] })
      .expect(200);
    const c = await request(app).get('/api/v1/t/conflict');
    expect(c.status).toBe(409);
    expect(c.body.error).toMatchObject({ code: 'CONFLICT', message: 'Đơn đã đổi trạng thái' });
  });
});
