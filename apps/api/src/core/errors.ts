/** Mã lỗi chuẩn của API (BE-03). FE dựa vào `code`, không dựa vào câu chữ. */
export const ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  TOO_MANY_REQUESTS: 429,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** Lỗi từng trường: đường dẫn trường (vd `horses.0.passportNo`) → thông báo. */
export type FieldErrors = Record<string, string>;

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fields?: FieldErrors,
  ) {
    super(message);
    this.status = ERROR_STATUS[code];
  }
}

export const badRequest = (message: string, fields?: FieldErrors) => new AppError('VALIDATION_ERROR', message, fields);
export const unauthenticated = (message = 'Cần đăng nhập') => new AppError('UNAUTHENTICATED', message);
export const forbidden = (message = 'Không có quyền thực hiện') => new AppError('FORBIDDEN', message);
export const notFound = (message = 'Không tìm thấy') => new AppError('NOT_FOUND', message);
export const conflict = (message: string) => new AppError('CONFLICT', message);
