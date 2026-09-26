import { useEffect, useRef, useState } from 'react';
import type { HistoricalEvent, WikiSummary } from '../types';
import { fetchSummary } from '../lib/wikipedia';
import { formatDayMonth, formatYear } from '../lib/timescale';

interface Props {
  event: HistoricalEvent;
  /** Show the year on the card (used when the bucket spans multiple years). */
  showYear: boolean;
  onOpen: (event: HistoricalEvent, summary: WikiSummary | null) => void;
}

export function EventCard({ event, showYear, onOpen }: Props) {
  const ref = useRef<HTMLButtonElement>(null);
  const [summary, setSummary] = useState<WikiSummary | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    fetchSummary(event.title).then((s) => {
      if (!cancelled) setSummary(s);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, event.title]);

  const dayMonth = formatDayMonth(event.date);
  const dateBits: string[] = [];
  if (event.dateType === 'unknown') dateBits.push('date unknown');
  else {
    if (showYear) dateBits.push(formatYear(event.year));
    if (dayMonth) dateBits.push(dayMonth);
  }
  const dateLabel = dateBits.join(' · ');

  return (
    <button ref={ref} className="event-card" onClick={() => onOpen(event, summary)}>
      <div className="event-card-media">
        {summary?.thumbnail ? (
          <img src={summary.thumbnail} alt="" loading="lazy" />
        ) : (
          <div className="event-card-placeholder" aria-hidden>
            {event.label.charAt(0)}
          </div>
        )}
      </div>
      <div className="event-card-body">
        <div className="event-card-meta">
          {dateLabel && <span className="event-card-date">{dateLabel}</span>}
          {event.dateType === 'start' && <span className="event-card-badge">begins</span>}
          {event.dateType === 'since' && <span className="event-card-badge">est.</span>}
          {event.dateType === 'unknown' && <span className="event-card-badge">place</span>}
        </div>
        <h3 className="event-card-title">{event.label}</h3>
        {event.desc && <p className="event-card-desc">{event.desc}</p>}
      </div>
    </button>
  );
}
