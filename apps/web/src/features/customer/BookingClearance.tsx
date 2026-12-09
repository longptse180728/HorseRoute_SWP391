import { Alert, Button } from 'antd';
import { FileDoneOutlined, UploadOutlined } from '@ant-design/icons';
import { declarationProblem, requiredClearance, type ClearanceDeclaration, type ClearanceKind } from '@my-project/shared';
import ClearanceFields from '../documents/ClearanceFields';
import '../documents/order-clearance.css';
import './booking-clearance.css';

/** F-15: mỗi giấy gồm file và số liệu khách khai (số giấy, ngày cấp, ngày hết hạn). */
export type ClearanceEntry = Partial<ClearanceDeclaration> & { file?: File };
export type ClearanceFiles = Partial<Record<ClearanceKind, ClearanceEntry>>;
const today = () => new Date().toLocaleDateString('sv-SE');
const MAX = 5 * 1024 * 1024;

/** F-13: khách chọn file giấy tờ thông quan nhóm A. File được tải lên ngay sau khi lưu đơn, trước khi gửi duyệt. */
export function missingClearance(origin: string, destination: string, files: ClearanceFiles) {
  return requiredClearance(origin, destination).filter(item => !files[item.kind]?.file || !!declarationProblem(files[item.kind]!, item, today()));
}

/** Form gửi kèm file khi nộp giấy thông quan. */
export function clearanceForm(entry: ClearanceEntry) {
  const form = new FormData();
  form.append('file', entry.file!);
  form.append('docNumber', (entry.docNumber ?? '').trim());
  form.append('issuedDate', entry.issuedDate ?? '');
  if (entry.expiryDate) form.append('expiryDate', entry.expiryDate);
  return form;
}

export default function BookingClearance({ origin, destination, files, onChange, onReject }: {
  origin: string; destination: string; files: ClearanceFiles;
  onChange: (files: ClearanceFiles) => void; onReject: (message: string) => void;
}) {
  const items = requiredClearance(origin, destination);
  const pick = (kind: ClearanceKind, file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX || !/\.(pdf|jpe?g|png)$/i.test(file.name)) { onReject('Chọn file PDF, JPG hoặc PNG, tối đa 5 MB.'); return; }
    onChange({ ...files, [kind]: { ...files[kind], file } });
  };
  return <div className="bcl">
    <h3>Giấy tờ thông quan</h3>
    <p className="bcl-lead">Chuyến quốc tế cần đủ các giấy dưới đây thì mới được gửi đơn. Nhập số giấy và ngày đúng như ghi trên giấy. Chuyên viên kiểm dịch sẽ đối chiếu với file; giấy chưa đạt sẽ được trả về để bạn nộp lại.</p>
    <ol className="bcl-list">{items.map(item => {
      const entry = files[item.kind] ?? {}, file = entry.file, id = 'clearance-' + item.kind;
      const ready = !!file && !declarationProblem(entry, item, today());
      return <li key={item.kind} className={ready ? 'is-ready' : ''}>
        <div className="bcl-copy"><strong>{item.label} <span aria-hidden="true">*</span></strong><small>{item.hint}</small>
          {file && <span className="bcl-file"><FileDoneOutlined /> {file.name}</span>}
          <ClearanceFields id={id} numberLabel={item.numberLabel} hasExpiry={item.hasExpiry} value={entry} onChange={value => onChange({ ...files, [item.kind]: { ...value, file } })} /></div>
        <input id={id} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" hidden
          onChange={event => { pick(item.kind, event.target.files?.[0]); event.target.value = ''; }} />
        <Button icon={<UploadOutlined />} onClick={() => document.getElementById(id)?.click()} aria-label={(file ? 'Đổi file ' : 'Tải lên ') + item.label}>{file ? 'Đổi file' : 'Tải lên'}</Button>
      </li>;
    })}</ol>
    <Alert type="info" showIcon title="Công ty sẽ làm giúp bạn: giấy chứng nhận kiểm dịch xuất khẩu (Mẫu 13a), tờ khai hải quan và giấy chứng nhận xuất xứ." />
  </div>;
}
