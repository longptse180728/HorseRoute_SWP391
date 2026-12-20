import { feedback, notification } from '../../components/ui/overlays';
import { api } from '../../lib/axios';
import { noticeTitle, publishNoticeChange } from './notice-meta';

/** Show an operation failure immediately and keep it in the signed-in user's inbox. */
export function reportOperationalError(content: string, { publishChange = true }: { publishChange?: boolean } = {}) {
  const message = content.trim().slice(0, 500);
  if (!message) return;

  void api.post<{ id: string; eventType: string }>('/notifications/operational-error', { content: message })
    .then(({ data }) => {
      if (publishChange) publishNoticeChange();
      notification.open({
        key: `notice:${data.id}`,
        type: 'error',
        title: noticeTitle(data.eventType),
        description: message,
        onClick: () => {
          const destination = data.eventType === 'COORDINATOR_ACTION_ERROR' ? '/coordinator/notifications' : '/dashboard?view=trip';
          void api.post('/notifications/' + data.id + '/read').catch(() => undefined).finally(() => {
            publishNoticeChange();
            window.location.assign(destination);
          });
        },
        duration: 8,
        placement: 'topRight',
        className: 'hr-toast',
        role: 'alert',
      });
    })
    .catch(() => {
      feedback.message.error({ key: `operation-error:${message}`, content: message, duration: 8 });
    });
}
