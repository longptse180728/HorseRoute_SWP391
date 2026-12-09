import { z } from 'zod';
import { CLEARANCE_KINDS } from '@my-project/shared';

export const clearanceKindSchema = z.enum(CLEARANCE_KINDS, { errorMap: () => ({ message: 'Loại giấy tờ thông quan không hợp lệ.' }) });

export const clearanceReviewSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('VALID'),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày hết hạn phải có dạng YYYY-MM-DD.').optional(),
  }).strict(),
  z.object({
    decision: z.literal('INVALID'),
    reason: z.string().trim().min(5, 'Lý do trả về cần ít nhất 5 ký tự.').max(255, 'Lý do tối đa 255 ký tự.'),
  }).strict(),
], { errorMap: () => ({ message: 'Kết quả duyệt phải là VALID hoặc INVALID.' }) });
/** F-15 nhóm B: ngày hết hạn gửi kèm file (multipart), chỉ với giấy có hạn. */
export const companyUploadSchema = z.object({
  expiryDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày hết hạn phải có dạng YYYY-MM-DD.'), z.literal('')]).optional().transform(v => v || null),
}).strict();
export type ClearanceReview = z.infer<typeof clearanceReviewSchema>;
