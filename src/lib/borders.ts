import type { FeatureCollection } from 'geojson';
import snapshotList from '../data/borderSnapshots.json';

/**
 * Historical political borders from the open historical-basemaps project
 * (github.com/aourednik/historical-basemaps): world snapshots for ~50
 * moments in history, fetched on demand (~1MB each) and cached in memory.
 * Borders are scholarly approximations — zones of influence more than
 * treaty lines, especially in antiquity.
 */

// Self-hosted copies downloaded by scripts/fetch-borders.mjs (falls back
// to nothing gracefully if a file is missing).
const BASE_URL = `${import.meta.env.BASE_URL}data/borders`;

/** [astronomical year, filename]. BC year N = astronomical 1 - N. */
const SNAPSHOTS = snapshotList as Array<[number, string]>;

export function nearestSnapshotYear(year: number): number {
  let best = SNAPSHOTS[0];
  for (const snap of SNAPSHOTS) {
    if (Math.abs(snap[0] - year) < Math.abs(best[0] - year)) best = snap;
  }
  return best[0];
}

/** Deterministic pastel fill per polity name, so empires keep their color across snapshots. */
function fillFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  const hue = ((h % 360) + 360) % 360;
  return `hsl(${hue}, 45%, 82%)`;
}

const cache = new Map<number, Promise<FeatureCollection | null>>();

/** Fetch the border snapshot nearest to `year`. Returns null on failure. */
export function fetchBorders(year: number): { snapshotYear: number; data: Promise<FeatureCollection | null> } {
  const snapshotYear = nearestSnapshotYear(year);
  let promise = cache.get(snapshotYear);
  if (!promise) {
    const file = SNAPSHOTS.find(([y]) => y === snapshotYear)![1];
    promise = (async () => {
      try {
        const res = await fetch(`${BASE_URL}/${file}`, { signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const fc = (await res.json()) as FeatureCollection;
        for (const f of fc.features) {
          const props = (f.properties ?? {}) as Record<string, unknown>;
          const name = typeof props.NAME === 'string' ? props.NAME : '';
          props.fill = name ? fillFor(name) : 'hsl(0, 0%, 88%)';
          f.properties = props;
        }
        return fc;
      } catch {
        cache.delete(snapshotYear);
        return null;
      }
    })();
    cache.set(snapshotYear, promise);
  }
  return { snapshotYear, data: promise };
}
