import { useEffect, useState } from 'react';
import type { HistoricalEvent, WikiSummary } from '../types';
import { fetchSummary } from '../lib/wikipedia';
import { formatDayMonth, formatYear } from '../lib/timescale';

interface Props {
  event: HistoricalEvent;
  initialSummary: WikiSummary | null;
  onClose: () => void;
}

export function DetailSheet({ event, initialSummary, onClose }: Props) {
  const [summary, setSummary] = useState<WikiSummary | null>(initialSummary);

  useEffect(() => {
    let cancelled = false;
    if (!summary) {
      fetchSummary(event.title).then((s) => {
        if (!cancelled) setSummary(s);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [event.title, summary]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const dayMonth = formatDayMonth(event.date);
  const wikiUrl =
    summary?.url ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(event.title.replace(/ /g, '_'))}`;
  const image = summary?.image ?? summary?.thumbnail;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <article className="sheet" onClick={(e) => e.stopPropagation()}>
        <button className="sheet-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        {image && (
          <div className="sheet-media">
            <img src={image} alt={event.label} />
          </div>
        )}
        <div className="sheet-body">
          <div className="sheet-date">
            {event.dateType === 'unknown' ? (
              'Wikidata gives no date for this place'
            ) : (
              <>
                {event.dateType === 'start'
                  ? 'Began '
                  : event.dateType === 'since'
                    ? 'Established '
                    : ''}
                {dayMonth ? `${dayMonth}, ` : ''}
                {formatYear(event.year)}
              </>
            )}
          </div>
          <h2>{event.label}</h2>
          {event.desc && <p className="sheet-desc">{event.desc}</p>}
          <p className="sheet-extract">{summary ? summary.extract : 'Loading summary…'}</p>
          <a className="sheet-link" href={wikiUrl} target="_blank" rel="noopener noreferrer">
            Read on Wikipedia →
          </a>
        </div>
      </article>
    </div>
  );
}
