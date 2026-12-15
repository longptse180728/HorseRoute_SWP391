import { forwardRef, type ButtonHTMLAttributes } from 'react';
import './foundation.css';

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  type?: 'button' | 'submit' | 'reset' | 'primary' | 'default' | 'text' | 'link' | 'dashed';
  htmlType?: 'button' | 'submit' | 'reset';
  icon?: React.ReactNode;
  size?: 'small' | 'middle' | 'large';
  danger?: boolean;
  block?: boolean;
  ghost?: boolean;
  shape?: string;
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  fullWidth?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, loading = false, fullWidth, disabled, className = '', children, type = 'button', htmlType, icon, size = 'middle', danger, block, ghost, shape, ...props }, ref,
) {
  const appearance = danger ? 'danger' : variant || (type === 'primary' ? 'primary' : 'secondary');
  return <button {...props} ref={ref} data-icon-only={icon && !children ? 'true' : undefined} type={htmlType || (['submit', 'reset'].includes(type) ? type as 'submit' | 'reset' : 'button')} disabled={disabled || loading} aria-busy={loading || undefined}
    className={`hr-btn hr-button hr-button--${appearance} hr-btn-${type} hr-btn-${size}${fullWidth || block ? ' hr-button--full' : ''}${ghost ? ' hr-btn-ghost hr-btn-background-ghost' : ''}${shape === 'circle' ? ' hr-btn-circle' : ''}${appearance === 'danger' ? ' hr-btn-dangerous' : ''}${loading ? ' hr-btn-loading' : ''} ${className}`}>
    {loading ? <span className="hr-spinner" aria-hidden="true" /> : icon}{children}
  </button>;
});
