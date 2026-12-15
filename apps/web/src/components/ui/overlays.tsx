import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle, Info, WarningCircle, X } from '@phosphor-icons/react';
import { Dialog } from './Dialog';
import { Button, type ButtonProps } from './Button';

export type ModalOptions = {
  open?: boolean; title?: ReactNode; children?: ReactNode; content?: ReactNode; footer?: ReactNode | ((origin: ReactNode) => ReactNode);
  onOk?: () => unknown; onCancel?: () => unknown; afterClose?: () => void;
  okText?: string; cancelText?: string; okButtonProps?: ButtonProps; cancelButtonProps?: ButtonProps;
  confirmLoading?: boolean; closable?: boolean; keyboard?: boolean; maskClosable?: boolean; mask?: { closable?: boolean };
  width?: number | string; style?: CSSProperties; className?: string; rootClassName?: string; zIndex?: number;
  centered?: boolean; destroyOnHidden?: boolean; destroyOnClose?: boolean; forceRender?: boolean; styles?: { body?: CSSProperties; header?: CSSProperties; footer?: CSSProperties; container?: CSSProperties };
};
function ModalView({ open, title, children, content, footer, onOk, onCancel, afterClose, okText = 'Xác nhận', cancelText = 'Quay lại', okButtonProps, cancelButtonProps, confirmLoading, closable = true, keyboard = true, maskClosable = true, mask, width = 520, style, className = '', rootClassName = '', styles }: ModalOptions) {
  const wasOpen = useRef(false);
  useEffect(() => { if (wasOpen.current && !open) afterClose?.(); wasOpen.current = !!open; }, [open, afterClose]);
  if (!open) return null;
  const actions = <div className="hr-action-group"><Button variant="secondary" {...cancelButtonProps} disabled={confirmLoading || cancelButtonProps?.disabled} onClick={() => onCancel?.()}>{cancelText}</Button><Button variant="primary" {...okButtonProps} loading={confirmLoading} onClick={() => onOk?.()}>{okText}</Button></div>;
  return <Dialog title={title == null ? <span className="hr-visually-hidden">Thông báo</span> : <span className="hr-modal-title">{title}</span>} hideHeader={title == null && !closable} open busy={confirmLoading} onClose={() => onCancel?.()} closable={closable} keyboard={keyboard} maskClosable={mask?.closable ?? maskClosable}
    style={{ width: typeof width === 'number' ? `min(${width}px, calc(100% - 32px))` : width, ...styles?.container, ...style }} className={`hr-modal ${rootClassName} ${className}`}>
    <div className="hr-modal-content"><div className="hr-modal-body" style={styles?.body}>{children ?? content}</div>
      {footer !== null && <div className="hr-dialog__actions hr-modal-footer" style={styles?.footer}>{typeof footer === 'function' ? footer(actions) : footer === undefined ? actions : footer}</div>}
    </div>
  </Dialog>;
}
type Confirmation = { id: number; owner: string; options: ModalOptions; resolve: (value: boolean) => void };
let serial = 0, confirmations: Confirmation[] = [];
const modalListeners = new Set<() => void>();
const modalSubscribe = (fn: () => void) => { modalListeners.add(fn); return () => { modalListeners.delete(fn); }; };
const modalSnapshot = () => confirmations;
const modalPublish = () => modalListeners.forEach(fn => fn());
function confirm(options: ModalOptions, owner = 'global') {
  const id = ++serial;
  let resolve!: (value: boolean) => void;
  const promise = new Promise<boolean>(done => { resolve = done; });
  confirmations = [...confirmations, { id, owner, options, resolve }]; modalPublish();
  return Object.assign(promise, {
    destroy: () => finishConfirmation(id, false),
    update: (next: ModalOptions) => { confirmations = confirmations.map(item => item.id === id ? { ...item, options: { ...item.options, ...next } } : item); modalPublish(); },
  });
}
function finishConfirmation(id: number, value: boolean) {
  const item = confirmations.find(c => c.id === id);
  if (!item) return;
  confirmations = confirmations.filter(c => c.id !== id); item.resolve(value); modalPublish();
}
function ConfirmationView({ item }: { item: Confirmation }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function answer(ok: boolean) {
    if (busy) return;
    setBusy(true); setError('');
    try { await (ok ? item.options.onOk?.() : item.options.onCancel?.()); finishConfirmation(item.id, ok); }
    catch (e) { setError(e instanceof Error ? e.message : 'Không thể hoàn tất. Vui lòng thử lại.'); }
    finally { setBusy(false); }
  }
  return <ModalView {...item.options} open className={`hr-modal-confirm ${item.options.className || ''}`} confirmLoading={busy} maskClosable={false} onOk={() => void answer(true)} onCancel={() => void answer(false)}>
    {item.options.content}{error && <p className="hr-field__error" role="alert">{error}</p>}
  </ModalView>;
}
function ModalRegion({ owner }: { owner: string }) {
  const items = useSyncExternalStore(modalSubscribe, modalSnapshot, modalSnapshot);
  useEffect(() => () => { for (const item of confirmations.filter(c => c.owner === owner)) finishConfirmation(item.id, false); }, [owner]);
  return <>{items.filter(item => item.owner === owner).map(item => <ConfirmationView key={item.id} item={item} />)}</>;
}
const modalApi = { confirm: (options: ModalOptions) => confirm(options), info: (options: ModalOptions) => confirm({ ...options, cancelButtonProps: { style: { display: 'none' } } }), destroyAll: () => { for (const item of [...confirmations]) finishConfirmation(item.id, false); } };
function useModal() {
  const owner = useId();
  const api = useMemo(() => ({ ...modalApi, confirm: (options: ModalOptions) => confirm(options, owner) }), [owner]);
  return [api, <ModalRegion owner={owner} key={owner} />] as const;
}
export const Modal = Object.assign(ModalView, modalApi, { useModal });

