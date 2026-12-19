import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Empty, Table, Tag, Tooltip } from '../../../components/ui';
import { ArrowLeftIcon } from '../../../components/ui/icons';
import type { IDriverTripDetail, IDriverTripSummary, IIncident, ILegTracking } from '@my-project/shared';
import { errorMessage, trackingApi } from '../tracking.api';
import { INCIDENT_STATUS_LABEL, LEG_STATUS_LABEL, MILESTONE_LABEL, formatDateTime } from '../tracking.format';
import CheckinPhotoStrip from '../CheckinPhotoStrip';
import RouteMapCard from './RouteMapCard';
import { IncidentListItem } from './IncidentSidePanel';
import { useTripMap } from './useTripMap';
import { ORDER_TAG, formatKm, headlineLeg, routeStops, vehicleLabel } from './driver-ui';
import { reportOperationalError } from '../../notifications/reportOperationalError';

const PAGE_SIZE = 10;
const day = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
const date = (iso: string | null | undefined) => (iso ? day.format(new Date(iso)) : '—');

const routeOf = (trip: IDriverTripSummary) => {
  const stops = routeStops(trip.legs);
  return stops.length ? `${stops[0]} → ${stops[stops.length - 1]}` : '—';
};
const departedAt = (trip: IDriverTripSummary) => trip.legs[0]?.actualDepartureAt ?? trip.legs[0]?.plannedDepartureAt ?? trip.plannedDepartureAt;
const deliveredAt = (trip: IDriverTripSummary) => trip.legs[trip.legs.length - 1]?.actualArrivalAt ?? null;

/** Ô tìm kiếm trên topbar: mã đơn, khách hàng hoặc tên điểm trên tuyến. */
export function matchHistory(trips: IDriverTripSummary[], details: Record<string, IDriverTripDetail>, search: string) {
  const term = search.trim().toLocaleLowerCase('vi');
  if (!term) return trips;
  return trips.filter(trip => [trip.orderCode, details[trip.id]?.customer.name ?? '', ...routeStops(trip.legs)]
    .some(text => text.toLocaleLowerCase('vi').includes(term)));
}

type Extra = { km: number | null; incidents: number | null };

