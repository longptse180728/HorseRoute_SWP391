import { useFeedback } from '../../components/useFeedback';
import { useState } from 'react';
import { Alert, Button, Input, Select } from '../../components/ui';
import { FileProtectIcon } from '../../components/ui/icons';
import { api } from '../../lib/axios';
import { errorMessage } from '../tracking/tracking.api';
import './order-customs.css';

/** Trạng thái đơn còn sửa được thông quan (khớp CUSTOMS_EDITABLE ở API). */
const EDITABLE = ['PENDING', 'APPROVED', 'PREPARING', 'READY', 'IN_TRANSIT'];
/** Cửa khẩu phía Việt Nam của các hành lang hệ thống tự lập lộ trình (apps/api/src/features/trips/border-gates.ts). */
const GATES: Record<string, string[]> = {
  CN: ['Hữu Nghị', 'Móng Cái', 'Lào Cai', 'Tà Lùng', 'Thanh Thủy'],
  KH: ['Mộc Bài', 'Xa Mát', 'Tịnh Biên', 'Vĩnh Xương', 'Lệ Thanh'],
};
const text = (value: unknown) => typeof value === 'string' ? value : '';
export const customsFrom = (booking: unknown) => {
  let data: Record<string, unknown> = {};
  try { data = (typeof booking === 'string' ? JSON.parse(booking) : booking ?? {}) as Record<string, unknown>; } catch { /* booking hỏng: coi như trống */ }
  return { customsCode: text(data.customsCode), border: text(data.border) };
};

/**
 * B13: thông quan của chuyến quốc tế. Chuyến trong nước không hiện.
 * Chuyên viên kiểm dịch lo giấy tờ nên nhập số tờ khai; điều phối viên chọn cửa khẩu; khách chỉ xem.
 * Giấy phép nhập khẩu nằm ở mục "Giấy tờ thông quan" (file đã duyệt), không lặp lại ở đây.
 */
export default function OrderCustomsCard({ order, role, onSaved, className }: {
  order: { id: string | number; status: string; origin_country?: string | null; destination_country?: string | null; booking_details?: unknown };
  role: 'customer' | 'specialist' | 'coordinator'; onSaved?: () => void; className?: string;
}) {
  const { message } = useFeedback();
  const saved = customsFrom(order.booking_details);
  const [editing, setEditing] = useState(false), [value, setValue] = useState(saved), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const origin = order.origin_country ?? '', destination = order.destination_country ?? '';
  if (!origin || !destination || origin === destination) return null;
  const gates = GATES[destination !== 'VN' ? destination : origin] ?? [];
  const open = EDITABLE.includes(order.status);
  const field = role === 'specialist' ? 'customsCode' : role === 'coordinator' ? 'border' : null;
  async function save() {
    if (!field) return;
    setBusy(true); setError('');
    try {
      await api.put(`/orders/${order.id}/customs`, { [field]: value[field].trim() });
      setEditing(false);
      void message.success(field === 'customsCode' ? 'Đã lưu số tờ khai hải quan.' : 'Đã lưu cửa khẩu dự kiến.');
      onSaved?.();
    } catch (failure) { setError(errorMessage(failure)); } finally { setBusy(false); }
  }
  const show = (label: string, current: string, missing: string) => <p><span>{label}: </span><strong>{current || missing}</strong></p>;
  const missingHint = role === 'specialist'
    ? 'Nhập số tờ khai sau khi công ty mở tờ khai hải quan cho lô ngựa (thường sau khi có giấy kiểm dịch xuất khẩu). Thiếu số này quản lý chưa chuyển chuyến cho tài xế.'
    : 'Chuyên viên kiểm dịch của công ty sẽ mở tờ khai hải quan và nhập số khi có. Bạn không cần làm gì thêm.';
  return (
    <section className={className ?? 'order-customs'} aria-label="Thông quan">
      <h3><FileProtectIcon /> Thông quan</h3>
      {!editing ? <>
        {show('Số tờ khai hải quan', saved.customsCode, 'Chưa có')}
        {show('Cửa khẩu dự kiến', saved.border, 'Điều phối viên sẽ chọn')}
        {!saved.customsCode && open && role !== 'coordinator' && <Alert type={role === 'specialist' ? 'warning' : 'info'} showIcon title="Chưa có số tờ khai hải quan" description={missingHint} />}
        {field && open && <Button onClick={() => { setValue(saved); setEditing(true); }}>
          {field === 'customsCode' ? (saved.customsCode ? 'Sửa số tờ khai' : 'Nhập số tờ khai') : (saved.border ? 'Đổi cửa khẩu' : 'Chọn cửa khẩu')}
        </Button>}
      </> : <div className="order-customs-form">
        {field === 'customsCode' && <label>Số tờ khai hải quan<Input aria-label="Số tờ khai hải quan" value={value.customsCode} maxLength={80} placeholder="Ví dụ: 305123456780" onChange={e => setValue({ ...value, customsCode: e.target.value })} /></label>}
        {field === 'border' && <label>Cửa khẩu dự kiến<Select aria-label="Cửa khẩu dự kiến" value={value.border} onChange={border => setValue({ ...value, border })}
          options={[{ value: '', label: 'Để hệ thống tự chọn theo lộ trình' }, ...[...new Set([...gates, ...(value.border ? [value.border] : [])])].map(g => ({ value: g, label: g }))]} /></label>}
        {error && <Alert type="error" showIcon title={error} />}
        <div className="order-customs-actions hr-action-group">
          <Button disabled={busy} onClick={() => { setEditing(false); setError(''); }}>Hủy</Button>
          <Button type="primary" loading={busy} onClick={() => void save()}>Lưu</Button>
        </div>
      </div>}
    </section>
  );
}
