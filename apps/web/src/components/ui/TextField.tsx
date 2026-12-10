import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Eye, EyeSlash } from '@phosphor-icons/react';
import './foundation.css';

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  error?: string;
  hint?: string;
  passwordToggle?: boolean;
  visibilityLabels?: { show: string; hide: string };
};

export const TextField = forwardRef<HTMLInputElement, Props>(function TextField(
  { label, error, hint, id, className = '', passwordToggle, visibilityLabels = { show: 'Hiện mật khẩu', hide: 'Ẩn mật khẩu' }, type = 'text', ...props }, ref,
) {
  const generatedId = useId();
  const fieldId = id || generatedId;
  const [visible, setVisible] = useState(false);
  const describedBy = [props['aria-describedby'], error ? `${fieldId}-error` : undefined, hint ? `${fieldId}-hint` : undefined].filter(Boolean).join(' ') || undefined;
  const input = <input {...props} id={fieldId} ref={ref} className={`hr-input ${className}`}
    type={passwordToggle ? visible ? 'text' : 'password' : type}
    aria-invalid={error ? true : props['aria-invalid']} aria-describedby={describedBy} />;
  return <div className="hr-field">
    <label className="hr-field__label" htmlFor={fieldId}>{label}</label>
    {passwordToggle ? <div className="hr-password">{input}<button type="button" className="hr-icon-button" disabled={props.disabled}
      aria-label={visible ? visibilityLabels.hide : visibilityLabels.show} aria-pressed={visible} aria-controls={fieldId} onClick={() => setVisible(value => !value)}>
      {visible ? <EyeSlash size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
    </button></div> : input}
    {hint && <p id={`${fieldId}-hint`} className="hr-field__hint">{hint}</p>}
    {error && <p id={`${fieldId}-error`} className="hr-field__error" role="alert">{error}</p>}
  </div>;
});
