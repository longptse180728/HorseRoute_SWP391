import { Children, cloneElement, forwardRef, isValidElement, useEffect, useId, useRef, useState, type CSSProperties, type InputHTMLAttributes, type ReactElement, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { CaretDown, Check, Eye, EyeSlash, MagnifyingGlass, X } from '@phosphor-icons/react';
import dayjs, { type Dayjs } from 'dayjs';
import { Button } from './Button';

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'> & {
  prefix?: ReactNode; suffix?: ReactNode; allowClear?: boolean; status?: string; size?: string;
  onPressEnter?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
};
const TextInput = forwardRef<HTMLInputElement, InputProps>(function TextInput({ prefix, suffix, allowClear, status, size, className = '', onPressEnter, onKeyDown, ...props }, ref) {
  const inner = useRef<HTMLInputElement | null>(null);
  const [filled, setFilled] = useState(Boolean(props.value ?? props.defaultValue));
  const input = <input {...props} ref={node => { inner.current = node; if (typeof ref === 'function') ref(node); else if (ref) ref.current = node; }}
    className={`hr-input ${!prefix && !suffix && !allowClear ? className : ''}`} aria-invalid={props['aria-invalid'] || status === 'error' || undefined}
    onChange={event => { setFilled(Boolean(event.target.value)); props.onChange?.(event); }}
    onKeyDown={event => { onKeyDown?.(event); if (event.key === 'Enter') onPressEnter?.(event); }} />;
  if (!prefix && !suffix && !allowClear) return input;
  return <span className={`hr-input-affix-wrapper ${className}`} style={props.style}>{prefix && <span className="hr-input-prefix" aria-hidden="true">{prefix}</span>}{input}
    {allowClear && (props.value !== undefined ? Boolean(props.value) : filled) && !props.disabled && <button type="button" className="hr-input-clear" aria-label="Xóa nội dung" onClick={() => {
      const node = inner.current; if (!node) return;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(node, ''); node.dispatchEvent(new Event('input', { bubbles: true })); setFilled(false); node.focus();
    }}><X size={14} /></button>}{suffix && <span className="hr-input-suffix">{suffix}</span>}</span>;
});
const Password = forwardRef<HTMLInputElement, InputProps>(function Password(props, ref) {
  const [visible, setVisible] = useState(false);
  return <TextInput {...props} ref={ref} type={visible ? 'text' : 'password'} suffix={<button type="button" className="hr-icon-button" disabled={props.disabled} aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} aria-pressed={visible} onClick={() => setVisible(v => !v)}>{visible ? <EyeSlash size={18} /> : <Eye size={18} />}</button>} />;
});
type SearchProps = InputProps & { onSearch?: (value: string) => void; enterButton?: ReactNode; loading?: boolean; extraAction?: ReactNode };
const Search = forwardRef<HTMLInputElement, SearchProps>(function Search({ onSearch, enterButton, loading, extraAction, ...props }, ref) {
  const node = useRef<HTMLInputElement | null>(null);
  return <span className={`hr-input-search${extraAction ? ' hr-input-search--with-extra' : ''} ${props.className || ''}`} style={props.style}>
    <TextInput {...props} className="" style={undefined} ref={element => { node.current = element; if (typeof ref === 'function') ref(element); else if (ref) ref.current = element; }}
      prefix={props.prefix || <MagnifyingGlass size={18} />} onPressEnter={event => { event.preventDefault(); props.onPressEnter?.(event); onSearch?.(event.currentTarget.value); }} />
    <Button className="hr-input-search-button" loading={loading} disabled={props.disabled} aria-label={typeof enterButton === 'string' ? enterButton : 'Tìm kiếm'} onClick={() => onSearch?.(node.current?.value || '')}>{enterButton && enterButton !== true ? enterButton : <MagnifyingGlass size={18} />}</Button>
    {extraAction}
  </span>;
});
const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { status?: string; autoSize?: boolean | { minRows?: number; maxRows?: number }; showCount?: boolean }>(function TextArea({ status, autoSize, showCount, className = '', ...props }, ref) {
  return <textarea {...props} ref={ref} rows={props.rows || (typeof autoSize === 'object' ? autoSize.minRows : 3)} className={`hr-input ${className}`} aria-invalid={props['aria-invalid'] || status === 'error' || undefined} />;
});
export const Input = Object.assign(TextInput, { Password, Search, TextArea });

