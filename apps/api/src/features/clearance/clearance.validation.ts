import { z } from 'zod';
import { CLEARANCE_KINDS } from '@my-project/shared';

const day = (label: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label} phải có dạng YYYY-MM-DD.`);

export const clearanceKindSchema = z.enum(CLEARANCE_KINDS, { errorMap: () => ({ message: 'Loại giấy tờ thông quan không hợp lệ.' }) });

export const clearanceReviewSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('VALID'),
    expiryDate: day('Ngày hết hạn').optional(),
    docNumber: z.string().trim().min(1, 'Nhập số giấy.').max(50, 'Số giấy tối đa 50 ký tự.').optional(),
    issuedDate: day('Ngày cấp').optional(),
  }).strict(),
  z.object({
    decision: z.literal('INVALID'),
    reason: z.string().trim().min(5, 'Lý do trả về cần ít nhất 5 ký tự.').max(255, 'Lý do tối đa 255 ký tự.'),
  }).strict(),
], { errorMap: () => ({ message: 'Kết quả duyệt phải là VALID hoặc INVALID.' }) });
export type ClearanceReview = z.infer<typeof clearanceReviewSchema>;

/** F-15: số liệu khách khai khi nộp giấy (gửi kèm file dạng multipart). */
export const clearanceDeclarationSchema = z.object({
  docNumber: z.string({ required_error: 'Nhập số giấy.' }).trim().min(1, 'Nhập số giấy.').max(50, 'Số giấy tối đa 50 ký tự.'),
  issuedDate: day('Ngày cấp'),
  expiryDate: z.union([day('Ngày hết hạn'), z.literal('')]).optional().transform(v => v || null),
}).strict();
