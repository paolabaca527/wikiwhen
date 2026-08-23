import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Era, EventsDataset, HistoricalEvent, WikiSummary } from './types';
import { ERAS } from './data/eras';
import {
  EventIndex,
  MAX_YEAR,
  MIN_YEAR,
  bucketFor,
  buildTimescale,
} from './lib/timescale';
import { TimeSlider } from './components/TimeSlider';
import { YearView } from './components/YearView';
import { RecommendedRail } from './components/RecommendedRail';
import { EraDetail } from './components/EraDetail';
import { DetailSheet } from './components/DetailSheet';
import { MapView, type MapFocus } from './components/MapView';

/** Background hue drifts as you travel: ancient ambers → medieval indigos → modern cyans. */
function hueFor(pos: number): number {
  const stops: Array<[number, number]> = [
    [0, 38],
    [0.35, 275],
    [0.7, 225],
    [1, 192],
  ];
  for (let i = 1; i < stops.length; i++) {
    const [p1, h1] = stops[i];
    if (pos <= p1) {
      const [p0, h0] = stops[i - 1];
      return h0 + ((pos - p0) / (p1 - p0)) * (h1 - h0);
    }
  }
  return 192;
}

const START_YEAR = 1969;

export default function App() {
  const [dataset, setDataset] = useState<EventsDataset | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [pos, setPos] = useState(0.5);
  const [playing, setPlaying] = useState(false);
  const [selectedEra, setSelectedEra] = useState<Era | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<{
    event: HistoricalEvent;
    summary: WikiSummary | null;
  } | null>(null);
  const [mapFocus, setMapFocus] = useState<MapFocus | null>(null);
  const animRef = useRef<number | null>(null);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/events.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: EventsDataset) => setDataset(json))
      .catch(() => setLoadError(true));
  }, []);

  const index = useMemo(() => (dataset ? new EventIndex(dataset.events) : null), [dataset]);
  const timescale = useMemo(
    () => (index ? buildTimescale(index.countForYear) : null),
    [index]
  );

  // Land on the starting year once the timescale exists
  useEffect(() => {
    if (timescale) setPos(timescale.yearToPos(START_YEAR));
  }, [timescale]);

  const year = timescale ? timescale.posToYear(pos) : START_YEAR;

  const bucket = useMemo(
    () => (index ? bucketFor(year, index.countInRange) : null),
    [index, year]
  );
  const bucketEvents = useMemo(
    () => (index && bucket ? index.inRange(bucket.start, bucket.end, 60) : []),
    [index, bucket]
  );
  const mapEvents = useMemo(
    () => bucketEvents.filter((ev) => ev.lon !== undefined),
    [bucketEvents]
  );
  // Comma syntax: MapLibre's color parser rejects space-separated hsl()
  const accent = `hsl(${hueFor(pos).toFixed(1)}, 75%, 65%)`;

  // Narrowest era containing the current year, for the chip above the slider
  const currentEra = useMemo(() => {
    let best: Era | null = null;
    for (const era of ERAS) {
      if (year >= era.from && year <= era.to) {
        if (!best || era.to - era.from < best.to - best.from) best = era;
      }
    }
    return best;
  }, [year]);

  useEffect(() => {
    document.documentElement.style.setProperty('--voyage-hue', hueFor(pos).toFixed(1));
  }, [pos]);

  const stopAnimation = useCallback(() => {
    if (animRef.current !== null) {
      cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }
  }, []);

  const animateToYear = useCallback(
    (targetYear: number) => {
      if (!timescale) return;
      stopAnimation();
      setPlaying(false);
      const target = timescale.yearToPos(Math.min(MAX_YEAR, Math.max(MIN_YEAR, targetYear)));
      const t0 = performance.now();
      const duration = 900;
      setPos((current) => {
        const from = current;
        const tick = (t: number) => {
          const raw = Math.min(1, (t - t0) / duration);
          const eased = raw < 0.5 ? 4 * raw ** 3 : 1 - (-2 * raw + 2) ** 3 / 2;
          setPos(from + (target - from) * eased);
          if (raw < 1) animRef.current = requestAnimationFrame(tick);
          else animRef.current = null;
        };
        animRef.current = requestAnimationFrame(tick);
        return current;
      });
    },
    [timescale, stopAnimation]
  );

  const handleScrub = useCallback(
    (p: number) => {
      stopAnimation();
      setPlaying(false);
      setPos(p);
    },
    [stopAnimation]
  );

  const step = useCallback(
    (direction: -1 | 1) => {
      if (!bucket) return;
      const target = direction === 1 ? bucket.end + 1 : bucket.start - 1;
      animateToYear(target);
    },
    [bucket, animateToYear]
  );

  // Auto-play: drift forward through time
  useEffect(() => {
    if (!playing) return;
    const interval = setInterval(() => {
      setPos((p) => {
        const next = p + 0.0006;
        if (next >= 1) {
          setPlaying(false);
          return 1;
        }
        return next;
      });
    }, 60);
    return () => clearInterval(interval);
  }, [playing]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (selectedEvent || selectedEra) return;
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, selectedEvent, selectedEra]);

  const openEvent = useCallback((event: HistoricalEvent, summary: WikiSummary | null) => {
    setSelectedEvent({ event, summary });
  }, []);

  const selectEra = useCallback(
    (era: Era) => {
      setSelectedEra(era);
      animateToYear(Math.round((era.from + era.to) / 2));
      // Fly the globe to where the era's top events cluster (10th–90th
      // percentile box, so one far-flung event can't blow up the view)
      if (index) {
        const located = index
          .inRange(era.from, era.to, 60)
          .filter((ev) => ev.lon !== undefined);
        if (located.length >= 2) {
          const lons = located.map((ev) => ev.lon!).sort((a, b) => a - b);
          const lats = located.map((ev) => ev.lat!).sort((a, b) => a - b);
          const lo = (arr: number[]) => arr[Math.floor(arr.length * 0.1)];
          const hi = (arr: number[]) => arr[Math.ceil(arr.length * 0.9) - 1];
          setMapFocus({
            bounds: [
              [lo(lons), lo(lats)],
              [hi(lons), hi(lats)],
            ],
            key: Date.now(),
          });
        }
      }
    },
    [animateToYear, index]
  );

  if (loadError) {
    return (
      <div className="app-message">
        <h1>TimeVoyage</h1>
        <p>
          Could not load the events dataset. Generate it first with{' '}
          <code>npm run fetch-data</code>, then reload.
        </p>
      </div>
    );
  }

  if (!dataset || !index || !timescale || !bucket) {
    return (
      <div className="app-message">
        <h1>TimeVoyage</h1>
        <p>Preparing the timeline…</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1 className="app-logo">TimeVoyage</h1>
        <p className="app-tagline">
          Scrub through {new Intl.NumberFormat().format(dataset.count)} events across all of
          recorded history
        </p>
      </header>

      <RecommendedRail activeEraId={selectedEra?.id ?? currentEra?.id ?? null} onSelectEra={selectEra} />

      <div className="stage">
        <MapView
          events={mapEvents}
          accent={accent}
          focus={mapFocus}
          onOpenEvent={(ev) => openEvent(ev, null)}
        />
        <aside className="side-panel">
          <YearView bucket={bucket} events={bucketEvents} onOpenEvent={openEvent} />
        </aside>
      </div>

      <TimeSlider
        pos={pos}
        year={year}
        eraName={currentEra?.name ?? null}
        playing={playing}
        timescale={timescale}
        onScrub={handleScrub}
        onTogglePlay={() => setPlaying((p) => !p)}
        onStep={step}
      />

      {selectedEra && (
        <EraDetail
          era={selectedEra}
          index={index}
          onOpenEvent={openEvent}
          onTravelTo={(y) => {
            setSelectedEra(null);
            animateToYear(y);
          }}
          onClose={() => setSelectedEra(null)}
        />
      )}

      {selectedEvent && (
        <DetailSheet
          event={selectedEvent.event}
          initialSummary={selectedEvent.summary}
          onClose={() => setSelectedEvent(null)}
        />
      )}
    </div>
  );
}
