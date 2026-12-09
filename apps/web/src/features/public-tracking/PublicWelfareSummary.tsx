import type { PublicTrackingSnapshot } from '@my-project/shared';
import type { JourneyLanguage } from '../journey/journey.types';
import { formatTime, text } from './public-copy';
export default function PublicWelfareSummary({ welfare, language }: { welfare: PublicTrackingSnapshot['welfare']; language: JourneyLanguage }) {
  const t = (vi: string, en: string) => text(language, vi, en);
  const labels = { NOT_REPORTED: t('Chưa có báo cáo tình trạng ngựa.', 'No horse condition reports are available.'),
    REPORTED_STABLE: t('Các báo cáo gần nhất ghi nhận ổn định.', 'The latest reports recorded stable conditions.'),
    ATTENTION: t('Có báo cáo cần lưu ý.', 'Some reports require attention.'),
    PARTIAL: t('Chưa có báo cáo đầy đủ cho tất cả ngựa.', 'Reports are not yet available for all horses.') };
  return <section className="pt-card" aria-label={t('Tình trạng ngựa', 'Horse condition reports')}>
    <h2>{t('Tình trạng ngựa', 'Horse condition reports')}</h2><p className={welfare.state === 'ATTENTION' ? 'pt-attention' : undefined}>{labels[welfare.state]}</p>
    <dl className="pt-counts"><div><dt>{t('Đã có báo cáo', 'Reported')}</dt><dd>{welfare.reportedCount}</dd></div>
      <div><dt>{t('Chưa có báo cáo', 'Not reported')}</dt><dd>{welfare.notReportedCount}</dd></div>
      <div><dt>{t('Cần lưu ý', 'Attention')}</dt><dd>{welfare.attentionCount}</dd></div></dl>
    <p className="pt-muted">{t('Thời điểm báo cáo gần nhất', 'Latest report time')}: {formatTime(welfare.lastReportedAt, language)}</p>
    <small>{t('Thông tin phản ánh các báo cáo đã công bố, không phải đánh giá sức khỏe liên tục.', 'These are published reports, not a continuous health assessment.')}</small>
  </section>;
}
