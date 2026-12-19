import { useId, useState, type ReactNode } from 'react';

/** Keep native validation and an inline explanation tied to the invalid input. */
export default function ValidatedField({label,className,children}:{label:string;className:string;children:ReactNode}) {
  const errorId=useId();
  const [error,setError]=useState('');
  const required=label.endsWith(' *');
  const visibleLabel=required?label.slice(0,-2):label;
  return <label className={className}
    onInvalid={event=>{
      const field=event.target as HTMLInputElement;
      setError(field.validationMessage);
      const ids=(field.getAttribute('aria-describedby')||'').split(' ').filter(Boolean);
      field.setAttribute('aria-describedby',[...new Set([...ids,errorId])].join(' '));
    }}
    onInput={event=>{
      setError('');
      const field=event.target as HTMLInputElement;
      const ids=(field.getAttribute('aria-describedby')||'').split(' ').filter(id=>id&&id!==errorId);
      if(ids.length)field.setAttribute('aria-describedby',ids.join(' '));else field.removeAttribute('aria-describedby');
    }}>
    <span>{visibleLabel}{required&&<> <span className="hr-required-mark" aria-hidden="true">*</span></>}</span>{children}{error&&<small id={errorId} className="error" role="alert">{error}</small>}
  </label>;
}
