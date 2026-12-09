import type { JourneyEvent, JourneyTimeLabel } from './journey.types';

/** Actor adapters own event semantics/time formatting; React text escapes every label. */
export default function JourneyEventList({ events, whenLabel, className = 'trk-events' }: {
  events: JourneyEvent[]; whenLabel: (at: string) => JourneyTimeLabel; className?: string;
}) {
  return (
    <ol className={className}>
      {events.map((event, index) => {
        const when = whenLabel(event.at);
        return (
          <li key={event.key} className={index === 0 ? 'is-latest' : undefined}>
            <time dateTime={event.at}><span>{when.day}</span><span>{when.time}</span></time>
            <span className="trk-event-dot" aria-hidden="true" />
            <div><strong>{event.title}</strong>{event.detail && <p>{event.detail}</p>}</div>
          </li>
        );
      })}
    </ol>
  );
}
