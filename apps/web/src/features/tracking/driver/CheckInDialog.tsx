import { useEffect, useState, type ReactNode } from 'react';
import { DRIVER_CHECKIN_MAX_PHOTOS, DRIVER_CHECKIN_MIN_PHOTOS } from '@my-project/shared';
import { Button, DatePicker, Modal } from '../../../components/ui';
import { CheckCircleSolidIcon, ClockCircleIcon, EnvironmentSolidIcon } from '../../../components/ui/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { formatDateTime } from '../tracking.format';
import PhotoPicker from './PhotoPicker';
import { reportOperationalError } from '../../notifications/reportOperationalError';

/**
 * Hộp thoại xác nhận mọi thao tác ghi mốc của tài xế (bắt đầu chuyến, check-in điểm dừng, giao ngựa...): tiêu đề to trên nền teal,
 * tên lộ trình in đậm, nút "Xác nhận" xanh đậm; "Bù giờ" là liên kết nhỏ ở góc dưới bên trái.
 * `tapAt` là giờ bấm nút; chỉ khi bật "Bù giờ" mới dùng giờ tài xế chọn.
 */
export default function CheckInDialog({ open, tapAt, kicker, heading, routeLabel, route, detail, children, confirmLabel = 'Xác nhận', requirePhotos = false, maxPhotos = DRIVER_CHECKIN_MAX_PHOTOS, busy, error, onCancel, onConfirm }: {
  open: boolean;
  tapAt: Date | null;
  /** Dòng nhỏ phía trên tiêu đề, ví dụ "Chặng 1/3". */
  kicker?: string;
  heading: string;
  /** Nhãn nhỏ của khối tên lộ trình ("Lộ trình", "Điểm dừng"...). */
  routeLabel: string;
  /** Tên lộ trình / điểm dừng, in đậm to cho tài xế đọc. */
  route: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  requirePhotos?: boolean;
  maxPhotos?: number;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: (when: Date, photos?: File[]) => void;
}) {
  const [backfill, setBackfill] = useState(false);
  const [customTime, setCustomTime] = useState<Dayjs | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (!open) return;
    setBackfill(false);
    setFiles([]);
    setLocalError('');
    setCustomTime(dayjs(tapAt ?? new Date()));
  }, [open, tapAt]);

  function submit() {
    if (busy) return;
    const when = backfill ? customTime?.toDate() ?? null : tapAt;
    if (!when) return setLocalError('Chọn giờ thực tế.');
    if (when.getTime() > Date.now() + 60_000) return setLocalError('Giờ không được ở tương lai.');
    if (requirePhotos && files.length < DRIVER_CHECKIN_MIN_PHOTOS) {
      return setLocalError('Vui lòng tải lên ít nhất 1 ảnh check-in.');
    }
    setLocalError('');
    onConfirm(when, requirePhotos ? files : undefined);
  }

  const shown = backfill ? customTime : tapAt ? dayjs(tapAt) : null;
  const message = localError || error;

  useEffect(() => {
    if (message) reportOperationalError(message);
  }, [message]);

  return (
    <Modal
      open={open} centered width={560} title={null} closable={false} footer={null} destroyOnHidden rootClassName="drv-dialog"
      mask={{ closable: !busy }} keyboard={!busy} onCancel={() => !busy && onCancel()}
      styles={{ container: { padding: 0, overflow: 'hidden', borderRadius: 24 } }}
    >
      <header className="drv-dialog-head">
        <span className="drv-dialog-icon" aria-hidden="true"><CheckCircleSolidIcon /></span>
        <div>
          {kicker && <small>{kicker}</small>}
          <h2>{heading}</h2>
        </div>
      </header>

      <div className="drv-dialog-body">
        <section className="drv-dialog-route">
          <span className="drv-dialog-route-label"><EnvironmentSolidIcon /> {routeLabel}</span>
          <strong>{route}</strong>
          {detail && <span className="drv-dialog-route-detail">{detail}</span>}
        </section>

        {children}

        {requirePhotos && (
          <section className="drv-dialog-photos" aria-label="Ảnh bằng chứng check-in">
            <div style={{ fontWeight: 600, marginBottom: 6 }}>
              Ảnh bằng chứng check-in <span aria-hidden="true" style={{ color: '#dc2626' }}>*</span> ({files.length}/{maxPhotos})
            </div>
            <PhotoPicker
              files={files}
              maxPhotos={maxPhotos}
              disabled={busy}
              onChange={next => { setFiles(next); setLocalError(''); }}
              onError={setLocalError}
            />
          </section>
        )}

        <div className="drv-dialog-time">
          <ClockCircleIcon aria-hidden="true" />
          <span>Giờ ghi nhận</span>
          <strong>{shown ? formatDateTime(shown.toISOString()) : '—'}</strong>
        </div>

        {backfill && (
          <div className="drv-dialog-backfill">
            <DatePicker
              showTime={{ format: 'HH:mm' }} format="HH:mm DD/MM/YYYY" value={customTime} onChange={setCustomTime} allowClear={false}
              disabledDate={date => date.isAfter(dayjs(), 'minute')} aria-label="Giờ thực tế" style={{ width: '100%' }}
            />
            <small>Chỉ nhập bù trong thời gian cho phép; quá hạn cần Điều phối viên hiệu chỉnh.</small>
          </div>
        )}

      </div>

      <footer className="drv-dialog-foot">
        <button type="button" className="drv-dialog-backfill-toggle" aria-pressed={backfill} disabled={busy} onClick={() => setBackfill(on => !on)}>
          <ClockCircleIcon /> {backfill ? 'Dùng giờ hiện tại' : 'Bù giờ'}
        </button>
        <div className="drv-dialog-actions hr-action-group">
          <Button size="large" className="drv-dialog-cancel" disabled={busy} onClick={onCancel}>Hủy</Button>
          <Button size="large" type="primary" className="drv-dialog-ok" loading={busy} disabled={busy || (requirePhotos && files.length < DRIVER_CHECKIN_MIN_PHOTOS)} onClick={submit}>{confirmLabel}</Button>
        </div>
      </footer>
    </Modal>
  );
}
