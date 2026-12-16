import { cloneElement, createContext, isValidElement, useContext, useEffect, useId, useMemo, useRef, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';

type Values = Record<string, any>;
type Rule = { required?: boolean; whitespace?: boolean; message?: string; min?: number; max?: number; pattern?: RegExp; type?: string; validator?: (rule: Rule, value: any) => Promise<unknown> | unknown };
type RuleFactory = Rule | ((form: FormInstance<any>) => Rule);
export type FormInstance<T extends Values = Values> = {
  getFieldValue: (name: string) => any; getFieldsValue: () => T; setFieldsValue: (values: Partial<T>) => void; setFieldValue: (name: string, value: any) => void;
  resetFields: () => void; setFields: (fields: { name: string; errors?: string[] }[]) => void;
  validateFields: (names?: string[]) => Promise<T>; submit: () => void;
  _subscribe: (listener: () => void) => () => void; _version: () => number;
  _rules: Map<string, RuleFactory[]>; _errors: Record<string, string[]>; _initial: Values; _finish?: (values: T) => unknown; _focus?: (name: string) => void;
};
function createForm<T extends Values>(): FormInstance<T> {
  let values: Values = {}, version = 0;
  const listeners = new Set<() => void>();
  const publish = () => { version++; listeners.forEach(fn => fn()); };
  const form: FormInstance<T> = {
    getFieldValue: name => values[name], getFieldsValue: () => ({ ...values }) as T,
    setFieldsValue: next => { values = { ...values, ...next }; publish(); },
    setFieldValue: (name, value) => { values = { ...values, [name]: value }; delete form._errors[name]; publish(); },
    resetFields: () => { values = { ...form._initial }; form._errors = {}; publish(); },
    setFields: fields => { for (const field of fields) form._errors[field.name] = field.errors || []; publish(); },
    async validateFields(names) {
      const fields = names || [...form._rules.keys()];
      const snapshot = { ...values };
      for (const name of fields) {
        const value = snapshot[name]; form._errors[name] = [];
        for (const entry of form._rules.get(name) || []) {
          const rule = typeof entry === 'function' ? entry(form) : entry;
          const empty = value === undefined || value === null || value === '' || (rule.whitespace && typeof value === 'string' && !value.trim());
          let invalid = rule.required && empty;
          if (!empty) {
            const length = rule.type === 'number' ? Number(value) : String(value).length;
            invalid ||= rule.min !== undefined && length < rule.min || rule.max !== undefined && length > rule.max || !!rule.pattern && !rule.pattern.test(String(value)) || rule.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value)) || rule.type === 'number' && typeof value !== 'number';
          }
          if (invalid) { form._errors[name].push(rule.message || 'Vui lòng kiểm tra thông tin này.'); break; }
          if (rule.validator) { try { await rule.validator(rule, value); } catch (error) { form._errors[name].push(error instanceof Error ? error.message : rule.message || 'Giá trị chưa hợp lệ.'); break; } }
        }
      }
      publish();
      const invalidName = fields.find(name => form._errors[name]?.length);
      if (invalidName) { form._focus?.(invalidName); throw new Error('Thông tin chưa hợp lệ.'); }
      return snapshot as T;
    },
    submit: () => { void form.validateFields().then(values => form._finish?.(values)).catch(() => undefined); },
    _subscribe: fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, _version: () => version,
    _rules: new Map(), _errors: {}, _initial: {},
  };
  return form;
}
function useForm<T extends Values = Values>() { const ref = useRef<FormInstance<T>>(); if (!ref.current) ref.current = createForm<T>(); return [ref.current] as const; }
const FormContext = createContext<{ form: FormInstance<any>; disabled?: boolean } | null>(null);
function FormRoot<T extends Values>({ form, children, onFinish, initialValues, disabled, name, className = '' }: { form: FormInstance<T>; children: ReactNode; onFinish?: (values: T) => unknown; initialValues?: Partial<T>; disabled?: boolean; name?: string; layout?: string; requiredMark?: boolean | string; className?: string }) {
  const root = useRef<HTMLFormElement>(null);
  const initialized = useRef(false);
  if (!initialized.current) { initialized.current = true; form._initial = initialValues || {}; if (initialValues) form.setFieldsValue({ ...initialValues, ...form.getFieldsValue() }); }
  form._finish = onFinish;
  form._focus = name => { const node = root.current?.querySelector<HTMLElement>(`[data-field="${name}"] input, [data-field="${name}"] textarea, [data-field="${name}"] select`); node?.focus(); };
  return <FormContext.Provider value={{ form, disabled }}><form ref={root} name={name} className={`hr-form ${className}`} noValidate onSubmit={event => { event.preventDefault(); if (!disabled) form.submit(); }}><fieldset disabled={disabled}>{children}</fieldset></form></FormContext.Provider>;
}
function FormItem({ name, label, children, rules = [], extra, dependencies, valuePropName = 'value', help, validateStatus }: { name?: string; label?: ReactNode; children?: ReactNode; rules?: RuleFactory[]; extra?: ReactNode; dependencies?: string[]; valuePropName?: string; help?: ReactNode; validateStatus?: string }) {
  const context = useContext(FormContext);
  const generated = useId();
  if (!context) throw new Error('Form.Item requires a Form.');
  const { form, disabled } = context;
  useSyncExternalStore(form._subscribe, form._version, form._version);
  const id = `field-${generated}`;
  const rulesRef = useRef(rules); rulesRef.current = rules;
  useEffect(() => { if (!name) return; form._rules.set(name, rulesRef.current); return () => { form._rules.delete(name); delete form._errors[name]; }; }, [form, name]);
  if (name) form._rules.set(name, rules);
  const error = name ? form._errors[name]?.[0] : undefined;
  const child = isValidElement(children) ? children as ReactElement<any> : null;
  return <div className={`hr-form-item${error ? ' hr-form-item-has-error' : ''}`} data-field={name}>
    {label && <div className="hr-form-item-label"><label htmlFor={child?.props.id || id}>{label}{rules.some(r => typeof r !== 'function' && r.required) && <span className="hr-required-mark" aria-hidden="true"> *</span>}</label></div>}
    <div className="hr-form-item-control">{name && child ? cloneElement(child, {
      id: child.props.id || id, disabled: child.props.disabled || disabled, [valuePropName]: form.getFieldValue(name) ?? (valuePropName === 'checked' ? false : ''),
      'aria-invalid': !!error, 'aria-describedby': error || help || extra ? `${id}-help` : undefined,
      onChange: (...args: any[]) => { const first = args[0]; form.setFieldValue(name, first && typeof first === 'object' && 'target' in first ? valuePropName === 'checked' ? first.target.checked : first.target.value : first); child.props.onChange?.(...args); },
    }) : children}
      {(error || help || extra) && <div id={`${id}-help`} className={error ? 'hr-form-item-explain-error' : 'hr-form-item-extra'} role={error ? 'alert' : undefined}>{error || help || extra}</div>}
    </div>
  </div>;
}
function useWatch<T extends Values>(name: string, form: FormInstance<T>) { useSyncExternalStore(form._subscribe, form._version, form._version); return form.getFieldValue(name); }
export const Form = Object.assign(FormRoot, { useForm, useWatch, Item: FormItem });
