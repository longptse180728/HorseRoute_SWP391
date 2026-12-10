import { useState, type ReactNode, type CSSProperties } from 'react';
import { CheckCircle, Info, WarningCircle } from '@phosphor-icons/react';
import './foundation.css';

export function Alert({ children, variant, type = 'info', title, message, description, action, closable, onClose, style, className = '', role }: {
  children?: ReactNode; variant?: 'info' | 'error' | 'success' | 'warning'; type?: 'info' | 'error' | 'success' | 'warning';
  title?: ReactNode; message?: ReactNode; description?: ReactNode; action?: ReactNode; showIcon?: boolean;
  closable?: boolean; onClose?: () => void; style?: CSSProperties; className?: string;
  role?: string;
}) {
  const [closed, setClosed] = useState(false);
  if (closed) return null;
  const tone = variant || type;
  const Icon = tone === 'error' || tone === 'warning' ? WarningCircle : tone === 'success' ? CheckCircle : Info;
  return <div style={style} className={`hr-alert hr-alert--${tone} hr-alert-${tone} ${className}`} role={role || (tone === 'error' ? 'alert' : 'status')}>
    <Icon size={20} aria-hidden="true" /><div className="hr-alert-content"><div className="hr-alert-message">{children || title || message}</div>{description && <div className="hr-alert-description">{description}</div>}</div>{action}
    {closable && <button className="hr-icon-button" type="button" aria-label="Đóng thông báo" onClick={() => { setClosed(true); onClose?.(); }}>×</button>}
  </div>;
}
