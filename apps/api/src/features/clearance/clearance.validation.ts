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
export type ClearanceReview = z.infer<typeof clearanceReviewSchema>;
