import { useEffect, useRef } from 'react';
import PublicJourneyMap from '../journey/PublicJourneyMap';
import PublicJourneyTimeline from '../journey/PublicJourneyTimeline';
import PublicLookupForm from './PublicLookupForm';
import PublicShipmentOverview from './PublicShipmentOverview';
import PublicWelfareSummary from './PublicWelfareSummary';
import PublicTrackingLayout from './PublicTrackingLayout';
import { usePublicPreferences } from './public-preferences';
import { usePublicTracking } from './usePublicTracking';
import { formatTime, text } from './public-copy';

export default function PublicTrackingPage() {
  const preferences = usePublicPreferences(), { language } = preferences;
  const { state, submit, refresh } = usePublicTracking();
  const messageRef = useRef<HTMLDivElement>(null);
  const t = (vi: string, en: string) => text(language, vi, en);
  useEffect(() => {
    const original = document.title;
    document.title = language === 'vi' ? 'Tra cứu vận đơn | HorseRoute' : 'Track a shipment | HorseRoute';
    return () => { document.title = original; };
  }, [language]);
  useEffect(() => {
    const existing = document.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    const meta = existing ?? document.createElement('meta'), previous = meta.content;
    meta.name = 'referrer'; meta.content = 'no-referrer'; if (!existing) document.head.appendChild(meta);
    return () => { if (existing) meta.content = previous; else meta.remove(); };
  }, []);
  useEffect(() => {
    if (['unavailable', 'error', 'invalid'].includes(state.phase)) messageRef.current?.focus({ preventScroll: true });
  }, [state.phase]);
  const message = state.phase === 'unavailable'
    ? t('Không tìm thấy vận đơn hoặc thông tin tra cứu không chính xác.', 'Shipment unavailable or lookup information is incorrect.')
    : state.phase === 'invalid' ? t('Thông tin tra cứu không hợp lệ. Vui lòng kiểm tra lại.', 'The lookup information is invalid. Please check it.')
    : state.phase === 'throttled' ? t('Vui lòng chờ trước khi tra cứu lại.', 'Please wait before trying again.')
    : state.phase === 'stale' ? t('Chưa thể cập nhật. Thông tin bên dưới được giữ từ lần tra cứu thành công gần nhất.', 'Unable to update. The last successful snapshot is shown below.')
    : state.phase === 'error' ? t('Tạm thời không thể tra cứu. Vui lòng thử lại.', 'Tracking is temporarily unavailable. Please try again.')
    : state.busy ? t('Đang tra cứu…', 'Looking up…') : state.snapshot ? t('Thông tin vận đơn đã được cập nhật.', 'Shipment information has been updated.') : '';
  return <PublicTrackingLayout {...preferences}>
    <main className="wrap pt-main">
      <div className="pt-heading"><span className="lab">HorseRoute</span><h1>{t('Tra cứu vận đơn', 'Track a shipment')}</h1>
        <p>{t('Nhập mã vận đơn và 4 số cuối điện thoại người nhận để xem các mốc hành trình được công bố.', 'Enter the order code and last 4 digits of the recipient phone to view shareable journey updates.')}</p></div>
      <section className="pt-card pt-lookup" aria-label={t('Tra cứu vận đơn', 'Track a shipment')}>
        <PublicLookupForm key={state.resetEpoch} language={language} busy={state.busy} cooldown={state.retryAt !== null} onLookup={submit} />
      </section>
      <div className={'pt-message ' + (state.error ? 'has-error' : '')} ref={messageRef} tabIndex={-1} role="status" aria-live="polite" aria-atomic="true">
        {message}{state.retryAt !== null && <p>{t('Có thể thử lại sau', 'Try again after')} {formatTime(state.retryAt, language)}.</p>}
      </div>
      {state.snapshot && state.verifiedCode && <>
        <PublicShipmentOverview snapshot={state.snapshot} orderCode={state.verifiedCode} language={language} />
        <div className="pt-grid"><div className="pt-stack">
          <section className="pt-card"><h2>{t('Bản đồ hành trình', 'Journey map')}</h2>
            <PublicJourneyMap map={state.snapshot.map} language={language} colors={{ planned: '#b9cfc9', confirmed: '#0b3b42', casing: '#ffffff' }} /></section>
          <section className="pt-card"><PublicJourneyTimeline timeline={state.snapshot} language={language} /></section>
        </div><aside className="pt-stack">
          <PublicWelfareSummary welfare={state.snapshot.welfare} language={language} />
          <section className="pt-card" aria-label={t('Cập nhật tra cứu', 'Tracking updates')}><h2>{t('Cập nhật tra cứu', 'Tracking updates')}</h2>
            <p>{t('Tra cứu thành công gần nhất', 'Last successful lookup')}: {formatTime(state.lastSuccessAt, language)}</p>
            <p className="pt-muted">{t('Thời điểm snapshot từ máy chủ', 'Server snapshot time')}: {formatTime(state.snapshot.fetchedAt, language)}</p>
            <button type="button" className="btn line" onClick={refresh} disabled={state.busy || state.retryAt !== null}>{state.busy ? t('Đang cập nhật…', 'Updating…') : t('Làm mới', 'Refresh')}</button>
          </section>
        </aside></div>
      </>}
      {!state.snapshot && !state.busy && state.phase !== 'idle' && state.phase !== 'unavailable' && <button type="button" className="btn line" onClick={refresh} disabled={state.retryAt !== null}>{t('Thử lại', 'Retry')}</button>}
    </main>
  </PublicTrackingLayout>;
}
