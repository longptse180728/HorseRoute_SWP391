import { useCallback, useEffect, useRef } from 'react';
import { notification } from '../../components/ui';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/hooks/useAuth';
import { api } from '../../lib/axios';
import { connectSocket } from '../../lib/socket';
import { getAccessToken } from '../../lib/auth-storage';
import { isIncidentNotice, noticeLink, noticeTitle, noticeTone, publishNoticeChange, toLiveNotice, type LiveNotice } from './notice-meta';
import type { Notice } from './NotificationsPanel';
import './notification-toaster.css';

const NORMAL_SECONDS = 5;
const MAX_VISIBLE_NOTICES = 4;
const clock = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
const toastHistoryKey = (accountId: string) => `horseroute:toasted-notices:${accountId}`;
const toastKey = (notice: LiveNotice) => notice.eventType === 'ORDER_CANCELLED_BY_MANAGER' && notice.relatedId
  ? `manager-order-cancel:${notice.relatedId}`
  : notice.eventType === 'ORDER_REJECTED' && notice.relatedId
    ? `manager-order-reject:${notice.relatedId}`
    : 'notice:' + notice.id;

function readToastHistory(accountId: string) {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(toastHistoryKey(accountId)) || '[]');
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set<string>();
  }
}

function rememberToast(accountId: string, ids: Set<string>, id: string) {
  ids.add(id);
  // Keep enough history to deduplicate the notification API's 100 most recent rows across reloads.
  while (ids.size > 200) ids.delete(ids.values().next().value as string);
  try { localStorage.setItem(toastHistoryKey(accountId), JSON.stringify([...ids])); } catch { /* storage can be unavailable in private browsing */ }
}

/** New notices for the active account session share one app-wide top-right toast region. */
export function NotificationToaster() {
  const { account } = useAuth();
  const navigate = useNavigate();
  const toast = notification;
  const accountId = account?.id == null ? '' : String(account.id);
  const role = account?.role ?? '';
  const sessionStartedAt = useRef(Date.now());
  const seen = useRef(new Set<string>());
  const toasted = useRef(new Set<string>());
  const pending = useRef<LiveNotice[]>([]);
  const active = useRef(new Map<string, string>());
  const activeToastKeys = useRef(new Set<string>());
  const showNextRef = useRef<() => void>(() => undefined);

  const open = useCallback(async (notice: LiveNotice) => {
    const key = toastKey(notice);
    const wasActive = active.current.has(notice.id);
    toast.destroy(key);
    if (wasActive) {
      active.current.delete(notice.id);
      activeToastKeys.current.delete(key);
      showNextRef.current();
    }
    navigate(noticeLink(role, notice));
    try { await api.post('/notifications/' + notice.id + '/read'); } catch { /* leave it unread so it remains available in the notification center */ }
    publishNoticeChange();
  }, [toast, navigate, role]);

  const showNext = useCallback(() => {
    while (accountId && active.current.size < MAX_VISIBLE_NOTICES && pending.current.length) {
      const notice = pending.current.shift()!;
      if (active.current.has(notice.id)) continue;
      const key = toastKey(notice);
      const incident = isIncidentNotice(notice.eventType);
      const tone = noticeTone(notice);
      active.current.set(notice.id, key);
      activeToastKeys.current.add(key);
      rememberToast(accountId, toasted.current, notice.id);
      toast.open({
        key,
        placement: 'topRight',
        duration: incident || notice.eventType === 'TRIP_ALERT' ? 0 : NORMAL_SECONDS,
        type: tone,
        className: 'hr-toast',
        role: tone === 'error' ? 'alert' : 'status',
        title: noticeTitle(notice.eventType),
        description: (
          <>
            <span className="hr-toast-text">{notice.content}</span>
            <time className="hr-toast-time" dateTime={notice.createdAt}>{clock.format(new Date(notice.createdAt))}</time>
          </>
        ),
        onClick: () => void open(notice),
        onClose: () => {
          if (active.current.get(notice.id) !== key) return;
          active.current.delete(notice.id);
          activeToastKeys.current.delete(key);
          showNextRef.current();
        },
      });
    }
  }, [accountId, open, toast]);
  showNextRef.current = showNext;

  const show = useCallback((notice: LiveNotice, publish = true) => {
    const id = String(notice.id);
    if (!accountId || seen.current.has(id) || toasted.current.has(id)) return false;
    seen.current.add(id);
    pending.current.push({ ...notice, id });
    if (publish) publishNoticeChange();
    showNextRef.current();
    return true;
  }, [accountId]);

  // Rehydrate local history per account so changing roles/accounts never leaks one user's notices.
  useEffect(() => {
    sessionStartedAt.current = Date.now();
    for (const key of activeToastKeys.current) toast.destroy(key);
    activeToastKeys.current.clear();
    active.current.clear();
    pending.current = [];
    seen.current.clear();
    toasted.current = accountId ? readToastHistory(accountId) : new Set<string>();
  }, [accountId, toast]);

  useEffect(() => {
    if (!accountId || !getAccessToken()) return;
    const socket = connectSocket();
    let mounted = true;
    // Recover notices missed during connection setup/reconnect, but do not replay
    // unread notices that were already in the inbox before this session opened.
    const synchronizeUnread = async () => {
      try {
        const { data } = await api.get<Notice[]>('/notifications');
        if (!mounted) return;
        const sessionStart = sessionStartedAt.current;
        const unread = data.filter(item => Number(item.is_read) === 0 && Date.parse(item.created_at || '') >= sessionStart)
          .sort((a, b) => Date.parse(a.created_at || '') - Date.parse(b.created_at || ''));
        let added = false;
        for (const item of unread) added = show({ ...toLiveNotice(item), id: String(item.id) }, false) || added;
        if (added) publishNoticeChange();
      } catch {
        // The next socket reconnect retries; role notification panels still show their normal load error state.
      }
    };
    const handler = (payload: LiveNotice) => show({ ...payload, id: String(payload.id) });
    socket.on('notification:new', handler);
    socket.on('connect', synchronizeUnread);
    void synchronizeUnread();
    return () => {
      mounted = false;
      socket.off('notification:new', handler);
      socket.off('connect', synchronizeUnread);
    };
  }, [accountId, show]);

  useEffect(() => {
    if (accountId) return;
    for (const key of activeToastKeys.current) toast.destroy(key);
    activeToastKeys.current.clear();
    active.current.clear();
    pending.current = [];
    seen.current.clear();
  }, [accountId, toast]);

  return null;
}
