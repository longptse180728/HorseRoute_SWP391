import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PublicJourneyEventPhoto } from '@my-project/shared';
import { apiBaseUrl } from '../../lib/api-base';
import type { JourneyLanguage } from './journey.types';
import { isSafePublicPhotoUrl } from './public-journey-adapter';
import './public-checkin-photos.css';

function formatTakenAt(iso: string, language: JourneyLanguage): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-GB', {
    hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric',
  });
}

export default function PublicCheckinPhotoStrip({ photos, caption, language = 'vi' }: {
  photos?: PublicJourneyEventPhoto[];
  caption?: string;
  language?: JourneyLanguage;
}) {
  const seen = new Set<string>();
  const safePhotos = (photos ?? []).filter(p => {
    if (!p || typeof p.key !== 'string' || !p.key || seen.has(p.key) || !isSafePublicPhotoUrl(p.url) || !Number.isFinite(Date.parse(p.takenAt))) return false;
    seen.add(p.key);
    return true;
  }).slice(0, 5);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [failedUrls, setFailedUrls] = useState<Record<string, string>>({});
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const activeIndex = openKey ? safePhotos.findIndex(p => p.key === openKey) : -1;
  const isOpen = activeIndex >= 0;

  useEffect(() => {
    if (openKey && activeIndex < 0) setOpenKey(null);
  }, [openKey, activeIndex]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      if (prevFocus?.isConnected) prevFocus.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpenKey(null); }
      else if (e.key === 'ArrowRight' && activeIndex < safePhotos.length - 1) { e.preventDefault(); setOpenKey(safePhotos[activeIndex + 1].key); }
      else if (e.key === 'ArrowLeft' && activeIndex > 0) { e.preventDefault(); setOpenKey(safePhotos[activeIndex - 1].key); }
      else if (e.key === 'Tab') {
        const buttons = Array.from(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (!first || !last) return;
        if (!buttons.includes(document.activeElement as HTMLButtonElement) || (!e.shiftKey && document.activeElement === last)) {
          e.preventDefault(); (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, activeIndex, safePhotos]);

  if (safePhotos.length === 0) return null;

  const base = (apiBaseUrl || '/api/v1').replace(/\/+$/, '');
  const vi = language === 'vi';
  const loadErrorText = vi ? 'Không thể tải ảnh. Vui lòng tra cứu lại nếu cần.' : 'Unable to load photo. Please look up again if needed.';
  const activePhoto = isOpen ? safePhotos[activeIndex] : null;
  const activeSrc = activePhoto ? `${base}${activePhoto.url}` : '';
  const activeFailed = activePhoto ? failedUrls[activePhoto.key] === activePhoto.url : false;

  return (
    <>
      <div
        className="public-checkin-photo-strip"
        role="group"
        aria-label={caption ? `${vi ? 'Ảnh check-in' : 'Check-in photos'}: ${caption}` : (vi ? 'Ảnh check-in' : 'Check-in photos')}
      >
        {safePhotos.map((photo, index) => {
          const src = `${base}${photo.url}`;
          const failed = failedUrls[photo.key] === photo.url;
          const label = `${caption || (vi ? 'Ảnh check-in' : 'Check-in photo')} (${index + 1}/${safePhotos.length})`;
          if (failed) {
            return (
              <span key={photo.key} className="public-checkin-photo-error" role="status">
                {loadErrorText}
              </span>
            );
          }
          return (
            <button
              key={photo.key}
              type="button"
              className="public-checkin-photo-thumb"
              onClick={() => setOpenKey(photo.key)}
              aria-label={label}
            >
              <img
                src={src}
                alt={label}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setFailedUrls(prev => (prev[photo.key] === photo.url ? prev : { ...prev, [photo.key]: photo.url }))}
              />
            </button>
          );
        })}
      </div>

      {isOpen && activePhoto && typeof document !== 'undefined' && createPortal(
        <div
          ref={dialogRef}
          className="public-checkin-photo-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`${vi ? 'Ảnh' : 'Photo'} ${activeIndex + 1}/${safePhotos.length}`}
          onClick={e => { if (e.target === e.currentTarget) setOpenKey(null); }}
        >
          <div className="public-checkin-photo-lightbox-top">
            <span>{activeIndex + 1}/{safePhotos.length}</span>
            <button
              ref={closeRef}
              type="button"
              className="public-checkin-photo-lightbox-btn"
              onClick={() => setOpenKey(null)}
            >
              {vi ? 'Đóng' : 'Close'}
            </button>
          </div>
          <div className="public-checkin-photo-lightbox-stage" onClick={e => { if (e.target === e.currentTarget) setOpenKey(null); }}>
            {activeFailed ? (
              <span className="public-checkin-photo-error" role="status">{loadErrorText}</span>
            ) : (
              <img
                src={activeSrc}
                alt={caption || (vi ? 'Ảnh check-in' : 'Check-in photo')}
                referrerPolicy="no-referrer"
                onError={() => setFailedUrls(prev => (prev[activePhoto.key] === activePhoto.url ? prev : { ...prev, [activePhoto.key]: activePhoto.url }))}
              />
            )}
          </div>
          <div className="public-checkin-photo-lightbox-controls">
            {safePhotos.length > 1 && (
              <>
                <button
                  type="button"
                  className="public-checkin-photo-lightbox-btn"
                  disabled={activeIndex <= 0}
                  onClick={() => setOpenKey(safePhotos[activeIndex - 1].key)}
                >
                  {vi ? 'Ảnh trước' : 'Previous'}
                </button>
                <button
                  type="button"
                  className="public-checkin-photo-lightbox-btn"
                  disabled={activeIndex >= safePhotos.length - 1}
                  onClick={() => setOpenKey(safePhotos[activeIndex + 1].key)}
                >
                  {vi ? 'Ảnh sau' : 'Next'}
                </button>
              </>
            )}
            {caption && <span>{caption}</span>}
            {activePhoto.takenAt && <span>{formatTakenAt(activePhoto.takenAt, language)}</span>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