/** Km (từ /map) và số sự cố của các chuyến đang hiện trên trang: chỉ tải dòng đang xem, nhớ lại để không gọi lặp. */
function useRowExtras(ids: string[]) {
  const [extras, setExtras] = useState<Record<string, Extra>>({});
  const requested = useRef(new Set<string>());
  const key = ids.join(',');
  useEffect(() => {
    for (const id of ids) {
      if (requested.current.has(id)) continue;
      requested.current.add(id);
      void Promise.all([
        trackingApi.tripMap(id).then(m => m.totalKm, () => null),
        trackingApi.incidents(id).then(list => list.length, () => null),
      ]).then(([km, incidents]) => setExtras(previous => ({ ...previous, [id]: { km, incidents } })));
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return extras;
}

/** ?view=history: bảng các chuyến đã giao, mới nhất trước, phân trang 10 dòng. */
export function HistoryList({ history, details, search, onOpen, title = 'Lịch sử giao hàng', emptyHint = 'Các chuyến bạn hoàn thành sẽ được lưu ở đây.' }: {
  /** Tiêu đề (aria-label) của bảng: khung hộ tống dùng "Lịch sử hộ tống" */
  title?: string;
  emptyHint?: string;
  history: IDriverTripSummary[];
  details: Record<string, IDriverTripDetail>;
  search: string;
  onOpen: (tripId: string) => void;
}) {
  const [page, setPage] = useState(1);
  const rows = useMemo(() => matchHistory(history, details, search), [history, details, search]);
  useEffect(() => setPage(1), [search]);
  const visible = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const extras = useRowExtras(visible.map(trip => trip.id));
  const extra = (trip: IDriverTripSummary, field: keyof Extra, render: (value: number) => string) => {
    const entry = extras[trip.id];
    if (!entry) return '…';
    const value = entry[field];
    return value === null ? '—' : render(value);
  };

  if (!history.length) {
    return (
      <section className="drv-card drv-empty">
        <Empty description={<><strong>Chưa có chuyến nào đã giao</strong><p>{emptyHint}</p></>} />
      </section>
    );
  }
  return (
    <section className="drv-card drv-history" aria-label={title}>
      {search.trim() && rows.length === 0 && <Alert type="info" showIcon title={`Không có chuyến nào khớp “${search.trim()}”.`} />}
      <Table<IDriverTripSummary>
        rowKey="id" size="middle" dataSource={rows} locale={{ emptyText: 'Không có chuyến nào.' }}
        // Màn hẹp (điện thoại): bảng cuộn ngang trong thẻ thay vì đẩy cả trang tràn ra (N7).
        scroll={{ x: 'max-content' }}
        pagination={{ current: page, pageSize: PAGE_SIZE, showSizeChanger: false, hideOnSinglePage: true, onChange: setPage }}
        onRow={trip => ({ onClick: () => onOpen(trip.id), className: 'drv-history-row' })}
        columns={[
          {
            title: 'Mã đơn', dataIndex: 'orderCode', width: 176,
            render: (code: string, trip) => (
              <button type="button" className="drv-link" onClick={event => { event.stopPropagation(); onOpen(trip.id); }}>{code}</button>
            ),
          },
          { title: 'Tuyến', key: 'route', width: 240, ellipsis: { showTitle: false }, render: (_: unknown, trip) => <Tooltip title={routeOf(trip)}><span>{routeOf(trip)}</span></Tooltip> },
          { title: 'Khởi hành', key: 'dep', width: 110, render: (_: unknown, trip) => date(departedAt(trip)) },
          { title: 'Giao thực tế', key: 'del', width: 120, render: (_: unknown, trip) => date(deliveredAt(trip)) },
          { title: 'Km', key: 'km', width: 80, align: 'right', render: (_: unknown, trip) => extra(trip, 'km', formatKm) },
          {
            title: 'Xe', key: 'vehicle', width: 190, ellipsis: { showTitle: false },
            render: (_: unknown, trip) => {
              const text = vehicleLabel(headlineLeg(trip.legs, trip.orderStatus), details[trip.id]?.vehicles) ?? '—';
              return <Tooltip title={text}><span>{text}</span></Tooltip>;
            },
          },
          { title: 'Ngựa', key: 'horses', width: 84, align: 'right', render: (_: unknown, trip) => (details[trip.id] ? details[trip.id].horses.length : '…') },
          { title: 'Sự cố', key: 'incidents', width: 92, align: 'right', render: (_: unknown, trip) => extra(trip, 'incidents', String) },
        ]}
      />
    </section>
  );
}

function legTimes(leg: ILegTracking) {
  if (!leg.actualDepartureAt && !leg.actualArrivalAt) return 'Chưa ghi giờ thực tế';
  return `${formatDateTime(leg.actualDepartureAt)} → ${formatDateTime(leg.actualArrivalAt)}`;
}

/** ?view=history&trip=ID: chi tiết chỉ xem của một chuyến đã giao (bản đồ toàn tuyến, các chặng giờ thực tế, sự cố). */
export function HistoryDetail({ trip, detail, onBack, extra }: {
  trip: IDriverTripSummary;
  detail: IDriverTripDetail | undefined;
  onBack: () => void;
  /** Khối thêm dưới chi tiết (khung hộ tống: ngựa, hoạt động chăm sóc, báo cáo sức khỏe) */
  extra?: ReactNode;
}) {
  const { map, failed: mapFailed, reload: reloadMap } = useTripMap(trip.id, false);
  const [incidents, setIncidents] = useState<IIncident[] | null>(null);
  const [incidentError, setIncidentError] = useState(false);
  const loadIncidents = useCallback(async () => {
    setIncidentError(false);
    setIncidents(null);
    try {
      setIncidents(await trackingApi.incidents(trip.id));
    } catch (error) {
      setIncidentError(true);
      reportOperationalError(errorMessage(error, 'Không tải được danh sách sự cố của chuyến.'));
    }
  }, [trip.id]);
  useEffect(() => {
    void loadIncidents();
  }, [loadIncidents]);
  const status = ORDER_TAG[trip.orderStatus];
  const summary = [
    detail && `Xe ${vehicleLabel(headlineLeg(trip.legs, trip.orderStatus), detail.vehicles) ?? '—'}`,
    detail && `${detail.horses.length} ngựa`,
  ].filter(Boolean).join(' · ');

  return (
    <>
      <section className="drv-card drv-header drv-history-header" aria-label="Chuyến đã giao">
        <div className="drv-header-top">
          <div className="drv-header-title">
            <div className="drv-header-code">
              <h2>{trip.orderCode}</h2>
              <span className={'drv-badge is-' + trip.orderStatus.toLowerCase()}>{status?.label ?? trip.orderStatus}</span>
            </div>
            <p>{[routeOf(trip), map?.totalKm != null && `${formatKm(map.totalKm)} km`, `${date(departedAt(trip))} → ${date(deliveredAt(trip))}`, summary].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="drv-header-actions hr-action-group">
            <Button size="large" icon={<ArrowLeftIcon />} className="drv-btn-ghost" onClick={onBack}>Quay lại danh sách</Button>
          </div>
        </div>
      </section>

      <div className="drv-columns">
        <RouteMapCard trip={trip} map={map} track={[]} running={false} gps={null} failed={mapFailed} onRetry={() => void reloadMap()} />
        <div className="drv-side">
          <section className="drv-card drv-history-legs" aria-labelledby="drv-hl-title">
            <h3 id="drv-hl-title" className="drv-card-title">Các chặng</h3>
            <ol>
              {trip.legs.map(leg => {
                const milestonePhotos = leg.milestones.filter(m => (m.photos?.length ?? 0) > 0);
                const waypointPhotos = (leg.waypointCheckins ?? []).filter(c => (c.photos?.length ?? 0) > 0);
                return (
                  <li key={leg.id}>
                    <strong>{leg.seqNo}. {leg.fromLocationName} → {leg.toLocationName}</strong>
                    <small>{leg.vehicleCode ?? '—'} · {LEG_STATUS_LABEL[leg.status] ?? leg.status}</small>
                    <time>{legTimes(leg)}</time>
                    {milestonePhotos.map(m => (
                      <CheckinPhotoStrip
                        key={m.id}
                        photos={m.photos}
                        caption={MILESTONE_LABEL[m.milestoneType] ?? m.milestoneType}
                        takenAt={m.occurredAt}
                        place={m.milestoneType === 'DEPARTED' ? leg.fromLocationName : leg.toLocationName}
                      />
                    ))}
                    {waypointPhotos.map(c => (
                      <CheckinPhotoStrip
                        key={c.id ?? `${c.waypointId}-${c.occurredAt}`}
                        photos={c.photos}
                        caption={`Check-in: ${c.label}`}
                        takenAt={c.occurredAt}
                        place={c.label}
                      />
                    ))}
                  </li>
                );
              })}
            </ol>
          </section>
          <section className="drv-card drv-reported-list" aria-labelledby="drv-hi-title">
            <h3 id="drv-hi-title" className="drv-card-title">Sự cố của chuyến</h3>
            {incidentError ? <Button size="small" onClick={() => void loadIncidents()}>Thử lại</Button>
              : incidents === null ? <p className="drv-muted">Đang tải…</p>
              : incidents.length === 0 ? <p className="drv-muted">Chuyến này không có sự cố.</p>
              : (
                <ul>
                  {incidents.map(item => (
                    <IncidentListItem key={item.id} item={item} />
                  ))}
                </ul>
              )}
          </section>
        </div>
      </div>
      {extra}
    </>
  );
}
