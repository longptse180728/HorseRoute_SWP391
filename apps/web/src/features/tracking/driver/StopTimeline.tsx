import { CheckIcon, PauseIcon, TruckIcon } from '../../../components/ui/icons';
import type { ILegTracking, ILogAttachment, ITripMapStop } from '@my-project/shared';
import CheckinPhotoStrip from '../CheckinPhotoStrip';
import { tripStops, viaKey } from './driver-ui';

const time = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });

function stopEvidence(stopKey: string, legs: ILegTracking[], mapStops?: ITripMapStop[]): { photos?: ILogAttachment[]; takenAt?: string | null } {
  if (!legs.length) return {};
  if (stopKey === 'start') {
    const dep = legs[0].milestones.find(m => m.milestoneType === 'DEPARTED');
    return { photos: dep?.photos, takenAt: dep?.occurredAt };
  }
  if (legs.length === 1 && (mapStops?.length ?? 0) > 2 && mapStops) {
    const last = mapStops.length - 1;
    for (let i = 1; i < last; i++) {
      if (viaKey(mapStops[i], i) === stopKey) {
        const wp = (legs[0].waypointCheckins ?? []).find(c => c.waypointId === mapStops[i].locationId);
        return { photos: wp?.photos, takenAt: wp?.occurredAt };
      }
    }
    if (stopKey === legs[0].id) {
      const del = legs[0].milestones.find(m => m.milestoneType === 'DELIVERED');
      return { photos: del?.photos, takenAt: del?.occurredAt };
    }
    return {};
  }
  const index = legs.findIndex(l => l.id === stopKey);
  if (index < 0) return {};
  const leg = legs[index];
  const isLast = index === legs.length - 1;
  const milestone = isLast
    ? leg.milestones.find(m => m.milestoneType === 'DELIVERED')
    : leg.toLocationType === 'BORDER'
      ? leg.milestones.find(m => m.milestoneType === 'CUSTOMS_CLEARED') ?? leg.milestones.find(m => m.milestoneType === 'ARRIVED_AT_STOP')
    : leg.toLocationType === 'REST_STOP'
      ? leg.milestones.find(m => m.milestoneType === 'ARRIVED_AT_STOP')
      : undefined;
  return { photos: milestone?.photos, takenAt: milestone?.occurredAt };
}

/**
 * Thẻ "Các chặng": các điểm dừng theo thứ tự, giờ dự kiến và 3 trạng thái
 * ✓ đã qua · 🚚 đang tới (điểm đến của chặng đang chạy) · ⏸ đang dừng (xe đứng tại điểm này) · → kế tiếp (khi đang dừng) · ○ chưa tới.
 * Các trạng thái chạy/dừng chỉ có khi `running` (chuyến IN_TRANSIT).
 */
export default function StopTimeline({ legs, horseCount, running = false, mapStops, visited }: { legs: ILegTracking[]; horseCount: number; running?: boolean; mapStops?: ITripMapStop[]; visited?: Record<string, string> }) {
  const stops = tripStops(legs, horseCount, running, mapStops, visited);
  return (
    <section className="drv-card drv-stops" aria-labelledby="drv-stops-title">
      <h3 id="drv-stops-title" className="drv-card-title">Các chặng</h3>
      {stops.length === 0 ? <p className="drv-muted">Kế hoạch chuyến chưa có chặng.</p> : (
        <ol>
          {stops.map(stop => {
            const evidence = stopEvidence(stop.key, legs, mapStops);
            return (
              <li key={stop.key} className={stop.stopped ? 'is-stopped' : stop.reached ? 'is-reached' : stop.current ? 'is-current' : stop.next ? 'is-next' : undefined} aria-current={stop.current || stop.next ? 'step' : undefined}>
                <span className="drv-stop-mark" aria-label={stop.stopped ? 'Đang dừng' : stop.reached ? 'Đã tới' : stop.current ? 'Đang tới' : stop.next ? 'Kế tiếp' : 'Chưa tới'}>
                  {stop.stopped ? <PauseIcon /> : stop.reached ? <CheckIcon /> : stop.current ? <TruckIcon /> : null}
                </span>
                <span className="drv-stop-text">
                  <strong>{stop.name}</strong>
                  <small>{stop.note}</small>
                  <CheckinPhotoStrip photos={evidence.photos} caption={stop.name} takenAt={evidence.takenAt} place={stop.name} />
                </span>
                {stop.plannedAt && (
                  <time dateTime={stop.plannedAt}>
                    {time.format(new Date(stop.plannedAt))}{stop.dayOffset > 0 && ` +${stop.dayOffset}`}
                  </time>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
