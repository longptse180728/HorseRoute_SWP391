import { useEffect, useId, useRef, type ReactNode, type CSSProperties } from 'react';
import { X } from '@phosphor-icons/react';
import './foundation.css';

// Native modal dialogs supply the top layer, focus containment and inert background.
// A counter keeps scroll locked when more than one dialog is mounted.
let scrollLocks = 0;
let previousOverflow = '';

export function Dialog({ open = true, title, children, onClose, busy = false, closeLabel = 'Đóng hộp thoại', className = '', style, closable = true, keyboard = true, maskClosable = false, hideHeader = false }: {
  open?: boolean; title: ReactNode; children: ReactNode; onClose: () => void;
  busy?: boolean; closeLabel?: string; className?: string; style?: CSSProperties; closable?: boolean; keyboard?: boolean; maskClosable?: boolean; hideHeader?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const previousFocus = document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    if (scrollLocks++ === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    return () => {
      dialog.close();
      if (--scrollLocks === 0) document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [open]);
  return <dialog ref={ref} aria-labelledby={titleId} aria-modal="true" aria-busy={busy || undefined}
    style={style} className={`hr-dialog ${className}`} onClick={event => { if (maskClosable && !busy && event.target === event.currentTarget) { const box = event.currentTarget.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose(); } }} onCancel={event => { event.preventDefault(); if (!busy && keyboard) onClose(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
      )).filter(node => node.getClientRects().length > 0);
      const first = controls[0], last = controls[controls.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }}>
    <div className="hr-dialog__header" style={hideHeader ? { display: 'none' } : undefined}>
      <h2 className="hr-dialog__title" id={titleId}>{title}</h2>
      {closable && <button className="hr-icon-button hr-modal-close" type="button" disabled={busy} aria-label={closeLabel} onClick={onClose}><X size={20} aria-hidden="true" /></button>}
    </div>
    <div className="hr-dialog__body">{children}</div>
  </dialog>;
}
