import type { GranularityMode } from './timescale';

/**
 * The journey lives in the URL hash: `#y=-43&g=auto&m=4.2/41.89/12.49`
 * (year, granularity, then zoom/lat/lon in the usual map-hash order).
 *
 * A hash rather than a query string, because GitHub Pages serves the app from
 * a subpath and a hash never reaches the server — no routing, no 404s.
 */

export interface UrlState {
  year?: number;
  gran?: GranularityMode;
  zoom?: number;
  lat?: number;
  lon?: number;
}

function parseGran(raw: string | undefined): GranularityMode | undefined {
  if (raw === 'auto') return 'auto';
  if (raw === '1' || raw === '10' || raw === '100') return Number(raw) as 1 | 10 | 100;
  return undefined;
}

export function readUrlState(): UrlState {
  const hash = location.hash.replace(/^#/, '');
  if (!hash) return {};
  const params = new URLSearchParams(hash);
  const state: UrlState = {};

  const year = Number(params.get('y'));
  if (params.has('y') && Number.isFinite(year)) state.year = Math.round(year);

  const gran = parseGran(params.get('g') ?? undefined);
  if (gran !== undefined) state.gran = gran;

  const m = params.get('m');
  if (m) {
    const [zoom, lat, lon] = m.split('/').map(Number);
    if ([zoom, lat, lon].every(Number.isFinite)) {
      state.zoom = zoom;
      state.lat = lat;
      state.lon = lon;
    }
  }
  return state;
}

export function buildHash(state: UrlState): string {
  // Assembled by hand rather than with URLSearchParams, which would escape the
  // slashes in `m` into %2F and make a shared link look like line noise.
  const parts: string[] = [];
  if (state.year !== undefined) parts.push(`y=${state.year}`);
  if (state.gran !== undefined) parts.push(`g=${state.gran}`);
  if (state.zoom !== undefined && state.lat !== undefined && state.lon !== undefined) {
    parts.push(`m=${state.zoom.toFixed(2)}/${state.lat.toFixed(4)}/${state.lon.toFixed(4)}`);
  }
  return `#${parts.join('&')}`;
}

/**
 * `push` adds a history entry so Back rewinds the journey — used for
 * deliberate jumps (search, era, surprise). Scrubbing replaces instead, so
 * dragging the slider doesn't bury the Back button in hundreds of steps.
 */
export function writeUrlState(state: UrlState, push = false): void {
  const hash = buildHash(state);
  if (hash === location.hash) return;
  const url = `${location.pathname}${location.search}${hash}`;
  if (push) history.pushState(null, '', url);
  else history.replaceState(null, '', url);
}
