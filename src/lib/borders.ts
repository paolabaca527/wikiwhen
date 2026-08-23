import type { FeatureCollection } from 'geojson';

/**
 * Historical political borders from the open historical-basemaps project
 * (github.com/aourednik/historical-basemaps): world snapshots for ~50
 * moments in history, fetched on demand (~1MB each) and cached in memory.
 * Borders are scholarly approximations — zones of influence more than
 * treaty lines, especially in antiquity.
 */

const BASE_URL = 'https://raw.githubusercontent.com/aourednik/historical-basemaps/master/geojson';

/** [astronomical year, filename]. BC year N = astronomical 1 - N. */
const SNAPSHOTS: Array<[number, string]> = [
  [-4999, 'world_bc5000.geojson'],
  [-3999, 'world_bc4000.geojson'],
  [-2999, 'world_bc3000.geojson'],
  [-1999, 'world_bc2000.geojson'],
  [-1499, 'world_bc1500.geojson'],
  [-999, 'world_bc1000.geojson'],
  [-699, 'world_bc700.geojson'],
  [-499, 'world_bc500.geojson'],
  [-399, 'world_bc400.geojson'],
  [-322, 'world_bc323.geojson'],
  [-299, 'world_bc300.geojson'],
  [-199, 'world_bc200.geojson'],
  [-99, 'world_bc100.geojson'],
  [0, 'world_bc1.geojson'],
  [100, 'world_100.geojson'],
  [200, 'world_200.geojson'],
  [300, 'world_300.geojson'],
  [400, 'world_400.geojson'],
  [500, 'world_500.geojson'],
  [600, 'world_600.geojson'],
  [700, 'world_700.geojson'],
  [800, 'world_800.geojson'],
  [900, 'world_900.geojson'],
  [1000, 'world_1000.geojson'],
  [1100, 'world_1100.geojson'],
  [1200, 'world_1200.geojson'],
  [1279, 'world_1279.geojson'],
  [1300, 'world_1300.geojson'],
  [1400, 'world_1400.geojson'],
  [1492, 'world_1492.geojson'],
  [1500, 'world_1500.geojson'],
  [1530, 'world_1530.geojson'],
  [1600, 'world_1600.geojson'],
  [1650, 'world_1650.geojson'],
  [1700, 'world_1700.geojson'],
  [1715, 'world_1715.geojson'],
  [1783, 'world_1783.geojson'],
  [1800, 'world_1800.geojson'],
  [1815, 'world_1815.geojson'],
  [1880, 'world_1880.geojson'],
  [1900, 'world_1900.geojson'],
  [1914, 'world_1914.geojson'],
  [1920, 'world_1920.geojson'],
  [1930, 'world_1930.geojson'],
  [1938, 'world_1938.geojson'],
  [1945, 'world_1945.geojson'],
  [1960, 'world_1960.geojson'],
  [1994, 'world_1994.geojson'],
  [2000, 'world_2000.geojson'],
  [2010, 'world_2010.geojson'],
];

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
