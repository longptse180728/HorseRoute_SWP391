import { useNavigate } from 'react-router-dom';
import NotificationsPanel, { type Notice } from '../../../features/notifications/NotificationsPanel';
import { noticeLink, toLiveNotice } from '../../../features/notifications/notice-meta';
import { useIncidentCenter } from '../incidents/IncidentCenter';

export default function CoordinatorNotificationsPage() {
  const navigate = useNavigate();
  const { notifications } = useIncidentCenter();
  function open(notice: Notice) {
    void notifications.markReadQuiet(notice.id);
    navigate(noticeLink('COORDINATOR', toLiveNotice(notice)));
  }
  return <NotificationsPanel {...notifications.panelProps} compactError onOpen={open} canOpen={notice => !!notice.trip_id || (!!notice.related_id && ['TRIP', 'INCIDENT'].includes(notice.related_type || ''))} />;
}
