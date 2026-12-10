import { useState } from 'react';
import type { PublicTrackingSnapshot } from '@my-project/shared';
import { apiBaseUrl } from '../../lib/api-base';
import type { JourneyLanguage } from '../journey/journey.types';
import { formatTime, text } from './public-copy';

export default function PublicWelfareSummary({ care, language }: {
  welfare?: PublicTrackingSnapshot['welfare']; care?: PublicTrackingSnapshot['care']; language: JourneyLanguage;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const t = (vi: string, en: string) => text(language, vi, en);
  const activityLabels = { FEED: t('Cho ăn', 'Feeding'), WATER: t('Uống nước', 'Watering'), REST: t('Nghỉ chân', 'Rest') };
  const summary = care?.summary ?? { meals: 0, waterLiters: 0, rests: 0, restMinutes: 0 };
  const careItems = care?.items ?? [];
  const photos = care?.photos ?? [];
  const base = (apiBaseUrl || '/api/v1').replace(/\/+$/, '');
  return (
    <section className="pt-card" aria-label={t('Nhật ký chăm sóc ngựa', 'Horse care log')}>
      <h2>{t('Nhật ký chăm sóc ngựa', 'Horse care log')}</h2>
      <p className="pt-muted">
        <strong>{summary.meals}</strong> {t('bữa ăn', 'meals')} · <strong>{summary.waterLiters} L</strong> {t('nước', 'water')} · <strong>{summary.rests}</strong> {t('lần nghỉ chân', 'rests')}
      </p>
      {!careItems.length ? (
        <p className="pt-muted">{t('Chưa có nhật ký chăm sóc ngựa.', 'No horse care activities recorded yet.')}</p>
      ) : (
        <ul className="journey-events">
          {careItems.map(item => (
            <li key={item.key}>
              <time dateTime={item.performedAt}>{formatTime(item.performedAt, language)}</time>
              <span className="trk-event-dot" aria-hidden="true" />
              <div>
                <strong>{activityLabels[item.activityType]}{item.horseName ? ` · ${item.horseName}` : ''}</strong>
                {item.detail && <p className="pt-muted">{item.detail}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {photos.length > 0 && (
        <div className="pt-care-photos">
          <h3>{t('Ảnh trong chuyến', 'Trip photos')} <small>({photos.length} {t('ảnh', 'photos')})</small></h3>
          <div className="pt-photo-grid">
            {photos.map(photo => {
              const src = `${base}${photo.url}`;
              const caption = `${activityLabels[photo.activityType]}${photo.horseName ? ` · ${photo.horseName}` : ''} · ${formatTime(photo.performedAt, language)}`;
              return (
                <figure key={photo.key} className="pt-photo-item">
                  <button type="button" className="pt-photo-btn" onClick={() => setPreviewUrl(src)} aria-label={caption}>
                    <img src={src} alt={caption} loading="lazy" />
                  </button>
                  <figcaption>{caption}</figcaption>
                </figure>
              );
            })}
          </div>
        </div>
      )}
      {previewUrl && (
        <div className="pt-lightbox" role="dialog" aria-modal="true" onClick={() => setPreviewUrl(null)}>
          <img src={previewUrl} alt={t('Ảnh chăm sóc ngựa', 'Horse care photo')} onClick={e => e.stopPropagation()} />
          <button type="button" className="btn line pt-lightbox-close" onClick={() => setPreviewUrl(null)}>{t('Đóng', 'Close')}</button>
        </div>
      )}
    </section>
  );
}
