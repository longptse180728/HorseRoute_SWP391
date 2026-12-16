import { Alert, Button } from '../../components/ui';
import { FileDoneIcon, UploadIcon } from '../../components/ui/icons';
import { companyClearance, requiredClearance, type ClearanceKind } from '@my-project/shared';
import './booking-clearance.css';

export type ClearanceFiles = Partial<Record<ClearanceKind, File>>;
const MAX = 5 * 1024 * 1024;

/** F-13: khách chọn file giấy tờ thông quan nhóm A. File được tải lên ngay sau khi lưu đơn, trước khi gửi duyệt. */
export function missingClearance(origin: string, destination: string, files: ClearanceFiles) {
  return requiredClearance(origin, destination).filter(item => !files[item.kind]);
}

export default function BookingClearance({ origin, destination, files, onChange, onReject }: {
  origin: string; destination: string; files: ClearanceFiles;
  onChange: (files: ClearanceFiles) => void; onReject: (message: string) => void;
}) {
  const items = requiredClearance(origin, destination);
  // F-15: giấy nhóm B theo đúng chiều đi (xuất khẩu hay nhập khẩu về Việt Nam).
  const company = companyClearance(origin, destination);
  const pick = (kind: ClearanceKind, file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX || !/\.(pdf|jpe?g|png)$/i.test(file.name)) { onReject('Chọn file PDF, JPG hoặc PNG, tối đa 5 MB.'); return; }
    onChange({ ...files, [kind]: file });
  };
  return <div className="bcl">
    <h3>Giấy tờ thông quan</h3>
    <p className="bcl-lead">Chuyến quốc tế cần đủ các giấy dưới đây thì mới được gửi đơn. Chuyên viên kiểm dịch sẽ kiểm tra từng giấy; giấy chưa đạt sẽ được trả về để bạn nộp lại.</p>
    <ol className="bcl-list">{items.map(item => {
      const file = files[item.kind], id = 'clearance-' + item.kind;
      return <li key={item.kind} className={file ? 'is-ready' : ''}>
        <div className="bcl-copy"><strong>{item.label} <span className="hr-required-mark" aria-hidden="true">*</span></strong><small>{item.hint}</small>
          {file && <span className="bcl-file"><FileDoneIcon /> {file.name}</span>}</div>
        <input id={id} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" hidden
          onChange={event => { pick(item.kind, event.target.files?.[0]); event.target.value = ''; }} />
        <Button icon={<UploadIcon />} onClick={() => document.getElementById(id)?.click()} aria-label={(file ? 'Đổi file ' : 'Tải lên ') + item.label}>{file ? 'Đổi file' : 'Tải lên'}</Button>
      </li>;
    })}</ol>
    {company.length > 0 && <Alert type="info" showIcon title={'Công ty sẽ làm giúp bạn sau khi đơn được duyệt: ' + company.map(c => c.label.charAt(0).toLowerCase() + c.label.slice(1)).join(', ') + '.'} />}
  </div>;
}
