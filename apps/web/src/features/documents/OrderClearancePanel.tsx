import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Input, Modal, Spin } from '../../components/ui';
import { isAxiosError } from 'axios';
import type { ClearanceKind } from '@my-project/shared';
import { api } from '../../lib/axios';
import { useFeedback } from '../../components/useFeedback';
import DocumentPreview from './DocumentPreview';
import './order-clearance.css';

type Item = { kind: ClearanceKind; label: string; hint: string; party: 'CUSTOMER' | 'COMPANY'; status: 'MISSING' | 'SUBMITTED' | 'VALID' | 'INVALID';
  invalidReason: string | null; attachmentId: string | null; fileName: string | null; versionNo: number };
type Mode = 'customer' | 'specialist' | 'view';

const STATUS: Record<Item['status'], string> = { MISSING: 'Chưa nộp', SUBMITTED: 'Chờ thẩm định', VALID: 'Hợp lệ', INVALID: 'Bị trả về' };
const UPLOADABLE = ['DRAFT', 'NEED_INFO', 'PENDING', 'APPROVED', 'PREPARING'];
const REVIEWABLE = ['APPROVED', 'PREPARING'];

/** F-13: giấy tờ thông quan nhóm A của đơn quốc tế. Đơn trong nước không hiện gì. */
export default function OrderClearancePanel({ orderId, status, mode, onChanged, onLoaded }: { orderId: string; status: string; mode: Mode; onChanged?: () => void; onLoaded?: (items: Item[]) => void }) {
  const { message } = useFeedback();
  const [items, setItems] = useState<Item[] | null>(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [review, setReview] = useState<{ item: Item; decision: 'VALID' | 'INVALID' }>(), [reason, setReason] = useState('');
  const [preview, setPreview] = useState<{ file: Blob; name: string } | null>(null);
  const report = (e: unknown) => void message.error(isAxiosError(e) ? String(e.response?.data?.message || 'Không thực hiện được thao tác.') : 'Không thực hiện được thao tác.');
  const load = useCallback(async () => {
    try { const r = await api.get<{ international: boolean; items: Item[] }>(`/clearance/orders/${orderId}`); const next = r.data.international ? r.data.items : []; setItems(next); onLoaded?.(next); setError(''); }
    catch { setError('Không tải được giấy tờ thông quan.'); } finally { setLoading(false); }
  }, [orderId, onLoaded]);
  useEffect(() => { void load(); }, [load]);
  if (items && !items.length) return null;

  async function upload(item: Item, file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024 || !/\.(pdf|jpe?g|png)$/i.test(file.name)) { void message.warning('Chọn file PDF, JPG hoặc PNG, tối đa 5 MB.'); return; }
    setBusy(true);
    try { const form = new FormData(); form.append('file', file); await api.post(`/clearance/orders/${orderId}/${item.kind}`, form); void message.success('Đã nộp ' + item.label + ', đang chờ thẩm định.'); await load(); onChanged?.(); }
    catch (e) { report(e); } finally { setBusy(false); }
  }
  async function uploadCompany(item: Item, file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024 || !/\.(pdf|jpe?g|png)$/i.test(file.name)) { void message.warning('Chọn file PDF, JPG hoặc PNG, tối đa 5 MB.'); return; }
    setBusy(true);
    try {
      const form = new FormData(); form.append('file', file);
      await api.post(`/clearance/orders/${orderId}/${item.kind}/company`, form);
      void message.success('Đã tải lên ' + item.label + '.'); await load(); onChanged?.();
    } catch (e) { report(e); } finally { setBusy(false); }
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
    setBusy(true);
    try {
      await api.post(`/clearance/orders/${orderId}/${item.kind}/review`, decision === 'VALID' ? { decision } : { decision, reason: reason.trim() });
      setReview(undefined); void message.success(decision === 'VALID' ? 'Đã duyệt hợp lệ.' : 'Đã trả về cho khách.'); await load(); onChanged?.();
    } catch (e) { report(e); } finally { setBusy(false); }
  }

  const customerItems = items?.filter(i => i.party !== 'COMPANY') ?? [], companyItems = items?.filter(i => i.party === 'COMPANY') ?? [];
  const done = customerItems.filter(i => i.status === 'VALID').length, companyDone = companyItems.filter(i => i.status === 'VALID').length;
  return <section className="ocl" aria-labelledby={`ocl-${orderId}`}>
    <h3 id={`ocl-${orderId}`}>Giấy tờ thông quan <span>{done}/{customerItems.length} hợp lệ</span></h3>
    {mode === 'view' && <p className="ocl-note">Chuyên viên kiểm dịch duyệt từng giấy. Chuyến chỉ được chuyển cho tài xế khi tất cả đã hợp lệ.</p>}
    {error && <Alert type="error" showIcon title={error} />}
    <Spin spinning={loading || busy}><ul className="ocl-list">{customerItems.map(item => {
      const inputId = `ocl-file-${orderId}-${item.kind}`;
      const canUpload = mode === 'customer' && UPLOADABLE.includes(status) && item.status !== 'VALID' && (item.status !== 'SUBMITTED' || status === 'NEED_INFO');
      const canReview = mode === 'specialist' && REVIEWABLE.includes(status) && item.status === 'SUBMITTED';
      return <li key={item.kind} className={'ocl-item is-' + item.status.toLowerCase()}>
        <div className="ocl-copy"><strong>{item.label}</strong><small>{item.hint}</small>
          {item.status === 'INVALID' && item.invalidReason && <Alert type="warning" showIcon title={'Lý do trả về: ' + item.invalidReason} />}</div>
        <span className={'ocl-status is-' + item.status.toLowerCase()}>{STATUS[item.status]}</span>
        <div className="ocl-actions">
          {item.attachmentId && <Button onClick={() => void view(item)} aria-label={'Xem ' + item.label}>Xem</Button>}
          {canUpload && <><input id={inputId} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e => { void upload(item, e.target.files?.[0]); e.target.value = ''; }} />
            <Button type="primary" onClick={() => document.getElementById(inputId)?.click()} aria-label={(item.status === 'MISSING' ? 'Nộp ' : item.status === 'SUBMITTED' ? 'Thay file ' : 'Nộp lại ') + item.label}>{item.status === 'MISSING' ? 'Nộp' : item.status === 'SUBMITTED' ? 'Thay file' : 'Nộp lại'}</Button></>}
          {canReview && <><Button type="primary" onClick={() => { setReview({ item, decision: 'VALID' }); }} aria-label={'Duyệt hợp lệ ' + item.label}>Hợp lệ</Button>
            <Button danger onClick={() => { setReview({ item, decision: 'INVALID' }); setReason(''); }} aria-label={'Trả về ' + item.label}>Trả về</Button></>}
        </div>
      </li>;
    })}</ul>
    {companyItems.length > 0 && <>
      <h3 className="ocl-company-title">Giấy công ty làm thủ tục <span>{companyDone}/{companyItems.length} đã có</span></h3>
      <p className="ocl-note">{mode === 'specialist' ? 'Tự tạo khi quản lý duyệt đơn. Bạn tải bản cơ quan cấp lên là có hiệu lực; tải lại để thay bản sai.' : 'Công ty làm sau khi đơn được duyệt. Chuyên viên kiểm dịch tải bản cơ quan cấp lên.'}</p>
      <ul className="ocl-list">{companyItems.map(item => {
        const inputId = `ocl-company-${orderId}-${item.kind}`, canUpload = mode === 'specialist' && REVIEWABLE.includes(status);
        return <li key={item.kind} className={'ocl-item is-' + (item.status === 'VALID' ? 'valid' : 'missing')}>
          <div className="ocl-copy"><strong>{item.label}</strong><small>{item.hint}</small></div>
          <span className={'ocl-status is-' + (item.status === 'VALID' ? 'valid' : 'missing')}>{item.status === 'VALID' ? 'Đã có' : 'Chưa có'}</span>
          <div className="ocl-actions">
            {item.attachmentId && <Button onClick={() => void view(item)} aria-label={'Xem ' + item.label}>Xem</Button>}
            {canUpload && <><input id={inputId} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e => { void uploadCompany(item, e.target.files?.[0]); e.target.value = ''; }} />
              <Button type={item.status === 'VALID' ? 'default' : 'primary'} onClick={() => document.getElementById(inputId)?.click()} aria-label={(item.status === 'VALID' ? 'Tải lại ' : 'Tải lên ') + item.label}>{item.status === 'VALID' ? 'Tải lại' : 'Tải lên'}</Button></>}
          </div>
        </li>;
      })}</ul></>}
    </Spin>
    <Modal title={review?.decision === 'VALID' ? 'Xác nhận giấy tờ hợp lệ' : 'Trả giấy tờ về cho khách'} open={!!review} confirmLoading={busy}
      okText={review?.decision === 'VALID' ? 'Duyệt hợp lệ' : 'Trả về'} okButtonProps={{ danger: review?.decision === 'INVALID' }} cancelText="Hủy"
      onCancel={() => { if (!busy) setReview(undefined); }} onOk={() => void submitReview()}>
      <p><strong>{review?.item.label}</strong></p>
      {review?.decision === 'VALID' && <p>Xác nhận bạn đã xem và giấy tờ này hợp lệ.</p>}
      {review?.decision === 'INVALID' && <label className="ocl-field">Lý do (bắt buộc, khách sẽ thấy)
        <Input.TextArea rows={3} maxLength={255} value={reason} onChange={e => setReason(e.target.value)} placeholder="Ví dụ: bản chụp bị mờ, không đọc được số giấy phép" /></label>}
    </Modal>
    {preview && <DocumentPreview file={preview.file} name={preview.name} onClose={() => setPreview(null)} />}
  </section>;
}