type NumberProps = Omit<InputProps, 'value' | 'defaultValue' | 'onChange' | 'type'> & {
  value?: number | string | null; defaultValue?: number | null; onChange?: (value: number | null) => void;
  precision?: number; controls?: boolean; formatter?: (value: number | string | undefined) => string; parser?: (value: string | undefined) => number | string;
  addonAfter?: ReactNode;
};
export function InputNumber({ value, defaultValue, onChange, precision, controls, formatter, parser, addonAfter, ...props }: NumberProps) {
  return <span className="hr-input-number" style={props.style}><TextInput {...props} style={undefined} type="number" inputMode={precision === 0 ? 'numeric' : 'decimal'}
    step={props.step ?? (precision === 0 ? 1 : 'any')} value={value === null ? '' : value} defaultValue={defaultValue ?? undefined}
    onChange={event => { const text = event.target.value; const numeric = Number(parser ? parser(text) : text); onChange?.(text === '' || !Number.isFinite(numeric) ? null : numeric); }}
    onBlur={event => {
      const n = event.currentTarget.valueAsNumber;
      if (Number.isFinite(n)) { const next = Math.max(Number(props.min ?? -Infinity), Math.min(Number(props.max ?? Infinity), precision === undefined ? n : Number(n.toFixed(precision)))); if (next !== n) onChange?.(next); }
      props.onBlur?.(event);
    }} />{addonAfter && <span className="hr-input-number-addon">{addonAfter}</span>}</span>;
}

