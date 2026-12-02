import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AppError, notFound } from '../core/errors.js';
import { errorInfo, logger } from '../core/logger.js';
import { zodFields } from './validate.js';

/** Không có route nào khớp. */
export function notFoundHandler(_req: Request, _res: Response, next: NextFunction) {
  next(notFound('Đường dẫn API không tồn tại'));
}

/** Mọi lỗi trả về `{ error: { code, message, fields?, requestId } }` (BE-03). */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  let appErr: AppError;
  if (err instanceof AppError) appErr = err;
  else if (err instanceof z.ZodError) appErr = new AppError('VALIDATION_ERROR', 'Dữ liệu không hợp lệ', zodFields(err));
  else if (isBodyParserError(err)) {
    appErr =
      err.type === 'entity.too.large'
        ? new AppError('PAYLOAD_TOO_LARGE', 'Dữ liệu gửi lên quá lớn')
        : new AppError('VALIDATION_ERROR', 'JSON không hợp lệ');
  } else {
    logger.error('unhandled_error', { requestId: req.requestId, ...errorInfo(err) });
    appErr = new AppError('INTERNAL', 'Lỗi hệ thống, vui lòng thử lại');
  }
  res.status(appErr.status).json({
    error: { code: appErr.code, message: appErr.message, fields: appErr.fields, requestId: req.requestId },
  });
}

function isBodyParserError(err: unknown): err is { type: string } {
  return (
    typeof err === 'object' && err !== null && 'type' in err && typeof (err as { type: unknown }).type === 'string'
  );
}
