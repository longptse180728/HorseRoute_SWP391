import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, DatePicker, Input, Modal, Spin } from 'antd';
import { isAxiosError } from 'axios';
import dayjs from 'dayjs';
import { CLEARANCE_EXPIRY_BUFFER_DAYS, type ArrivalEstimate, type ClearanceKind } from '@my-project/shared';
import { api } from '../../lib/axios';
import { useFeedback } from '../../components/useFeedback';
import DocumentPreview from './DocumentPreview';
import './order-clearance.css';

type Item = { kind: ClearanceKind; label: string; hint: string; hasExpiry: boolean; status: 'MISSING' | 'SUBMITTED' | 'VALID' | 'INVALID';
  expiryDate: string | null; invalidReason: string | null; attachmentId: string | null; fileName: string | null; versionNo: number };
type Mode = 'customer' | 'specialist' | 'view';
const vn = (isoDay: string) => isoDay.split('-').reverse().join('/');

const STATUS: Record<Item['status'], string> = { MISSING: 'Chưa nộp', SUBMITTED: 'Chờ thẩm định', VALID: 'Hợp lệ', INVALID: 'Bị trả về' };
const UPLOADABLE = ['DRAFT', 'NEED_INFO', 'PENDING', 'APPROVED', 'PREPARING'];
const REVIEWABLE = ['APPROVED', 'PREPARING'];