export type Option = { value?: any; label?: ReactNode; disabled?: boolean; title?: string; options?: Option[]; [key: string]: any };
type SelectProps<V = any> = Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange' | 'onSelect' | 'defaultValue'> & {
  value?: V | V[]; defaultValue?: V | V[]; onChange?: (value: V, option?: Option | Option[]) => void; onSelect?: (value: V, option: Option) => void;
  options?: Option[]; disabled?: boolean; loading?: boolean; allowClear?: boolean; showSearch?: boolean | object; onSearch?: (value: string) => void;
  placeholder?: ReactNode; status?: string; mode?: 'multiple' | 'tags'; filterOption?: boolean | ((value: string, option?: Option) => boolean);
  optionFilterProp?: string; notFoundContent?: ReactNode; popupMatchSelectWidth?: boolean | number; size?: string;
  maxTagCount?: number | 'responsive'; optionRender?: (option: Option) => ReactNode; labelRender?: (option: Option) => ReactNode;
};
const plainText = (node: ReactNode): string => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(plainText).join(' ') : isValidElement<{ children?: ReactNode }>(node) ? plainText(node.props.children) : '';
export function Select<V = any>(props: SelectProps<V>) {
  const { value, defaultValue, onChange, onSelect, options = [], disabled, loading, allowClear, showSearch, onSearch, placeholder = 'Chọn…', status, mode, filterOption = true, optionFilterProp, notFoundContent = 'Không có kết quả', popupMatchSelectWidth, size, maxTagCount, optionRender, labelRender, className = '', style, ...aria } = props;
  const [local, setLocal] = useState(defaultValue);
  const chosen = Object.prototype.hasOwnProperty.call(props, 'value') ? value : local;
  const multiple = mode === 'multiple' || mode === 'tags';
  const [open, setOpen] = useState(false), [search, setSearch] = useState(''), [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const flatOptions = options.flatMap(option => option.options ? option.options.map(child => ({ ...child, groupLabel: option.label })) : [option]);
  const visible = flatOptions.filter(option => filterOption === false || !search || (typeof filterOption === 'function' ? filterOption(search, option) : plainText(option[optionFilterProp || 'label'] ?? option.value).toLocaleLowerCase().includes(search.toLocaleLowerCase())));
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); setSearch(''); } };
    document.addEventListener('pointerdown', close); return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  useEffect(() => { setActive(0); }, [search]);
  function choose(option: Option) {
    if (disabled || option.disabled) return;
    const values = Array.isArray(chosen) ? chosen : [];
    const next = multiple ? values.includes(option.value) ? values.filter(v => v !== option.value) : [...values, option.value] : option.value;
    setLocal(next); onChange?.(next as V, multiple ? options.filter(o => (next as V[]).includes(o.value)) : option); onSelect?.(option.value, option);
    setSearch(''); if (!multiple) setOpen(false); input.current?.focus();
  }
  const selected = flatOptions.filter(o => multiple ? Array.isArray(chosen) && chosen.includes(o.value) : o.value === chosen);
  const label = selected.length ? selected.map(o => labelRender ? labelRender(o) : o.label ?? String(o.value)) : chosen != null && chosen !== '' ? [String(chosen)] : [];
  return <div ref={root} className={`hr-select${disabled ? ' hr-select-disabled' : ''}${status === 'error' ? ' hr-select-status-error' : ''}${open ? ' hr-select-open' : ''} ${className}`} style={style}>
    <div className="hr-select-selector" onClick={() => { if (!disabled) { setOpen(v => !v); input.current?.focus(); } }}>
      <div className="hr-select-selection-wrap">
        {!search && <span className={`hr-select-selection-item${label.length ? '' : ' hr-select-selection-placeholder'}`}>{label.length ? multiple ? label.map((item, i) => <span className="hr-select-chip" key={i}>{item}</span>) : label[0] : placeholder}</span>}
        <input ref={input} id={aria.id} role="combobox" aria-expanded={open} aria-controls={listId} aria-activedescendant={open && visible[active] ? `${listId}-${active}` : undefined}
          aria-label={aria['aria-label']} aria-labelledby={aria['aria-labelledby']} aria-describedby={aria['aria-describedby']} aria-invalid={aria['aria-invalid'] || status === 'error' || undefined}
          className="hr-select-search" disabled={disabled} readOnly={!showSearch} value={search} autoComplete="off"
          onChange={event => { setSearch(event.target.value); onSearch?.(event.target.value); setOpen(true); }}
          onKeyDown={event => {
            if (event.key === 'Escape') { if (open) { event.stopPropagation(); setOpen(false); setSearch(''); } }
            if (event.key === 'Tab') { setOpen(false); setSearch(''); }
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
              event.preventDefault(); setOpen(true);
              const enabled = visible.map((option, index) => option.disabled ? -1 : index).filter(index => index >= 0);
              if (!enabled.length) return;
              const index = enabled.indexOf(active);
              setActive(event.key === 'Home' || !open ? enabled[0] : event.key === 'End' ? enabled[enabled.length - 1] : enabled[Math.max(0, Math.min(enabled.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))]);
            }
            if (event.key === 'Enter') { event.preventDefault(); if (open && visible[active]) choose(visible[active]); else setOpen(true); }
            if (event.key === ' ' && !showSearch) { event.preventDefault(); setOpen(v => !v); }
          }} />
      </div>
      {allowClear && chosen != null && chosen !== '' && (!Array.isArray(chosen) || chosen.length > 0) && <button type="button" className="hr-input-clear" aria-label="Xóa lựa chọn" disabled={disabled} onClick={event => { event.stopPropagation(); setLocal(multiple ? [] : undefined); onChange?.((multiple ? [] : undefined) as V); setSearch(''); }}><X size={14} /></button>}
      {loading ? <span className="hr-spinner" /> : <CaretDown size={15} aria-hidden="true" />}
    </div>
    {open && <div className="hr-select-dropdown" id={listId} role="listbox" aria-multiselectable={multiple || undefined}>
      {visible.length ? visible.map((option, index) => <div key={String(option.value)} id={`${listId}-${index}`} role="option" aria-selected={multiple ? Array.isArray(chosen) && chosen.includes(option.value) : chosen === option.value} aria-disabled={option.disabled || undefined}
        className={`hr-select-item-option${index === active ? ' is-active' : ''}${option.disabled ? ' is-disabled' : ''}`} onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(option)}>
        <span>{option.groupLabel && <small className="hr-select-group-label">{option.groupLabel} · </small>}{optionRender ? optionRender(option) : option.label ?? String(option.value)}</span>{(multiple ? Array.isArray(chosen) && chosen.includes(option.value) : chosen === option.value) && <Check size={16} />}
      </div>) : <div className="hr-select-empty">{notFoundContent}</div>}
    </div>}
  </div>;
}

