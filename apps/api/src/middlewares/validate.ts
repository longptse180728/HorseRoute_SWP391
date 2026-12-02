import type { NextFunction, Request, Response } from 'express';
import { z, type ZodTypeAny } from 'zod';
import { badRequest, type FieldErrors } from '../core/errors.js';

type Schemas = { body?: ZodTypeAny; query?: ZodTypeAny; params?: ZodTypeAny };

/** Đổi lỗi Zod thành lỗi từng trường theo đường dẫn, vd `horses.0.passportNo`. */
export function zodFields(error: z.ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  return fields;
}

/**
 * Kiểm tra body/query/params bằng Zod (BE-03). Hợp lệ thì thay bằng dữ liệu đã chuẩn hóa;
 * sai thì trả 400 VALIDATION_ERROR kèm `fields`. Query đã kiểm tra nằm ở `res.locals.query`.
 */
export function validate(schemas: Schemas) {
  return (req: Request, res: Response, next: NextFunction) => {
    const fields: FieldErrors = {};
    for (const part of ['params', 'query', 'body'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const parsed = schema.safeParse(req[part]);
      if (!parsed.success) Object.assign(fields, zodFields(parsed.error));
      else if (part === 'query') res.locals.query = parsed.data;
      else (req as unknown as Record<string, unknown>)[part] = parsed.data;
    }
    if (Object.keys(fields).length) return next(badRequest('Dữ liệu không hợp lệ', fields));
    next();
  };
}
