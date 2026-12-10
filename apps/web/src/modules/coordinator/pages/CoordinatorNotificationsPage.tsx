import { useNavigate } from 'react-router-dom';
import NotificationsPanel, { type Notice } from '../../../features/notifications/NotificationsPanel';
import { noticeLink } from '../../../features/notifications/notice-meta';
import { useIncidentCenter } from '../incidents/IncidentCenter';

export default function CoordinatorNotificationsPage() {
  const navigate = useNavigate();
  const { notifications } = useIncidentCenter();
  function open(notice: Notice) {
    void notifications.markReadQuiet(notice.id);
    navigate(noticeLink('COORDINATOR', { id: notice.id, content: notice.content, createdAt: notice.created_at || '', relatedType: notice.related_type, relatedId: notice.related_id, orderId: notice.order_id, eventType: notice.event_type }));
  }
  return <NotificationsPanel {...notifications.panelProps} onOpen={open} canOpen={notice => !!notice.related_id && ['TRIP', 'INCIDENT'].includes(notice.related_type || '')} />;
}
