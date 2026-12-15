import { useEffect, useState } from 'react';
import type { ITripMap } from '@my-project/shared';
import MapView from '../trackmap/MapView';
import { CustomerRouteMap } from '../trackmap/lazy-maps';
import { trackingApi } from '../tracking/tracking.api';
import { formatDateTime } from '../tracking/tracking.format';

/** Đủ để thấy mốc mới tài xế vừa ghi; vị trí không theo GPS nên không cần làm mới dày. */
const REFRESH_MS = 60_000;

/**
 * Bản đồ trong thẻ "Chuyến đang chạy" của trang chủ khách: vị trí xe cập nhật theo từng mốc tài xế check-in.
 * Dưới bản đồ: điểm đi → điểm đến và mốc mới nhất.
 */
export default function CustomerTripMap({ orderId, from, to, height = 320, refreshKey, className }: {
  orderId: string; from: string; to: string;
  /** Trang chủ 320px; trang Theo dõi hành trình to hơn. */
  height?: number | string;
  /** Đổi giá trị (ví dụ giờ cập nhật mới nhất của đơn) thì tải lại ngay, không chờ 60 giây. */
  refreshKey?: string | null;
  className?: string;
}) {
  const [map, setMap] = useState<ITripMap | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () => trackingApi.customerOrderMap(orderId).then(next => { if (!cancelled) setMap(next); }).catch(() => undefined);
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [orderId, refreshKey]);
  const position = map?.position;
  const status = position?.label?.replace(/^Ước tính theo kế hoạch, không phải GPS: /, '');
  const sourceLabel = position?.source === 'GPS'
    ? `Vị trí GPS ghi nhận lúc ${formatDateTime(position.asOf)}`
    : position ? 'Vị trí ước tính theo kế hoạch, không phải GPS' : 'Chưa có dữ liệu vị trí xe';
  return (
    <div className={'cj-map customer-trip-map ' + (className ?? '')}>
      <MapView height={height} label={`Bản đồ hành trình ${from} đến ${to}`} hint="Bản đồ thể hiện tuyến và vị trí xe gần nhất được ghi nhận.">
        <CustomerRouteMap map={map} />
      </MapView>
      <span>{from} <b>→</b> {to}</span>
      <span className="customer-trip-map-status"><strong>{sourceLabel}</strong>{status && ` · ${status.charAt(0).toUpperCase() + status.slice(1)}`}</span>
    </div>
  );
}
