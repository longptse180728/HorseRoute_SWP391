// Thông báo nổi của khung tài xế / hộ tống: dùng chung vùng toast góc trên phải, tối đa 3.
// - cảnh báo điều phối: KHÔNG tự tắt, có nút đóng; - thành công: tự tắt sau 5 giây; - cập nhật sự cố: tự tắt sau 8 giây.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { notification } from '../../../components/ui';
import { CheckCircleSolidIcon, InfoCircleSolidIcon, WarningSolidIcon } from '../../../components/ui/icons';
import type { IAlert } from '@my-project/shared';
import { ALERT_LABEL } from '../tracking.format';

export const SUCCESS_SECONDS = 5;
export const INFO_SECONDS = 5;

export type AlertCard = Pick<IAlert, 'id' | 'alertType' | 'content' | 'sentByName' | 'sentAt'> & {
  more: number;
  /** Bấm X: đánh dấu đã đọc thông báo tương ứng */
  onClose: () => void;
  /** Bấm thân thẻ: mở bảng thông báo (và đánh dấu đã đọc) */
  onOpen: () => void;
  onMore: () => void;
};

export type DriverNotice = {
  success: (content: string) => void;
  info: (title: string, description?: string) => void;
  /** Cảnh báo điều phối: giữ tới khi tài xế đóng; chỉ một thẻ, `more` = số cảnh báo chưa đóng còn lại. `onClose` chỉ gọi khi tài xế bấm đóng. */
  alert: (card: AlertCard) => void;
  /** Tắt thẻ cảnh báo đang hiện (không gọi onClose). */
  dismissAlert: (id: string) => void;
};

const NOOP: DriverNotice = { success: () => undefined, info: () => undefined, alert: () => undefined, dismissAlert: () => undefined };
const Context = createContext<DriverNotice>(NOOP);
export const useDriverNotice = () => useContext(Context);

const clock = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });

export function DriverNoticeProvider({ children }: { children: ReactNode }) {
  // Dùng cùng notification region toàn cục với các role khác để giữ một vị trí và một kiểu hiển thị.
  const api = notification;
  const value = useMemo<DriverNotice>(() => ({
    success: content => api.open({ key: 'driver:ok:' + content, type: 'success', message: content, duration: SUCCESS_SECONDS, placement: 'topRight', icon: <CheckCircleSolidIcon className="hr-toast-icon is-success" />, className: 'hr-toast', role: 'status' }),
    info: (title, description) => api.open({ key: 'driver:info:' + title, type: 'info', message: title, description, duration: INFO_SECONDS, placement: 'topRight', icon: <InfoCircleSolidIcon className="hr-toast-icon is-info" />, className: 'hr-toast', role: 'status' }),
    alert: card => api.open({
      key: 'driver:alert:' + card.id, type: 'error', duration: 0, placement: 'topRight', onClose: card.onClose, className: 'hr-toast', role: 'alert',
      onClick: card.onOpen,
      icon: <WarningSolidIcon className="hr-toast-icon is-error" />,
      message: `Cảnh báo ${(ALERT_LABEL[card.alertType] ?? card.alertType).toLowerCase()}`,
      description: (
        <>
          <span className="hr-toast-text">{card.content}</span>
          <small className="hr-toast-time">{clock.format(new Date(card.sentAt))} · {card.sentByName}</small>
          {card.more > 0 && <button type="button" className="hr-toast-action" onClick={event => { event.stopPropagation(); card.onMore(); }}>+{card.more} cảnh báo khác</button>}
        </>
      ),
    }),
    dismissAlert: id => api.destroy('driver:alert:' + id),
  }), [api]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