/** F-13: giấy tờ thông quan nhóm A của đơn quốc tế. Đơn trong nước không hiện gì. */
export default function OrderClearancePanel({ orderId, status, mode, onChanged }: { orderId: string; status: string; mode: Mode; onChanged?: () => void }) {
  const { message } = useFeedback();
  const [arrival, setArrival] = useState<ArrivalEstimate | null>(null);
  const [items, setItems] = useState<Item[] | null>(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [review, setReview] = useState<{ item: Item; decision: 'VALID' | 'INVALID' }>(), [reason, setReason] = useState(''), [expiry, setExpiry] = useState('');
  const [preview, setPreview] = useState<{ file: Blob; name: string } | null>(null);
  const report = (e: unknown) => void message.error(isAxiosError(e) ? String(e.response?.data?.message || 'Không thực hiện được thao tác.') : 'Không thực hiện được thao tác.');
  const load = useCallback(async () => {
    try { const r = await api.get<{ international: boolean; arrival: ArrivalEstimate | null; items: Item[] }>(`/clearance/orders/${orderId}`); setItems(r.data.international ? r.data.items : []); setArrival(r.data.arrival); setError(''); }
    catch { setError('Không tải được giấy tờ thông quan.'); } finally { setLoading(false); }
  }, [orderId]);
  useEffect(() => { void load(); }, [load]);
  if (items && !items.length) return null;

  async function upload(item: Item, file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024 || !/\.(pdf|jpe?g|png)$/i.test(file.name)) { void message.warning('Chọn file PDF, JPG hoặc PNG, tối đa 5 MB.'); return; }
    setBusy(true);
    try { const form = new FormData(); form.append('file', file); await api.post(`/clearance/orders/${orderId}/${item.kind}`, form); void message.success('Đã nộp ' + item.label + ', đang chờ thẩm định.'); await load(); onChanged?.(); }
    catch (e) { report(e); } finally { setBusy(false); }
  }
  async function view(item: Item) {
    if (!item.attachmentId) return;
    setBusy(true);
    try { const r = await api.get(`/documents/orders/${orderId}/files/${item.attachmentId}`, { responseType: 'blob' }); setPreview({ file: r.data, name: item.fileName || item.label }); }
    catch (e) { report(e); } finally { setBusy(false); }
  }
  async function submitReview() {
    if (!review) return;
    const { item, decision } = review;
    if (decision === 'INVALID' && reason.trim().length < 5) { void message.warning('Nêu lý do trả về ít nhất 5 ký tự.'); return; }
    if (decision === 'VALID' && item.hasExpiry && !expiry) { void message.warning('Chọn ngày hết hạn của giấy tờ.'); return; }
    if (decision === 'VALID' && item.hasExpiry && arrival && expiry < arrival.minExpiryDate) { void message.warning(`Giấy phải còn hạn tới ít nhất ${vn(arrival.minExpiryDate)}. Hãy trả về để khách cung cấp giấy mới.`); return; }
    setBusy(true);
    try {
      await api.post(`/clearance/orders/${orderId}/${item.kind}/review`, decision === 'VALID' ? (item.hasExpiry ? { decision, expiryDate: expiry } : { decision }) : { decision, reason: reason.trim() });
      setReview(undefined); void message.success(decision === 'VALID' ? 'Đã duyệt hợp lệ.' : 'Đã trả về cho khách.'); await load(); onChanged?.();
    } catch (e) { report(e); } finally { setBusy(false); }
  }

  const done = items?.filter(i => i.status === 'VALID').length ?? 0;
  return <section className="ocl" aria-labelledby={`ocl-${orderId}`}>
    <h3 id={`ocl-${orderId}`}>Giấy tờ thông quan <span>{done}/{items?.length ?? 0} hợp lệ</span></h3>
    {mode === 'view' && <p className="ocl-note">Chuyên viên kiểm dịch duyệt từng giấy. Chuyến chỉ được chuyển cho tài xế khi tất cả đã hợp lệ và còn hạn.</p>}
    {arrival && mode !== 'view' && <div className="ocl-arrival" role="note">
      <div><small>Ngày người nhận nhận ngựa (dự kiến)</small><strong>{vn(arrival.arrivalDate)}</strong>
        <span>{arrival.source === 'PLAN' ? 'Theo kế hoạch chuyến của điều phối' : `Đi ${vn(arrival.departureDate)} + ${arrival.travelDays} ngày đường${arrival.distanceKm ? ` (${arrival.distanceKm.toLocaleString('vi-VN')} km)` : ' (theo quãng đường xa nhất)'}`}</span></div>
      <div><small>Giấy có thời hạn phải còn hạn tới</small><strong>{vn(arrival.minExpiryDate)}</strong><span>{CLEARANCE_EXPIRY_BUFFER_DAYS} ngày sau ngày nhận ngựa</span></div>
    </div>}
    {error && <Alert type="error" showIcon title={error} />}
    <Spin spinning={loading || busy}><ul className="ocl-list">{items?.map(item => {
      const inputId = `ocl-file-${orderId}-${item.kind}`;
      const canUpload = mode === 'customer' && UPLOADABLE.includes(status) && item.status !== 'VALID' && item.status !== 'SUBMITTED';
      const canReview = mode === 'specialist' && REVIEWABLE.includes(status) && item.status === 'SUBMITTED';
      const canRenew = mode === 'specialist' && REVIEWABLE.includes(status) && item.status === 'VALID';
      const tooShort = item.status === 'VALID' && item.hasExpiry && !!arrival && !!item.expiryDate && item.expiryDate < arrival.minExpiryDate;
      return <li key={item.kind} className={'ocl-item is-' + item.status.toLowerCase()}>
        <div className="ocl-copy"><strong>{item.label}</strong><small>{item.hint}</small>
          {item.expiryDate && <small>Hết hạn: {dayjs(item.expiryDate).format('DD/MM/YYYY')}</small>}
          {tooShort && <Alert type="warning" showIcon title={`Hết hạn trước ${vn(arrival!.minExpiryDate)}: cần giấy mới.`} />}
          {item.status === 'INVALID' && item.invalidReason && <Alert type="warning" showIcon title={'Lý do trả về: ' + item.invalidReason} />}</div>
        <span className={'ocl-status is-' + item.status.toLowerCase()}>{STATUS[item.status]}</span>
        <div className="ocl-actions">
          {item.attachmentId && <Button onClick={() => void view(item)} aria-label={'Xem ' + item.label}>Xem</Button>}
          {canUpload && <><input id={inputId} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e => { void upload(item, e.target.files?.[0]); e.target.value = ''; }} />
            <Button type="primary" onClick={() => document.getElementById(inputId)?.click()} aria-label={(item.status === 'MISSING' ? 'Nộp ' : 'Nộp lại ') + item.label}>{item.status === 'MISSING' ? 'Nộp' : 'Nộp lại'}</Button></>}
          {canReview && <><Button type="primary" onClick={() => { setReview({ item, decision: 'VALID' }); setExpiry(''); }} aria-label={'Duyệt hợp lệ ' + item.label}>Hợp lệ</Button>
            <Button danger onClick={() => { setReview({ item, decision: 'INVALID' }); setReason(''); }} aria-label={'Trả về ' + item.label}>Trả về</Button></>}
          {canRenew && <Button danger onClick={() => { setReview({ item, decision: 'INVALID' }); setReason(tooShort ? `Giấy hết hạn trước ${vn(arrival!.minExpiryDate)}, cần giấy còn hạn ít nhất ${CLEARANCE_EXPIRY_BUFFER_DAYS} ngày sau ngày nhận ngựa.` : ''); }} aria-label={'Yêu cầu giấy mới ' + item.label}>Yêu cầu giấy mới</Button>}
        </div>
      </li>;
    })}</ul></Spin>
    <Modal title={review?.decision === 'VALID' ? 'Xác nhận giấy tờ hợp lệ' : review?.item.status === 'VALID' ? 'Yêu cầu khách cung cấp giấy mới' : 'Trả giấy tờ về cho khách'} open={!!review} confirmLoading={busy}
      okText={review?.decision === 'VALID' ? 'Duyệt hợp lệ' : review?.item.status === 'VALID' ? 'Yêu cầu giấy mới' : 'Trả về'} okButtonProps={{ danger: review?.decision === 'INVALID' }} cancelText="Hủy"
      onCancel={() => { if (!busy) setReview(undefined); }} onOk={() => void submitReview()}>
      <p><strong>{review?.item.label}</strong></p>
      {review?.decision === 'VALID' && review.item.hasExpiry && <label className="ocl-field">Ngày hết hạn ghi trên giấy
        <DatePicker format="DD/MM/YYYY" value={expiry ? dayjs(expiry) : null} disabledDate={d => d.isBefore(dayjs(arrival?.minExpiryDate ?? undefined), 'day')} onChange={d => setExpiry(d ? d.format('YYYY-MM-DD') : '')} style={{ width: '100%' }} /></label>}
      {review?.decision === 'VALID' && review.item.hasExpiry && arrival && <p className="ocl-hint">Chỉ chọn được từ {vn(arrival.minExpiryDate)}. Giấy hết hạn sớm hơn thì bấm Hủy rồi Trả về để khách cung cấp giấy mới.</p>}
      {review?.decision === 'VALID' && !review.item.hasExpiry && <p>Giấy tờ này không có thời hạn.</p>}
      {review?.decision === 'INVALID' && <label className="ocl-field">Lý do (bắt buộc, khách sẽ thấy)
        <Input.TextArea rows={3} maxLength={255} value={reason} onChange={e => setReason(e.target.value)} placeholder="Ví dụ: bản chụp bị mờ, không đọc được số giấy phép" /></label>}
    </Modal>
    {preview && <DocumentPreview file={preview.file} name={preview.name} onClose={() => setPreview(null)} />}
  </section>;
}
