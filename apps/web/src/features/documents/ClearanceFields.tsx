import { DatePicker, Input } from 'antd';
import dayjs from 'dayjs';
import type { ClearanceDeclaration } from '@my-project/shared';

/** F-15: 3 ô số liệu trên giấy thông quan. Khách khai khi nộp; chuyên viên đối chiếu file gốc và sửa nếu sai. */
export default function ClearanceFields({ id, numberLabel, hasExpiry, value, onChange, minExpiry, declared }: {
  id: string; numberLabel: string; hasExpiry: boolean; value: Partial<ClearanceDeclaration>;
  onChange: (value: Partial<ClearanceDeclaration>) => void; minExpiry?: string; declared?: ClearanceDeclaration | null;
}) {
  const set = (patch: Partial<ClearanceDeclaration>) => onChange({ ...value, ...patch });
  const changed = (field: keyof ClearanceDeclaration) => !!declared && (declared[field] || '') !== (value[field] || '');
  const hint = (field: keyof ClearanceDeclaration, show: (v: string) => string) =>
    changed(field) ? <small className="clf-changed">Khách khai: {declared![field] ? show(declared![field]!) : 'trống'}. Sửa sẽ được ghi vào nhật ký.</small> : null;
  const vn = (v: string) => dayjs(v).format('DD/MM/YYYY');
  return <div className="clf">
    <label htmlFor={id + '-no'}><span className="clf-label">{numberLabel} <b aria-hidden="true">*</b></span>
      <Input id={id + '-no'} maxLength={50} value={value.docNumber ?? ''} onChange={e => set({ docNumber: e.target.value })} placeholder="Ghi đúng như trên giấy" />{hint('docNumber', v => v)}</label>
    <label htmlFor={id + '-issued'}><span className="clf-label">Ngày cấp <b aria-hidden="true">*</b></span>
      <DatePicker id={id + '-issued'} format="DD/MM/YYYY" value={value.issuedDate ? dayjs(value.issuedDate) : null} disabledDate={d => d.isAfter(dayjs(), 'day')}
        onChange={d => set({ issuedDate: d ? d.format('YYYY-MM-DD') : '' })} style={{ width: '100%' }} />{hint('issuedDate', vn)}</label>
    {hasExpiry && <label htmlFor={id + '-expiry'}><span className="clf-label">Ngày hết hạn <b aria-hidden="true">*</b></span>
      <DatePicker id={id + '-expiry'} format="DD/MM/YYYY" value={value.expiryDate ? dayjs(value.expiryDate) : null}
        disabledDate={d => !!minExpiry && d.isBefore(dayjs(minExpiry), 'day')} onChange={d => set({ expiryDate: d ? d.format('YYYY-MM-DD') : null })} style={{ width: '100%' }} />{hint('expiryDate', vn)}</label>}
  </div>;
}
