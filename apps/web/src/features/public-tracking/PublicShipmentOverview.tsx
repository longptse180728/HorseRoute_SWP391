import type { PublicTrackingSnapshot } from '@my-project/shared';
import type { JourneyLanguage } from '../journey/journey.types';
import { formatTime, progressLabel, statusLabel, text } from './public-copy';

export default function PublicShipmentOverview({ snapshot, orderCode, language }: {
  snapshot: PublicTrackingSnapshot; orderCode: string; language: JourneyLanguage;
}) {
  const t = (vi: string, en: string) => text(language, vi, en);
  const dates = [[t('Khởi hành dự kiến', 'Planned departure'), snapshot.plannedDepartureAt],
    [t('Khởi hành thực tế', 'Actual departure'), snapshot.actualDepartureAt], [t('Đến dự kiến', 'Planned arrival'), snapshot.plannedArrivalAt],
    [t('Đến thực tế', 'Actual arrival'), snapshot.actualArrivalAt], [t('Đã giao', 'Delivered'), snapshot.deliveredAt]];
  const countries = { VN: t('Việt Nam', 'Vietnam'), KH: t('Campuchia', 'Cambodia'), CN: t('Trung Quốc', 'China') };
  const countryCodes = { VN: 'VN', CN: language === 'en' ? 'CN' : 'TQ', KH: 'CAM' };
  const routeEndpoint = (point: PublicTrackingSnapshot['origin']) => {
    const raw = point.label.trim();
    const isCountryOnly = !raw || raw === 'Việt Nam' || raw === 'Campuchia' || raw === 'Trung Quốc' || raw === countries[point.country];
    const name = isCountryOnly ? countries[point.country] : raw;
    return `${name} (${countryCodes[point.country]})`;
  };
  return <section className="pt-card pt-overview" aria-label={t('Thông tin vận đơn', 'Shipment overview')}>
    <div className="pt-card-heading"><div><p className="lab">{t('Mã vận đơn', 'Order code')}</p><h2>{orderCode}</h2></div>
      <span className="pt-status">{statusLabel(snapshot.status, language)}</span></div>
    <p className="pt-route">{routeEndpoint(snapshot.origin)} <span aria-hidden="true">→</span> {routeEndpoint(snapshot.destination)}</p>
    <p>{t('Số ngựa', 'Horse count')}: <strong>{snapshot.horseCount}</strong></p>
    <dl className="pt-dates">{dates.map(([label, at]) => <div key={label}><dt>{label}</dt><dd>{formatTime(at, language)}</dd></div>)}</dl>
    <div className="pt-progress"><h3>{t('Tiến độ hành trình', 'Journey progress')}</h3>
      <p>{progressLabel(snapshot.progress.label, language)}</p><small>{t('Trạng thái được ghi nhận từ hệ thống vận hành.', 'Status recorded by the shipment operation.')}</small></div>
    {snapshot.delay && <p className="pt-attention">{t('Đã quá giờ đến dự kiến từ', 'Past the planned arrival time since')} {formatTime(snapshot.delay.since, language)}.</p>}
    <p className="pt-muted">{t('Lần cập nhật hành trình gần nhất', 'Latest journey update')}: {formatTime(snapshot.lastTrackingUpdateAt, language)}</p>
  </section>;
}
