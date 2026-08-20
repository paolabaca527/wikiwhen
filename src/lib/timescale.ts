import type { HistoricalEvent } from '../types';

/** Astronomical year numbering throughout: 0 = 1 BCE, -43 = 44 BCE. */
export const MIN_YEAR = -3500;
export const MAX_YEAR = new Date().getFullYear();

/**
 * Fixed anchor curve for the non-linear slider: maps year -> position [0,1].
 * Blended with the dataset's event-density CDF so antiquity is compressed
 * but never degenerate.
 */
const ANCHORS: Array<[number, number]> = [
  [MIN_YEAR, 0],
  [-1000, 0.1],
  [0, 0.22],
  [1000, 0.34],
  [1500, 0.46],
  [1800, 0.6],
  [1900, 0.75],
  [MAX_YEAR, 1],
];

function anchorPos(year: number): number {
  for (let i = 1; i < ANCHORS.length; i++) {
    const [y1, p1] = ANCHORS[i];
    if (year <= y1) {
      const [y0, p0] = ANCHORS[i - 1];
      return p0 + ((year - y0) / (y1 - y0)) * (p1 - p0);
    }
  }
  return 1;
}

export interface Timescale {
  posToYear(pos: number): number;
  yearToPos(year: number): number;
  /** Normalized density (0-1) per year, for the sparkline behind the track. */
  densityAt(year: number): number;
}

export function buildTimescale(countForYear: (year: number) => number): Timescale {
  const n = MAX_YEAR - MIN_YEAR + 1;
  const w = new Float64Array(n);
  let maxW = 0;
  for (let i = 0; i < n; i++) {
    w[i] = Math.sqrt(countForYear(MIN_YEAR + i));
    if (w[i] > maxW) maxW = w[i];
  }
  let total = 0;
  const pos = new Float64Array(n);
  for (let i = 0; i < n; i++) total += w[i];
  let cum = 0;
  for (let i = 0; i < n; i++) {
    cum += w[i];
    const density = total > 0 ? cum / total : 0;
    pos[i] = 0.5 * anchorPos(MIN_YEAR + i) + 0.5 * density;
  }
  pos[0] = 0;
  for (let i = 1; i < n; i++) pos[i] = Math.max(pos[i], pos[i - 1] + 1e-7);
  const last = pos[n - 1];
  for (let i = 0; i < n; i++) pos[i] /= last;

  return {
    posToYear(p: number): number {
      const target = Math.min(1, Math.max(0, p));
      let lo = 0;
      let hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (pos[mid] < target) lo = mid + 1;
        else hi = mid;
      }
      if (lo > 0 && target - pos[lo - 1] < pos[lo] - target) lo--;
      return MIN_YEAR + lo;
    },
    yearToPos(year: number): number {
      const i = Math.min(n - 1, Math.max(0, year - MIN_YEAR));
      return pos[i];
    },
    densityAt(year: number): number {
      const i = year - MIN_YEAR;
      if (i < 0 || i >= n || maxW === 0) return 0;
      return w[i] / maxW;
    },
  };
}

/** "44 BCE", "1969" */
export function formatYear(year: number): string {
  return year <= 0 ? `${1 - year} BCE` : `${year}`;
}

export type Granularity = 1 | 10 | 100;

export interface Bucket {
  /** Astronomical year range, inclusive */
  start: number;
  end: number;
  gran: Granularity;
  label: string;
}

const MIN_BUCKET_EVENTS = 5;

/**
 * Adaptive bucketing: single year when dense enough, else decade, else century.
 */
export function bucketFor(year: number, countInRange: (a: number, b: number) => number): Bucket {
  if (countInRange(year, year) >= MIN_BUCKET_EVENTS) {
    return { start: year, end: year, gran: 1, label: formatYear(year) };
  }
  const d = Math.floor(year / 10) * 10;
  if (countInRange(d, d + 9) >= MIN_BUCKET_EVENTS) {
    return { start: d, end: d + 9, gran: 10, label: bucketLabel(d, 10) };
  }
  const c = Math.floor(year / 100) * 100;
  return { start: c, end: c + 99, gran: 100, label: bucketLabel(c, 100) };
}

function bucketLabel(start: number, gran: 10 | 100): string {
  if (start >= 1) return `The ${start}s`;
  if (start === 0 && gran === 100) return 'The 1st century';
  if (start === 0) return 'The year 1 BCE–9 CE';
  // BCE: label by the rounded human midpoint, e.g. "c. 2500 BCE"
  const mid = 1 - (start + gran / 2);
  const rounded = Math.round(mid / gran) * gran;
  return `c. ${rounded} BCE`;
}

/** "Mar 15" for dates more precise than Jan 1, else null. */
export function formatDayMonth(date: string): string | null {
  const m = date.match(/(\d{2})-(\d{2})$/);
  if (!m || (m[1] === '01' && m[2] === '01')) return null;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[parseInt(m[1], 10) - 1];
  return month ? `${month} ${parseInt(m[2], 10)}` : null;
}

/** Index events by astronomical year for fast range queries. */
export class EventIndex {
  private byYear = new Map<number, HistoricalEvent[]>();

  constructor(events: HistoricalEvent[]) {
    for (const ev of events) {
      let list = this.byYear.get(ev.year);
      if (!list) {
        list = [];
        this.byYear.set(ev.year, list);
      }
      list.push(ev);
    }
  }

  countForYear = (year: number): number => this.byYear.get(year)?.length ?? 0;

  countInRange = (a: number, b: number): number => {
    let n = 0;
    for (let y = a; y <= b; y++) n += this.countForYear(y);
    return n;
  };

  inRange(a: number, b: number, limit = Infinity): HistoricalEvent[] {
    const out: HistoricalEvent[] = [];
    for (let y = a; y <= b; y++) {
      const list = this.byYear.get(y);
      if (list) out.push(...list);
    }
    out.sort((x, y) => y.sitelinks - x.sitelinks);
    return out.length > limit ? out.slice(0, limit) : out;
  }
}
