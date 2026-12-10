import type { FormEvent } from 'react';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
/** Native validation stays next to the field, with the same Vietnamese wording in every form. */
export function localizeInvalid(event: FormEvent<HTMLFormElement>) {
  const field = event.target as Field;
  if (!('validity' in field)) return;
  const label = field.labels?.[0];
  const name = (label?.querySelector(':scope > span')?.textContent || label?.textContent)?.replace(/\s*\*\s*/g, ' ').trim() || 'trường này';
  field.setCustomValidity('');
  const validity = field.validity;
  const message = validity.valueMissing ? `Vui lòng nhập hoặc chọn ${name}.`
    : validity.typeMismatch ? `Vui lòng nhập ${name} đúng định dạng.`
      : validity.patternMismatch ? `Vui lòng kiểm tra định dạng ${name}.`
        : validity.rangeUnderflow ? `Giá trị tối thiểu là ${field.getAttribute('min')}.`
          : validity.rangeOverflow ? `Giá trị tối đa là ${field.getAttribute('max')}.`
            : validity.tooShort ? 'Nội dung chưa đủ độ dài yêu cầu.'
              : validity.stepMismatch || validity.badInput ? 'Vui lòng nhập giá trị hợp lệ.' : '';
  field.setCustomValidity(message);
  field.setAttribute('aria-invalid', 'true');
}

export function clearValidation(event: FormEvent<HTMLFormElement>) {
  const field = event.target as Field;
  if (typeof field.setCustomValidity !== 'function') return;
  field.setCustomValidity('');
  field.removeAttribute('aria-invalid');
}