export function Drawer({ open, onClose, children, title, width = 400, placement = 'right', rootClassName = '', className = '', styles, ...props }: {
  open?: boolean; onClose?: () => void; children?: ReactNode; title?: ReactNode; width?: number | string; placement?: string;
  rootClassName?: string; className?: string; styles?: { body?: CSSProperties; header?: CSSProperties }; destroyOnHidden?: boolean;
  footer?: ReactNode; extra?: ReactNode; closable?: boolean; maskClosable?: boolean; size?: number;
}) {
  if (!open) return null;
  const drawerWidth = props.size ?? width;
  return <Dialog title={title || 'Điều hướng'} onClose={() => onClose?.()} className={`hr-drawer hr-drawer-${placement} ${rootClassName} ${className}`} style={{ width: typeof drawerWidth === 'number' ? `min(${drawerWidth}px, calc(100% - 24px))` : drawerWidth }} closable={props.closable} maskClosable={props.maskClosable ?? true}>
    <div className="hr-drawer-content" style={styles?.body}>{props.extra && <div className="hr-drawer-extra">{props.extra}</div>}{children}</div>{props.footer}
  </Dialog>;
}

type PopupProps = { children?: ReactNode; title?: ReactNode; content?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void; trigger?: string | string[]; placement?: string; overlayClassName?: string; classNames?: { root?: string }; styles?: { body?: CSSProperties }; arrow?: boolean; mouseEnterDelay?: number };
export function Popover({ children, title, content, open: controlled, onOpenChange, overlayClassName, classNames, styles }: PopupProps) {
  const [local, setLocal] = useState(false);
  const open = controlled === undefined ? local : controlled;
  const root = useRef<HTMLSpanElement>(null);
  const id = useId();
  const change = (next: boolean) => { setLocal(next); onOpenChange?.(next); };
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) change(false); };
    document.addEventListener('pointerdown', dismiss); return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  const child = isValidElement(children) ? children as ReactElement<any> : <button type="button">{children}</button>;
  return <span ref={root} className="hr-popover-anchor" onKeyDown={e => { if (e.key === 'Escape' && open) { e.stopPropagation(); change(false); root.current?.querySelector<HTMLElement>('button')?.focus(); } }}>
    {cloneElement(child, { 'aria-expanded': open, 'aria-controls': open ? id : undefined, onClick: (e: React.MouseEvent) => { child.props.onClick?.(e); change(!open); } })}
    {open && <div className={`hr-popover ${overlayClassName || ''} ${classNames?.root || ''}`} id={id} style={styles?.body}>{title && <div className="hr-popover-title">{title}</div>}<div className="hr-popover-inner-content">{content}</div></div>}
  </span>;
}
export function Tooltip({ children, title }: PopupProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <span className="hr-tooltip-anchor" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}>
    {isValidElement(children) ? cloneElement(children as ReactElement<any>, { 'aria-describedby': title ? id : undefined }) : children}
    {title && open && <span id={id} className="hr-tooltip" role="tooltip">{title}</span>}
  </span>;
}
export type MenuItem = { key: string; label?: ReactNode; icon?: ReactNode; danger?: boolean; disabled?: boolean; type?: string; onClick?: () => void };
export type MenuProps = { items?: (MenuItem | null)[]; selectedKeys?: string[]; onClick?: (info: { key: string }) => void; theme?: string; mode?: string; inlineCollapsed?: boolean; className?: string };
export function Dropdown({ children, menu, trigger }: { children: ReactNode; menu: MenuProps; trigger?: string[] }) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen} content={<div className="hr-dropdown-menu" role="menu">{menu.items?.map(item => item && (item.type === 'divider' ? <hr key={item.key} /> : <button key={item.key} type="button" role="menuitem" disabled={item.disabled} className={item.danger ? 'is-danger' : ''} onClick={() => { item.onClick?.(); menu.onClick?.({ key: item.key }); setOpen(false); }}>{item.icon}{item.label}</button>))}</div>}>{children}</Popover>;
}

