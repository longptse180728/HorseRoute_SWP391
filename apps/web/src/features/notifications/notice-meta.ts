import type { Notice } from './NotificationsPanel';
/** Phân loại và đường dẫn của thông báo, dùng chung cho toast (NotificationToaster) và bảng chuông. */
export type LiveNotice = {
  id: string; content: string; createdAt: string; eventType?: string | null; relatedType?: string | null; relatedId?: string | null;
  orderId?: string | null; documentId?: string | null; horseId?: string | null; tripId?: string | null;
};

/** Dòng của GET /notifications đổi sang cùng dạng với thông báo qua socket. */
export const toLiveNotice = (notice: Notice): LiveNotice => ({
  id: notice.id, content: notice.content, createdAt: notice.created_at || '', eventType: notice.event_type, relatedType: notice.related_type, relatedId: notice.related_id,
  orderId: notice.order_id, documentId: notice.document_id, horseId: notice.horse_id, tripId: notice.trip_id,
});

const INCIDENT_EVENTS = new Set(['INCIDENT_REPORTED', 'HORSE_REPORT_ALERT', 'DELIVERY_EXCEPTION_OPENED']);
/** Sự cố đang mở cần được giữ trên màn hình cho tới khi người dùng đóng. */
export const isIncidentNotice = (eventType?: string | null) => !!eventType && INCIDENT_EVENTS.has(eventType);

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';
const EVENT_TONES: Record<string, NoticeTone> = {
  INCIDENT_REPORTED: 'error', HORSE_REPORT_ALERT: 'error', DELIVERY_EXCEPTION_OPENED: 'error',
  COORDINATOR_ACTION_ERROR: 'error', DRIVER_ACTION_ERROR: 'error',
  ORDER_CANCELLED: 'error', ORDER_CANCELLED_BY_MANAGER: 'error', ORDER_REJECTED: 'error',
  TRIP_ALERT: 'warning', DOCUMENT_SUPPLEMENT: 'warning', PAYMENT_NEEDED_FOR_DELIVERY: 'warning', PAYMENT_REVIEW: 'warning', QUOTE_EXPIRED: 'warning',
  DELIVERY_EXCEPTION_APPROVED: 'success', QUOTE_APPROVED: 'success', PAYMENT_SUCCESS: 'success', PAYMENT_RECEIVED: 'success',
  DELIVERY_CLEARED: 'success', LEG_COMPLETED: 'success', ORDER_READY: 'success', ORDER_DELIVERED: 'success', INCIDENT_CLOSED: 'success',
  INCIDENT_ACKNOWLEDGED: 'info', ASSESSMENT_ASSIGNED: 'info', DOCUMENT_SUBMITTED: 'info', DOCUMENT_RESUBMITTED: 'info',
  DOCUMENT_UPDATE: 'info', ORDER_CUSTOMS_UPDATED: 'info', ORDER_SUBMITTED: 'info', ORDER_ASSIGNED: 'info',
  TRIP_PLAN_SUBMITTED: 'info', LEG_MILESTONE_UPDATED: 'info', ORDER_LEG_PROGRESS: 'info', ORDER_IN_TRANSIT: 'info',
  TRIP_CREW_CHANGED: 'info', LEG_CORRECTED: 'info', CARE_ACTIVITY: 'info', HORSE_REPORT: 'info',
};
const REVIEW_RESULT_EVENTS = new Set(['ORDER_REVIEWED', 'ASSESSMENT_RESULT', 'DOCUMENT_REVIEWED', 'TRIP_PLAN_REVIEWED']);

/** Chọn màu theo ý nghĩa sự kiện để toast và hộp thông báo luôn đồng nhất. */
export function noticeTone(notice: Pick<LiveNotice, 'eventType' | 'content'>): NoticeTone {
  const eventType = notice.eventType || '';
  if (REVIEW_RESULT_EVENTS.has(eventType)) {
    const content = notice.content.toLocaleLowerCase('vi-VN');
    if (['bị từ chối', 'từ chối', 'thất bại'].some(phrase => content.includes(phrase))) return 'error';
    if (['cần bổ sung', 'bổ sung thông tin', 'được trả lại', 'bị trả về', 'trả lại', 'cần thanh toán', 'chưa thanh toán', 'chưa hợp lệ'].some(phrase => content.includes(phrase))) return 'warning';
    if (['được duyệt', 'đã duyệt', 'đã hoàn thành', 'đã xử lý xong', 'thành công', 'hợp lệ'].some(phrase => content.includes(phrase))) return 'success';
  }
  return EVENT_TONES[eventType] || 'info';
}

export const noticeToneColor = (tone: NoticeTone) => ({
  info: 'var(--feedback-info)', success: 'var(--feedback-success)', warning: 'var(--feedback-warning)', error: 'var(--feedback-error)',
}[tone]);