type AutoProps = Omit<SelectProps<string>, 'onChange'> & { onChange?: (value: string) => void; children?: ReactNode; maxLength?: number };
export function AutoComplete({ children, options = [], value, defaultValue, onChange, onSelect, filterOption = false, className = '', disabled, maxLength, ...props }: AutoProps) {
  const id = useId();
  const [local, setLocal] = useState(String(defaultValue || '')), [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const text = value === undefined ? local : String(value ?? '');
  const visible = options.filter(o => typeof filterOption !== 'function' || filterOption(text, o));
  const input = isValidElement<InputProps>(children) ? children : <Input placeholder={typeof props.placeholder === 'string' ? props.placeholder : undefined} aria-label={props['aria-label']} maxLength={maxLength} />;
  const update = (next: string) => { setLocal(next); onChange?.(next); };
  return <div className={`hr-select hr-autocomplete ${className}`} ref={root} style={props.style} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    {cloneElement(input as ReactElement<any>, { value: text, disabled, id: props.id || input.props.id, role: 'combobox', 'aria-expanded': open, 'aria-controls': id, 'aria-activedescendant': open && visible[active] ? `${id}-${active}` : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => { update(event.target.value); setOpen(true); setActive(0); input.props.onChange?.(event); },
      onFocus: () => setOpen(true), onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Escape') { if (open) event.stopPropagation(); setOpen(false); } if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setActive(i => Math.max(0, Math.min(visible.length - 1, i + (event.key === 'ArrowDown' ? 1 : -1)))); } if (event.key === 'Enter' && open && visible[active]) { event.preventDefault(); update(String(visible[active].value)); onSelect?.(visible[active].value, visible[active]); setOpen(false); } },
    })}
    {open && (visible.length > 0 || props.notFoundContent) && <div className="hr-select-dropdown" id={id} role="listbox">{visible.length ? visible.map((option, index) => <div role="option" aria-selected={text === option.value} id={`${id}-${index}`} key={String(option.value)} className={`hr-select-item-option${active === index ? ' is-active' : ''}`} onMouseDown={e => e.preventDefault()} onClick={() => { update(String(option.value)); onSelect?.(option.value, option); setOpen(false); }}>{option.label || option.value}</div>) : props.notFoundContent}</div>}
  </div>;
}

function CheckboxControl({ children, className = '', onChange, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <label className={`hr-checkbox-wrapper ${className}`}><span className={`hr-checkbox${props.checked ? ' hr-checkbox-checked' : ''}`}><input {...props} className="hr-checkbox-input" type="checkbox" onChange={onChange} /><span className="hr-checkbox-inner" /></span>{children && <span>{children}</span>}</label>;
}
function CheckboxGroup({ children, value = [], onChange, options, disabled }: { children?: ReactNode; value?: (string | number)[]; onChange?: (value: (string | number)[]) => void; options?: (string | { value: string; label: ReactNode })[]; disabled?: boolean }) {
  const toggle = (key: string | number, checked: boolean) => onChange?.(checked ? [...value, key] : value.filter(v => v !== key));
  return <div className="hr-checkbox-group">{options ? options.map(option => { const item = typeof option === 'string' ? { value: option, label: option } : option; return <CheckboxControl key={item.value} value={item.value} checked={value.includes(item.value)} disabled={disabled} onChange={e => toggle(item.value, e.target.checked)}>{item.label}</CheckboxControl>; }) : Children.map(children, child => isValidElement(child) ? cloneElement(child as ReactElement<any>, { checked: value.includes((child.props as any).value), disabled: disabled || (child.props as any).disabled, onChange: (e: React.ChangeEvent<HTMLInputElement>) => toggle((child.props as any).value, e.target.checked) }) : child)}</div>;
}
export const Checkbox = Object.assign(CheckboxControl, { Group: CheckboxGroup });
export function Switch({ checked, onChange, disabled, checkedChildren, unCheckedChildren, ...props }: { checked?: boolean; onChange?: (value: boolean) => void; disabled?: boolean; checkedChildren?: ReactNode; unCheckedChildren?: ReactNode; className?: string; size?: string; 'aria-label'?: string }) {
  return <button type="button" role="switch" aria-checked={!!checked} aria-label={props['aria-label']} disabled={disabled} className={`hr-switch ${props.className || ''}`} onClick={() => onChange?.(!checked)}><span />{checked ? checkedChildren : unCheckedChildren}</button>;
}
export function Slider({ value, min = 0, max = 100, step = 1, onChange, ...props }: { value?: number; min?: number; max?: number; step?: number; onChange?: (value: number) => void; disabled?: boolean; tooltip?: object; style?: CSSProperties; 'aria-label'?: string }) {
  const { tooltip, ...rest } = props;
  return <input {...rest} className="hr-slider" type="range" aria-label={props['aria-label'] || 'Điều chỉnh'} min={min} max={max} step={step} value={value} onChange={e => onChange?.(Number(e.target.value))} />;
}

type DateProps = {
  value?: Dayjs | null; defaultValue?: Dayjs; onChange?: (value: Dayjs | null, formatted: string | string[]) => void;
  disabled?: boolean; disabledDate?: (date: Dayjs) => boolean; disabledTime?: (date?: Dayjs | null) => { disabledHours?: () => number[]; disabledMinutes?: (hour: number) => number[]; disabledSeconds?: (hour: number, minute: number) => number[] };
  minDate?: Dayjs; maxDate?: Dayjs; showTime?: boolean | object; format?: string; status?: string; placeholder?: string; className?: string; style?: CSSProperties;
  id?: string; name?: string; required?: boolean; allowClear?: boolean; autoFocus?: boolean; locale?: unknown; showNow?: boolean; needConfirm?: boolean;
  minuteStep?: number; showSecond?: boolean; 'aria-label'?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean;
  inputReadOnly?: boolean; popupClassName?: string;
};
function DateControl({ timeOnly = false, ...props }: DateProps & { timeOnly?: boolean }) {
  const [local, setLocal] = useState<Dayjs | null>(props.defaultValue || null), [error, setError] = useState('');
  const value = props.value === undefined ? local : props.value;
  const format = timeOnly ? 'HH:mm' : props.showTime ? 'YYYY-MM-DDTHH:mm' : 'YYYY-MM-DD';
  const min = props.minDate?.format(format), max = props.maxDate?.format(format);
  return <span className={`hr-picker${props.status === 'error' || error ? ' hr-picker-status-error' : ''} ${props.className || ''}`} style={props.style}>
    <input className="hr-input" id={props.id} name={props.name} type={timeOnly ? 'time' : props.showTime ? 'datetime-local' : 'date'}
      value={value?.isValid() ? value.format(format) : ''} min={min} max={max} step={timeOnly ? (props.minuteStep || 1) * 60 : undefined}
      disabled={props.disabled} required={props.required} autoFocus={props.autoFocus} aria-label={props['aria-label']} aria-describedby={props['aria-describedby']} aria-invalid={!!error || props['aria-invalid'] || props.status === 'error' || undefined}
      onChange={event => {
        const text = event.target.value;
        if (!text) { setError(''); setLocal(null); props.onChange?.(null, ''); return; }
        let next = timeOnly ? (value || dayjs()).hour(Number(text.slice(0, 2))).minute(Number(text.slice(3, 5))).second(0) : dayjs(text);
        if (!timeOnly && !props.showTime && value) next = next.hour(value.hour()).minute(value.minute()).second(value.second());
        const disabled = props.disabledTime?.(next);
        if (!next.isValid() || (min && next.isBefore(props.minDate!, props.showTime ? 'minute' : 'day')) || (max && next.isAfter(props.maxDate!, props.showTime ? 'minute' : 'day')) || props.disabledDate?.(next) || disabled?.disabledHours?.().includes(next.hour()) || disabled?.disabledMinutes?.(next.hour()).includes(next.minute())) {
          setError('Thời điểm này không được phép chọn.'); return;
        }
        setError(''); setLocal(next); props.onChange?.(next, next.format(props.format || format));
      }} />{error && <small className="hr-field__error" role="alert">{error}</small>}
  </span>;
}
export function DatePicker(props: DateProps) { return <DateControl {...props} />; }
export function TimePicker(props: DateProps) { return <DateControl {...props} timeOnly />; }
