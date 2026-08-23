import type { HistoricalEvent, WikiSummary } from '../types';
import type { Bucket } from '../lib/timescale';
import { formatYear } from '../lib/timescale';
import { EventCard } from './EventCard';

interface Props {
  bucket: Bucket;
  events: HistoricalEvent[];
  /** Extra note when the list is filtered to the map viewport. */
  areaNote?: string | null;
  onOpenEvent: (event: HistoricalEvent, summary: WikiSummary | null) => void;
}

export function YearView({ bucket, events, areaNote, onOpenEvent }: Props) {
  const rangeNote =
    bucket.gran === 1
      ? null
      : `${formatYear(bucket.start)} – ${formatYear(bucket.end)}`;

  return (
    <section className="year-view">
      <header className="year-view-header">
        <h2>{bucket.label}</h2>
        <p className="year-view-sub">
          {rangeNote && <span>{rangeNote} · </span>}
          {events.length === 0
            ? 'The record is quiet here — travel on.'
            : `${events.length} recorded ${events.length === 1 ? 'event' : 'events'}`}
          {areaNote && events.length > 0 && <span> {areaNote}</span>}
        </p>
      </header>
      <div className="event-grid">
        {events.map((ev) => (
          <EventCard key={ev.id} event={ev} showYear={bucket.gran !== 1} onOpen={onOpenEvent} />
        ))}
      </div>
    </section>
  );
}
