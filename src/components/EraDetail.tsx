import type { Era, HistoricalEvent, WikiSummary } from '../types';
import type { EventIndex } from '../lib/timescale';
import { formatYear } from '../lib/timescale';
import { EventCard } from './EventCard';

interface Props {
  era: Era;
  index: EventIndex;
  onOpenEvent: (event: HistoricalEvent, summary: WikiSummary | null) => void;
  onTravelTo: (year: number) => void;
  onClose: () => void;
}

export function EraDetail({ era, index, onOpenEvent, onTravelTo, onClose }: Props) {
  const top = index.inRange(era.from, era.to, 20);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <article className="era-detail" onClick={(e) => e.stopPropagation()}>
        <button className="sheet-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <header className="era-detail-header">
          <span className="era-card-range">
            {formatYear(era.from)} – {formatYear(era.to)}
          </span>
          <h2>Important events of the {era.name}</h2>
          <p className="era-detail-blurb">{era.blurb}</p>
        </header>
        <div className="event-grid">
          {top.map((ev) => (
            <div key={ev.id} className="era-event">
              <EventCard event={ev} showYear onOpen={onOpenEvent} />
              <button className="travel-btn" onClick={() => onTravelTo(ev.year)}>
                Travel to {formatYear(ev.year)} →
              </button>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}
