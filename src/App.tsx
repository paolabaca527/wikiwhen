import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Era, EventsDataset, HistoricalEvent, WikiSummary } from './types';
import { ERAS } from './data/eras';
import {
  EventIndex,
  MAX_YEAR,
  MIN_YEAR,
  bucketFor,
  buildTimescale,
  type GranularityMode,
} from './lib/timescale';
import { TimeSlider } from './components/TimeSlider';
import { YearView } from './components/YearView';
import { RecommendedRail } from './components/RecommendedRail';
import { EraDetail } from './components/EraDetail';
import { DetailSheet } from './components/DetailSheet';
import type { FeatureCollection } from 'geojson';
import { MapView, type MapFocus, type MapViewport } from './components/MapView';
import { fetchAreaEvents, fetchAreaPlaces } from './lib/wikidata';
import { fetchBorders } from './lib/borders';

/** Zoom level past which we live-query Wikidata for locally notable events. */
const LOCAL_ZOOM = 4.5;
/** Zoom level past which "Search this area" covers a sensible-sized box. */
const SEARCH_ZOOM = 3;

const START_YEAR = 1969;

/** Wikipedia link blue, used for map markers and accents. */
const ACCENT = '#3366cc';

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
  const [showRail, setShowRail] = useState(false);
  const [granMode, setGranMode] = useState<GranularityMode>('auto');
  const [view, setView] = useState<MapViewport | null>(null);
  const [areaEvents, setAreaEvents] = useState<HistoricalEvent[]>([]);
  const [areaBusy, setAreaBusy] = useState(false);
  const areaSeqRef = useRef(0);
  const [borders, setBorders] = useState<FeatureCollection | null>(null);
  const borderSnapshotRef = useRef<number | null>(null);
  const [areaPlaces, setAreaPlaces] = useState<HistoricalEvent[]>([]);
  const [placesBusy, setPlacesBusy] = useState(false);
  const placesSeqRef = useRef(0);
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
    () => (index ? bucketFor(year, index.countInRange, granMode) : null),
    [index, year, granMode]
  );
  const bucketEvents = useMemo(
    () => (index && bucket ? index.inRange(bucket.start, bucket.end, 60) : []),
    [index, bucket]
  );
  // Load the historical border snapshot nearest the current year. The ref
  // tracks the latest wanted snapshot; every fetch (cached, so cheap) applies
  // only if it is still the wanted one. On failure the previous borders stay.
  useEffect(() => {
    const { snapshotYear, data } = fetchBorders(year);
    borderSnapshotRef.current = snapshotYear;
    data.then((fc) => {
      if (fc && borderSnapshotRef.current === snapshotYear) setBorders(fc);
    });
  }, [year]);

  // Zoomed in: live-query Wikidata for everything that happened in view,
  // including events far below the baseline dataset's importance cut
  useEffect(() => {
    if (!view || !bucket || view.zoom < LOCAL_ZOOM) {
      setAreaEvents([]);
      setAreaBusy(false);
      return;
    }
    const seq = ++areaSeqRef.current;
    setAreaBusy(true);
    const timer = setTimeout(async () => {
      const events = await fetchAreaEvents({
        west: view.west,
        south: view.south,
        east: view.east,
        north: view.north,
        startYear: bucket.start,
        endYear: bucket.end,
      });
      if (areaSeqRef.current === seq) {
        setAreaEvents(events);
        setAreaBusy(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [view, bucket]);

  // "Search this area" results are tied to the time window — drop them when
  // the bucket changes so 100 CE places don't linger into 1969
  useEffect(() => {
    setAreaPlaces([]);
    setPlacesBusy(false);
    placesSeqRef.current++;
  }, [bucket?.start, bucket?.end]);

  const searchArea = useCallback(() => {
    if (!view || !bucket) return;
    const seq = ++placesSeqRef.current;
    setPlacesBusy(true);
    fetchAreaPlaces({
      west: view.west,
      south: view.south,
      east: view.east,
      north: view.north,
      startYear: bucket.start,
      endYear: bucket.end,
    }).then((places) => {
      if (placesSeqRef.current === seq) {
        // Merge with previous searches so panning + re-searching accumulates
        setAreaPlaces((prev) => {
          const byId = new Map(prev.map((p) => [p.id, p]));
          for (const p of places) if (!byId.has(p.id)) byId.set(p.id, p);
          return [...byId.values()];
        });
        setPlacesBusy(false);
      }
    });
  }, [view, bucket]);

  const mapEvents = useMemo(() => {
    const located = bucketEvents.filter((ev) => ev.lon !== undefined);
    if (areaEvents.length === 0 && areaPlaces.length === 0) return located;
    const byId = new Map(located.map((ev) => [ev.id, ev]));
    for (const ev of areaEvents) if (!byId.has(ev.id)) byId.set(ev.id, ev);
    for (const ev of areaPlaces) if (!byId.has(ev.id)) byId.set(ev.id, ev);
    return [...byId.values()].sort((a, b) => b.sitelinks - a.sitelinks);
  }, [bucketEvents, areaEvents, areaPlaces]);

  // When zoomed in, the side list shows what's in view instead of the world
  const zoomedIn = view !== null && view.zoom >= LOCAL_ZOOM;
  const listEvents = useMemo(() => {
    if (!zoomedIn || !view) return bucketEvents;
    const norm = (x: number) => ((x % 360) + 540) % 360 - 180;
    const w = norm(view.west);
    const e = norm(view.east);
    const wide = view.east - view.west >= 360;
    const inView = (ev: HistoricalEvent) => {
      if (ev.lon === undefined || ev.lat === undefined) return false;
      if (ev.lat < view.south || ev.lat > view.north) return false;
      if (wide) return true;
      const l = norm(ev.lon);
      return w <= e ? l >= w && l <= e : l >= w || l <= e;
    };
    return mapEvents.filter(inView);
  }, [zoomedIn, view, bucketEvents, mapEvents]);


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
        <h1>WikiWhen</h1>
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
        <h1>WikiWhen</h1>
        <p>Preparing the timeline…</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1 className="app-logo">WikiWhen</h1>
        <p className="app-tagline">
          {new Intl.NumberFormat().format(dataset.count)} events across recorded history ·
          unofficial, powered by{' '}
          <a href="https://www.wikidata.org" target="_blank" rel="noopener noreferrer">
            Wikidata
          </a>{' '}
          &amp;{' '}
          <a href="https://en.wikipedia.org" target="_blank" rel="noopener noreferrer">
            Wikipedia
          </a>
        </p>
        <button className="rail-toggle" onClick={() => setShowRail((s) => !s)}>
          Recommended voyages {showRail ? '▴' : '▾'}
        </button>
      </header>

      {showRail && (
        <RecommendedRail
          activeEraId={selectedEra?.id ?? currentEra?.id ?? null}
          onSelectEra={selectEra}
        />
      )}

      <div className="stage">
        <MapView
          events={mapEvents}
          accent={ACCENT}
          focus={mapFocus}
          busy={areaBusy}
          borders={borders}
          canSearch={view !== null && view.zoom >= SEARCH_ZOOM}
          searching={placesBusy}
          onSearchArea={searchArea}
          onOpenEvent={(ev) => openEvent(ev, null)}
          onViewChange={setView}
        />
        <aside className="side-panel">
          <YearView
            bucket={bucket}
            events={listEvents}
            areaNote={zoomedIn ? 'in the area you’re viewing' : null}
            onOpenEvent={openEvent}
          />
        </aside>
      </div>

      <TimeSlider
        pos={pos}
        year={year}
        eraName={currentEra?.name ?? null}
        playing={playing}
        timescale={timescale}
        granMode={granMode}
        onGranModeChange={setGranMode}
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
