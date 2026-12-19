import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PublicTrackingController } from './public-tracking.controller';
import { lookupPublicTracking } from './public-tracking.api';
import type { LookupPair } from './lookup-input';
import { clearPublicTrackingHandoff, consumePublicTrackingHandoff } from './public-tracking-handoff';

export function usePublicTracking() {
  const controller = useMemo(() => new PublicTrackingController({ request: lookupPublicTracking,
    now: Date.now, later: (work, delay) => setTimeout(work, delay), cancel: timer => clearTimeout(timer) }), []);
  const handoffRef = useRef<LookupPair | null>(null);
  // Điền sẵn form bằng thông tin nhập ở trang chủ để khách chỉ sửa chỗ sai; chỉ giữ trong bộ nhớ trang.
  const [prefill, setPrefill] = useState<LookupPair | null>(null);
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  useEffect(() => {
    let active = true;
    controller.mount(document.visibilityState === 'hidden');
    if (!handoffRef.current) {
      handoffRef.current = consumePublicTrackingHandoff();
    }
    const pending = handoffRef.current;
    if (pending) {
      // Wait until effect replay settles so StrictMode never sends an aborted
      // first lookup followed by a second lookup for the same handoff.
      queueMicrotask(() => {
        if (!active) return;
        handoffRef.current = null;
        setPrefill(pending);
        controller.submit(pending.orderCode, pending.phoneLast4);
      });
    }
    const visibility = () => controller.setHidden(document.visibilityState === 'hidden');
    const pagehide = () => { setPrefill(null); handoffRef.current = null; clearPublicTrackingHandoff(); controller.clear(); };
    const pageshow = (event: PageTransitionEvent) => { if (event.persisted) { setPrefill(null); handoffRef.current = null; clearPublicTrackingHandoff(); controller.clear(); } };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pagehide); window.addEventListener('pageshow', pageshow);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pagehide); window.removeEventListener('pageshow', pageshow);
      controller.dispose();
    };
  }, [controller]);
  const submit = useCallback((orderCode: string, phoneLast4: string) => {
    handoffRef.current = null;
    clearPublicTrackingHandoff();
    return controller.submit(orderCode, phoneLast4);
  }, [controller]);
  return { state, prefill, submit, refresh: controller.refresh };
}
