import { CheckIcon, ReloadIcon } from '../../components/ui/icons';
import { Alert, Button, Card, Empty, List, Segmented, Tooltip } from '../../components/ui';
import { timeAgo } from './time-ago';
import { noticeTone, noticeToneColor, toLiveNotice } from './notice-meta';
import './notifications.css';

export type Notice = { id: string; content: string; is_read: number; created_at?: string; event_type?:string; related_type?:string; related_id?:string; order_id?:string; horse_id?:string; document_id?:string; trip_id?:string|null };

type Props = {
  notifications: Notice[];
  loading: boolean;
  error: string;
  unreadOnly: boolean;
  markingId: string | null;
  onUnreadChange: (unread: boolean) => void;
  onRefresh: () => void;
  onMarkRead: (id: string) => void;
  onOpen?: (notice: Notice) => void;
  canOpen?: (notice: Notice) => boolean;
  /** Có thì hiện "Đánh dấu tất cả đã đọc" ở đầu danh sách. */
  onMarkAllRead?: () => void;
  /** Khung tài xế: ẩn đầu trang, mô tả và 3 ô thống kê (mặc định giữ nguyên cho các vai trò khác). */
  compact?: boolean;
  /** Vai trò coordinator/driver: tải lỗi được báo bằng toast; chỉ giữ nút thử lại trong panel. */
  compactError?: boolean;
  /** Màu viền trái / chấm của thông báo chưa đọc theo loại. */
  accentOf?: (notice: Notice) => string;
};

export default function NotificationsPanel({notifications,loading,error,unreadOnly,markingId,onUnreadChange,onRefresh,onMarkRead,onOpen,canOpen,onMarkAllRead,compact,compactError,accentOf}:Props) {
  const unreadCount=notifications.filter(notification=>!notification.is_read).length;
  const filtered=notifications.filter(notification=>!unreadOnly||!notification.is_read);
  return <Card className={compact?"notification-center is-compact":"notification-center"} bordered={false}>
    {!compact&&<>
    <div className="notification-center__header"><div><span className="notification-center__eyebrow">TRUNG TÂM THÔNG BÁO</span><h2>Hộp thông báo</h2><p>Theo dõi các yêu cầu và cập nhật nghiệp vụ cần bạn chú ý.</p></div><Button icon={<ReloadIcon/>} loading={loading} onClick={onRefresh}>Làm mới</Button></div>

    </>}
    <div className="notification-center__toolbar"><Segmented value={unreadOnly?'unread':'all'} options={[{label:`Tất cả (${notifications.length})`,value:'all'},{label:`Chưa đọc (${unreadCount})`,value:'unread'}]} onChange={value=>onUnreadChange(value==='unread')}/>{onMarkAllRead&&unreadCount>0&&<Button type="link" size="small" className="notification-center__mark-all" onClick={onMarkAllRead}>Đánh dấu tất cả đã đọc</Button>}</div>
    {error&&(compactError
      ? <div className="notification-center__retry" role="status"><Button size="small" onClick={onRefresh} aria-label="Thử tải lại thông báo">Thử lại</Button></div>
      : <Alert type="error" showIcon title="Không thể tải thông báo" description={error} action={<Button size="small" danger onClick={onRefresh}>Thử lại</Button>}/>)}
    <List className="notification-center__list" loading={loading} dataSource={error?[]:filtered} locale={{emptyText:!loading&&!error?<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={unreadOnly?'Bạn đã đọc tất cả thông báo':'Chưa có thông báo'}/>:null}} renderItem={notification=>{const unread=!notification.is_read;const openable=onOpen&&(canOpen?canOpen(notification):notification.order_id||notification.trip_id||(notification.related_type==='ORDER'&&notification.related_id));const accent=accentOf?.(notification)||noticeToneColor(noticeTone(toLiveNotice(notification)));
      // Bấm cả dòng là mở đúng trang; thông báo không có trang để mở thì chỉ đánh dấu đã đọc.
      const act=openable?()=>onOpen(notification):unread&&markingId===null?()=>onMarkRead(notification.id):undefined;return <List.Item className={unread?'notification-center__item is-unread':'notification-center__item'} style={unread?({'--nc-accent':accent} as React.CSSProperties):undefined}>
      <div className="notification-center__row" role={openable||unread?'button':undefined} tabIndex={openable||unread?0:undefined} aria-label={openable?'Mở: '+notification.content:unread?'Đánh dấu đã đọc: '+notification.content:undefined} onClick={act} onKeyDown={event=>{if(act&&event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();act();}}}>
        <span className="notification-center__dot" aria-label={unread?'Chưa đọc':undefined}/>
        <div className="notification-center__body">
          <p className="notification-center__text" title={notification.content}>{notification.content}</p>
          <div className="notification-center__meta">{notification.created_at&&<time dateTime={notification.created_at}>{timeAgo(notification.created_at)}</time>}{openable&&<Button size="small" onClick={event=>{event.stopPropagation();onOpen(notification);}}>{notification.event_type==='DOCUMENT_SUPPLEMENT'||notification.event_type==='DOCUMENT_UPDATE'?'Bổ sung giấy tờ':'Xem chi tiết'}</Button>}</div>
        </div>
        {unread&&<Tooltip title="Đánh dấu đã đọc"><Button type="text" shape="circle" size="small" className="notification-center__check" aria-label="Đánh dấu đã đọc" icon={<CheckIcon/>} loading={markingId===notification.id} disabled={markingId!==null&&markingId!==notification.id} onClick={event=>{event.stopPropagation();onMarkRead(notification.id);}}/></Tooltip>}
      </div>
    </List.Item>;}}/>
  </Card>;
}
