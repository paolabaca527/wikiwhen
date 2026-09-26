import { useMemo } from 'react';
import type { EventsDataset, HistoricalEvent } from '../types';
import { formatYear } from '../lib/timescale';

interface Props {
  dataset: EventsDataset;
  onTravel: (event: HistoricalEvent) => void;
  onClose: () => void;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Events sharing today's month and day, across all of recorded history. */
export function OnThisDay({ dataset, onTravel, onClose }: Props) {
  const today = new Date();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');

  const events = useMemo(() => {
    const suffix = `-${mm}-${dd}`;
    return dataset.events
      .filter((ev) => ev.date.endsWith(suffix))
      .sort((a, b) => b.sitelinks - a.sitelinks)
      .slice(0, 40)
      .sort((a, b) => a.year - b.year);
  }, [dataset, mm, dd]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <article className="era-detail" onClick={(e) => e.stopPropagation()}>
        <button className="sheet-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <header className="era-detail-header">
          <span className="era-card-range">On this day</span>
          <h2>
            {MONTHS[today.getMonth()]} {today.getDate()} through history
          </h2>
          <p className="era-detail-blurb">
            {events.length === 0
              ? 'Nothing in the dataset is dated to today — try another day.'
              : `${events.length} events share today's date. Pick one to travel there.`}
          </p>
        </header>
        <ul className="otd-list">
          {events.map((ev) => (
            <li key={ev.id}>
              <button onClick={() => onTravel(ev)}>
                <span className="otd-year">{formatYear(ev.year)}</span>
                <span className="otd-body">
                  <span className="otd-label">{ev.label}</span>
                  {ev.desc && <span className="otd-desc">{ev.desc}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </article>
    </div>
  );
}
