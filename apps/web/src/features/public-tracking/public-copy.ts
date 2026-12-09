import type { PublicTrackingSnapshot } from '@my-project/shared';
import type { JourneyLanguage } from '../journey/journey.types';
export const text = (language: JourneyLanguage, vi: string, en: string) => language === 'vi' ? vi : en;
const statuses = {
  vi: { APPROVED: 'Đã duyệt', PREPARING: 'Đang chuẩn bị', READY: 'Sẵn sàng', IN_TRANSIT: 'Đang vận chuyển', DELIVERED: 'Đã giao', CANCELLED: 'Đã hủy', REJECTED: 'Đã từ chối' },
  en: { APPROVED: 'Approved', PREPARING: 'Preparing', READY: 'Ready', IN_TRANSIT: 'In transit', DELIVERED: 'Delivered', CANCELLED: 'Cancelled', REJECTED: 'Rejected' },
};
export const statusLabel = (status: PublicTrackingSnapshot['status'], language: JourneyLanguage) => statuses[language][status];
export function progressLabel(label: string, language: JourneyLanguage): string {
  const status = (Object.keys(statuses.vi) as PublicTrackingSnapshot['status'][]).find(key => statuses.vi[key] === label);
  return status ? statuses[language][status] : text(language, 'Chưa có thông tin', 'Not available');
}
export function formatTime(at: string | number | null, language: JourneyLanguage): string {
  if (at === null || !Number.isFinite(new Date(at).getTime())) return text(language, 'Chưa có thông tin', 'Not available');
  return new Intl.DateTimeFormat(language === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at));
}