const TITLES: Record<string, string> = {
  INCIDENT_REPORTED: 'Sự cố trên chuyến', INCIDENT_ACKNOWLEDGED: 'Sự cố đã được tiếp nhận', INCIDENT_CLOSED: 'Sự cố đã xử lý xong', HORSE_REPORT_ALERT: 'Cảnh báo sức khỏe ngựa', DELIVERY_EXCEPTION_OPENED: 'Sự cố giao ngựa',
  COORDINATOR_ACTION_ERROR: 'Lỗi thao tác điều phối', DRIVER_ACTION_ERROR: 'Lỗi thao tác tài xế / hộ tống',
  DELIVERY_EXCEPTION_APPROVED: 'Ngoại lệ giao ngựa đã duyệt', DOCUMENT_SUPPLEMENT: 'Yêu cầu bổ sung giấy tờ', DOCUMENT_UPDATE: 'Cập nhật giấy tờ',
  DOCUMENT_SUBMITTED: 'Giấy tờ vừa nộp', DOCUMENT_RESUBMITTED: 'Khách đã nộp lại giấy tờ', QUOTE_APPROVED: 'Báo giá đã duyệt',
  PAYMENT_SUCCESS: 'Thanh toán thành công', PAYMENT_RECEIVED: 'Đã nhận thanh toán', PAYMENT_REVIEW: 'Giao dịch cần đối soát', PAYMENT_NEEDED_FOR_DELIVERY: 'Cần thanh toán trước khi giao', ASSESSMENT_RESULT: 'Kết quả thẩm định',
  ORDER_CUSTOMS_UPDATED: 'Cập nhật thông quan', TRIP_ALERT: 'Cảnh báo điều phối', LEG_MILESTONE_UPDATED: 'Cập nhật hành trình',
  ORDER_LEG_PROGRESS: 'Cập nhật hành trình', LEG_COMPLETED: 'Hoàn thành chặng', ORDER_DELIVERED: 'Đã giao ngựa', ORDER_IN_TRANSIT: 'Đơn đang vận chuyển', ORDER_REVIEWED: 'Kết quả duyệt đơn', ORDER_REJECTED: 'Đã từ chối đơn', ORDER_CANCELLED: 'Đã hủy đơn', ORDER_CANCELLED_BY_MANAGER: 'Đã hủy đơn', DOCUMENT_REVIEWED: 'Kết quả duyệt giấy thông quan', ORDER_SUBMITTED: 'Đơn chờ duyệt', ORDER_ASSIGNED: 'Đơn được giao cho bạn',
  TRIP_PLAN_SUBMITTED: 'Kế hoạch chờ duyệt', TRIP_PLAN_REVIEWED: 'Kết quả duyệt kế hoạch', TRIP_CREW_CHANGED: 'Đã cập nhật nhân sự chuyến', DELIVERY_CLEARED: 'Khách đã thanh toán đủ', QUOTE_EXPIRED: 'Báo giá đã hết hạn', ORDER_READY: 'Sẵn sàng vận chuyển', ASSESSMENT_ASSIGNED: 'Hồ sơ được giao thẩm định', CARE_ACTIVITY: 'Chăm sóc ngựa', HORSE_REPORT: 'Báo cáo sức khỏe ngựa',
};
export const noticeTitle = (eventType?: string | null) => (eventType && TITLES[eventType]) || 'Thông báo mới';

/** Trang mở khi bấm thông báo, theo vai trò người xem. */
export function noticeLink(role: string, notice: LiveNotice): string {
  const order = notice.orderId || (notice.relatedType === 'ORDER' ? notice.relatedId : null);
  const trip = notice.relatedType === 'TRIP' ? notice.relatedId : notice.tripId ?? null;
  const q = (value: string) => encodeURIComponent(String(value));
  switch (role) {
    case 'CUSTOMER':
      if (!order) return '/dashboard?view=notifications';
      return `/dashboard?view=orders&order=${q(order)}${notice.horseId ? `&horse=${q(notice.horseId)}` : ''}${notice.documentId ? `&document=${q(notice.documentId)}` : ''}${notice.eventType === 'DOCUMENT_REVIEWED' ? '&section=clearance' : ''}`;
    case 'MANAGER':
      // Duyệt kế hoạch và xem sự cố của quản lý đều nằm trong chi tiết đơn.
      return order ? `/dashboard?view=orders&order=${q(order)}` : '/dashboard?view=notifications';
    case 'SPECIALIST':
      if (order && notice.eventType === 'ASSESSMENT_ASSIGNED') return `/dashboard?view=assessments&order=${q(order)}`;
      return '/dashboard?view=notifications';
    case 'DRIVER_ESCORT':
      return '/dashboard?view=trip';
    case 'COORDINATOR':
      if (notice.relatedType === 'INCIDENT' && notice.relatedId) return `/coordinator/incidents?incident=${q(notice.relatedId)}`;
      if (trip) return `/coordinator/trips/${q(trip)}`;
      return '/coordinator/notifications';
    default:
      return '/dashboard?view=notifications';
  }
}

/** Báo cho các bảng chuông đang mở tải lại danh sách (số chưa đọc đổi cùng lúc với toast). */
const EVENT = 'horseroute:notices-changed';
export const publishNoticeChange = () => window.dispatchEvent(new Event(EVENT));
export function onNoticeChange(listener: () => void) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
