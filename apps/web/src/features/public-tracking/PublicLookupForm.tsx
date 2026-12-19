import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { JourneyLanguage } from '../journey/journey.types';
import { validateLookup, type LookupPair } from './lookup-input';
import { text } from './public-copy';

export default function PublicLookupForm({ language = 'vi', busy = false, cooldown = false, initial = null, onLookup }: {
  language?: JourneyLanguage; busy?: boolean; cooldown?: boolean; initial?: LookupPair | null; onLookup: (orderCode: string, phoneLast4: string) => boolean;
}) {
  const id = useId(), codeRef = useRef<HTMLInputElement>(null), phoneRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState(initial?.orderCode ?? ''), [phone, setPhone] = useState(initial?.phoneLast4 ?? ''), [dirty, setDirty] = useState(false);
  const [error, setError] = useState<'orderCode' | 'phoneLast4' | null>(null);
  const locked = useRef(false);
  const t = (vi: string, en: string) => text(language, vi, en);
  useEffect(() => {
    const clear = () => { setCode(''); setPhone(''); setError(null); locked.current = false; };
    window.addEventListener('pagehide', clear); return () => { window.removeEventListener('pagehide', clear); };
  }, []);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (cooldown || locked.current || (busy && !dirty)) return;
    const result = validateLookup(code, phone);
    if (!result.ok) { setError(result.field); (result.field === 'orderCode' ? codeRef : phoneRef).current?.focus(); return; }
    locked.current = true;
    try { setError(null); setDirty(false); onLookup(result.pair.orderCode, result.pair.phoneLast4); }
    finally { queueMicrotask(() => { locked.current = false; }); }
  }
  return <form className="pt-form" noValidate autoComplete="off" onSubmit={submit} aria-busy={busy}>
    <div><label htmlFor={`${id}-code`}>{t('Mã vận đơn', 'Order code')}</label>
      <input id={`${id}-code`} ref={codeRef} type="text" name="tracking-code" autoComplete="off" spellCheck={false} value={code}
        onChange={event => { setCode(event.target.value); setDirty(true); setError(null); }} placeholder="VCN-YYYYMMDD-NNNN"
        aria-invalid={error === 'orderCode'} aria-describedby={error === 'orderCode' ? `${id}-error` : undefined} /></div>
    <div><label htmlFor={`${id}-suffix`}>{t('4 số cuối SĐT người nhận', 'Last 4 digits of recipient phone')}</label>
      <input id={`${id}-suffix`} ref={phoneRef} type="text" inputMode="numeric" name="tracking-suffix" autoComplete="off" value={phone}
        onChange={event => { setPhone(event.target.value); setDirty(true); setError(null); }} placeholder="0012"
        aria-invalid={error === 'phoneLast4'} aria-describedby={`${id}-hint` + (error === 'phoneLast4' ? ` ${id}-error` : '')} />
      <small id={`${id}-hint`}>{t('Nhập đúng 4 chữ số, không nhập toàn bộ số điện thoại.', 'Enter exactly 4 digits, not the full phone number.')}</small></div>
    <button className="btn" type="submit" disabled={cooldown || (busy && !dirty)}>{busy && !dirty ? t('Đang tra cứu…', 'Looking up…') : t('Tra cứu vận đơn', 'Track shipment')}</button>
    {error && <p id={`${id}-error`} className="pt-form-error" role="alert">{error === 'orderCode'
      ? t('Mã vận đơn gồm tối đa 20 ký tự chữ, số và dấu gạch ngang.', 'Use up to 20 ASCII letters, digits and hyphens for the order code.')
      : t('Vui lòng nhập đúng 4 chữ số cuối SĐT người nhận.', 'Enter exactly 4 ASCII digits from the recipient phone.')}</p>}
  </form>;
}
