import type { PublicJourneyTimelineData } from '@my-project/shared';
import JourneyEventList from './JourneyEventList';
import { publicJourneyEvents } from './public-journey-adapter';
import type { JourneyLanguage } from './journey.types';
import PublicCheckinPhotoStrip from './PublicCheckinPhotoStrip';
import './journey-public.css';

export default function PublicJourneyTimeline({ timeline, language = 'vi' }: {
  timeline: PublicJourneyTimelineData; language?: JourneyLanguage;
}) {
  const events = publicJourneyEvents(timeline, language);
  const locale = language === 'vi' ? 'vi-VN' : 'en-GB';
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const hour = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const vi = language === 'vi';
  const times = [
    [vi ? 'Khởi hành dự kiến' : 'Planned departure', timeline.plannedDepartureAt],
    [vi ? 'Khởi hành thực tế' : 'Actual departure', timeline.actualDepartureAt],
    [vi ? 'Đến dự kiến' : 'Planned arrival', timeline.plannedArrivalAt],
    [vi ? 'Đến thực tế' : 'Actual arrival', timeline.actualArrivalAt],
    [vi ? 'Đã giao' : 'Delivered', timeline.deliveredAt],
  ].filter((entry): entry is [string, string] => typeof entry[1] === 'string' && Number.isFinite(Date.parse(entry[1])));
  return (
    <section className="journey-public-timeline" aria-label={vi ? 'Lịch sử hành trình' : 'Journey history'}>
      <h2>{vi ? 'Lịch sử hành trình' : 'Journey history'}</h2>
      {times.length > 0 && <dl className="journey-times">{times.map(([label, at]) => (
        <div key={label}><dt>{label}</dt><dd><time dateTime={at}>{day.format(new Date(at))} · {hour.format(new Date(at))}</time></dd></div>
      ))}</dl>}
      {events.length === 0 ? <p>{vi ? 'Chưa có mốc hành trình được phép công bố.' : 'No publicly shareable journey events are available.'}</p> : (
        <JourneyEventList events={events} className="journey-events"
          whenLabel={at => ({ day: day.format(new Date(at)), time: hour.format(new Date(at)) })}
          renderExtra={event => {
            const item = events.find(entry => entry.key === event.key);
            return item?.photos?.length
              ? <PublicCheckinPhotoStrip photos={item.photos} caption={item.title} language={language} />
              : null;
          }} />
      )}
      {timeline.eventsTruncated && <p role="note">{vi ? 'Danh sách chỉ hiển thị các mốc gần nhất.' : 'Only the most recent events are shown.'}</p>}
    </section>
  );
}
