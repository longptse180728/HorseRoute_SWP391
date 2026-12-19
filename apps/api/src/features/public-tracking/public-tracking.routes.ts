import express, { Router, type ErrorRequestHandler, type Response } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import type { PublicTrackingService } from './public-tracking.service';
import { TrackingThrottle, type TrackingLimiter } from './public-tracking-limiter';
import { lookupSchema, snapshotSchema } from './public-tracking.validation';

export interface PublicTracking {
  service: Pick<PublicTrackingService, 'lookup'> & Partial<Pick<PublicTrackingService, 'photo'>>;
  limiter: TrackingLimiter;
}
const unavailable = { code: 'TRACKING_UNAVAILABLE', message: 'Không tìm thấy vận đơn hoặc thông tin tra cứu không chính xác.' };
function failure(res: Response, error: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  if (error instanceof TrackingThrottle) {
    res.setHeader('Retry-After', String(error.retryAfter));
    res.status(429).json({ code: 'TRACKING_THROTTLED', message: 'Vui lòng thử lại sau.' });
  } else res.status(503).json({ code: 'TRACKING_TEMPORARILY_UNAVAILABLE', message: 'Tạm thời không thể tra cứu. Vui lòng thử lại sau.' });
}
export function publicTrackingRoutes(tracking?: PublicTracking) {
  const router = Router();
  // Mount before the global JSON parser so even parser errors receive privacy headers and admission limits.
  router.post('/lookup', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    // Until edge topology is verified, use the transport peer. This fails conservatively behind NAT/proxies
    // rather than letting user-controlled forwarding headers rotate the limiter identity.
    res.locals.trackingIp = ipKeyGenerator(req.socket.remoteAddress ?? 'unknown', 56);
    try {
      if (!tracking) throw new Error('Public lookup unavailable');
      await tracking.limiter.total(res.locals.trackingIp);
      next();
    } catch (error) { failure(res, error); }
  }, express.json({ limit: '1kb', strict: true }), async (req, res) => {
    const parsed = lookupSchema.safeParse(req.body);
    let ticket: string | undefined;
    try {
      if (!tracking) throw new Error('Public lookup unavailable');
      const code = lookupSchema.shape.orderCode.safeParse(req.body?.orderCode);
      ticket = await tracking.limiter.admit(res.locals.trackingIp, code.success ? code.data : undefined);
      if (!parsed.success) {
        const current = ticket; ticket = undefined;
        await tracking.limiter.settle(current, false);
        res.status(400).json({ code: 'INVALID_TRACKING_REQUEST', message: 'Thông tin tra cứu không hợp lệ.' });
        return;
      }
      const snapshot = await tracking.service.lookup(parsed.data);
      if (snapshot !== null) snapshotSchema.parse(snapshot);
      // Mark as settled BEFORE awaiting, so failures never double-settle somebody else's reservation.
      const current = ticket; ticket = undefined;
      await tracking.limiter.settle(current, snapshot !== null);
      if (res.destroyed) return;
      if (snapshot === null) { res.status(404).json(unavailable); return; }
      res.json(snapshot);
    } catch (error) {
      if (ticket && tracking) {
        try { await tracking.limiter.settle(ticket, false); } catch (settleError) { failure(res, settleError); return; }
      }
      failure(res, error);
    }
  });
  const parserError: ErrorRequestHandler = async (_error, _req, res, _next) => {
    try {
      if (!tracking) throw new Error('Public lookup unavailable');
      const ticket = await tracking.limiter.admit(res.locals.trackingIp);
      await tracking.limiter.settle(ticket, false);
      res.status(400).json({ code: 'INVALID_TRACKING_REQUEST', message: 'Thông tin tra cứu không hợp lệ.' });
    } catch (error) { failure(res, error); }
  };
  router.get('/photos/:token', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    try {
      if (!tracking?.service.photo) { res.status(404).end(); return; }
      const file = await tracking.service.photo(String(req.params.token ?? ''));
      if (!file) { res.status(404).end(); return; }
      res.setHeader('Content-Type', file.mimeType);
      res.send(file.buffer);
    } catch { if (!res.headersSent) res.status(404).end(); }
  });
  router.use(parserError);
  return router;
}