export type NoticeOptions = { key?: string | number; title?: ReactNode; message?: ReactNode; description?: ReactNode; type?: string; duration?: number; className?: string; icon?: ReactNode; onClick?: () => void; onClose?: () => void; role?: 'alert' | 'status'; placement?: string; btn?: ReactNode; actions?: ReactNode };
type Notice = NoticeOptions & { id: number; owner: string };
let notices: Notice[] = [];
const toastListeners = new Set<() => void>();
const toastSubscribe = (fn: () => void) => { toastListeners.add(fn); return () => { toastListeners.delete(fn); }; };
const toastSnapshot = () => notices;
const toastPublish = () => toastListeners.forEach(fn => fn());
function dismissNotice(id: number, notify = true) { const item = notices.find(n => n.id === id); notices = notices.filter(n => n.id !== id); toastPublish(); if (notify) item?.onClose?.(); }
function notificationApi(owner: string, config: { maxCount?: number; placement?: string } = {}) {
  const open = (options: NoticeOptions) => {
    const existing = options.key === undefined ? undefined : notices.find(n => n.owner === owner && n.key === options.key);
    const notice = { ...options, placement: options.placement || config.placement || 'topRight', owner, id: existing?.id ?? ++serial };
    notices = existing ? notices.map(n => n.id === existing.id ? notice : n) : [...notices, notice];
    const owned = notices.filter(n => n.owner === owner);
    if (owned.length > (config.maxCount || 4)) dismissNotice(owned[0].id, false);
    toastPublish(); return () => dismissNotice(notice.id);
  };
  return { open, destroy: (key?: string | number) => { for (const item of [...notices]) if (item.owner === owner && (key === undefined || item.key === key)) dismissNotice(item.id, false); },
    success: (options: NoticeOptions) => open({ ...options, type: 'success' }), error: (options: NoticeOptions) => open({ ...options, type: 'error' }), info: (options: NoticeOptions) => open({ ...options, type: 'info' }), warning: (options: NoticeOptions) => open({ ...options, type: 'warning' }),
  };
}
function Toast({ item }: { item: Notice }) {
  const [paused, setPaused] = useState(false);
  const remaining = useRef((item.duration ?? 4) * 1000);
  useEffect(() => { remaining.current = (item.duration ?? 4) * 1000; }, [item]);
  useEffect(() => {
    if (paused || item.duration === 0) return;
    const start = Date.now(), timeout = setTimeout(() => dismissNotice(item.id), remaining.current);
    return () => { clearTimeout(timeout); remaining.current = Math.max(0, remaining.current - (Date.now() - start)); };
  }, [item, paused]);
  const Icon = item.type === 'success' ? CheckCircle : item.type === 'error' || item.type === 'warning' ? WarningCircle : Info;
  return <div className={`hr-notification-notice ${item.className || ''} is-${item.type || 'info'}`} role={item.role || (item.type === 'error' ? 'alert' : 'status')} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false); }}>
    {item.icon || <Icon size={23} aria-hidden="true" />}
    <div className="hr-notification-notice-content">{item.onClick ? <div role="button" tabIndex={0} className="hr-notification-open" onClick={item.onClick} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.onClick?.(); } }}><strong className="hr-notification-notice-message">{item.title || item.message}</strong><span className="hr-notification-notice-description">{item.description}</span></div> : <><strong className="hr-notification-notice-message">{item.title || item.message}</strong><div className="hr-notification-notice-description">{item.description}</div></>}{item.actions || item.btn}</div>
    <button type="button" className="hr-notification-notice-close hr-icon-button" aria-label="Đóng thông báo" onClick={() => dismissNotice(item.id)}><X size={17} /></button>
  </div>;
}
function ToastRegion({ owner }: { owner: string }) {
  const items = useSyncExternalStore(toastSubscribe, toastSnapshot, toastSnapshot).filter(n => n.owner === owner);
  useEffect(() => () => { for (const item of [...notices]) if (item.owner === owner) dismissNotice(item.id, false); }, [owner]);
  if (typeof document === 'undefined') return null;
  return createPortal(<>{['topRight', 'bottomRight', 'topLeft', 'bottomLeft'].map(placement => <div key={placement} className={`hr-notification hr-notification-${placement}`} aria-label="Thông báo">{items.filter(n => n.placement === placement).map(n => <Toast key={n.id} item={n} />)}</div>)}</>, document.body);
}
function useNotification(options: { placement?: string; maxCount?: number; top?: number; bottom?: number; stack?: unknown; pauseOnHover?: boolean; showProgress?: boolean } = {}) {
  const owner = useId();
  const api = useMemo(() => notificationApi(owner, options), [owner, options.placement, options.maxCount]);
  return [api, <ToastRegion owner={owner} key={owner} />] as const;
}
const globalNotification = notificationApi('global');
export const notification = { ...globalNotification, useNotification };
type FeedbackInput = ReactNode | { content: ReactNode; key?: string | number; duration?: number; onClose?: () => void };
function showFeedback(type: string, input: FeedbackInput, duration?: number | (() => void), onClose?: () => void) {
  const opts = input && typeof input === 'object' && 'content' in input ? input : { content: input as ReactNode };
  let resolve!: () => void;
  const done = new Promise<void>(r => { resolve = r; });
  const titles: Record<string, string> = { success: 'Thao tác thành công', error: 'Không thể hoàn tất', warning: 'Cần chú ý', info: 'Thông tin cập nhật', loading: 'Đang xử lý' };
  const close = globalNotification.open({ key: opts.key ?? (typeof opts.content === 'string' ? `${type}:${opts.content}` : undefined), type,
    title: titles[type], description: opts.content, duration: type === 'loading' ? 0 : opts.duration ?? (typeof duration === 'number' ? duration : type === 'error' ? 8 : 4),
    onClose: () => { opts.onClose?.(); (typeof duration === 'function' ? duration : onClose)?.(); resolve(); },
  });
  return Object.assign(close, { then: done.then.bind(done), promise: done });
}
export const feedback = { modal: modalApi, notification: globalNotification, message: {
  success: (input: FeedbackInput, duration?: number | (() => void), close?: () => void) => showFeedback('success', input, duration, close),
  error: (input: FeedbackInput, duration?: number | (() => void), close?: () => void) => showFeedback('error', input, duration, close),
  warning: (input: FeedbackInput, duration?: number | (() => void), close?: () => void) => showFeedback('warning', input, duration, close),
  info: (input: FeedbackInput, duration?: number | (() => void), close?: () => void) => showFeedback('info', input, duration, close),
  loading: (input: FeedbackInput, duration?: number | (() => void), close?: () => void) => showFeedback('loading', input, duration, close),
  destroy: globalNotification.destroy,
} };
export function FeedbackProvider({ children }: { children: ReactNode }) { return <>{children}<ToastRegion owner="global" /><ModalRegion owner="global" /></>; }
