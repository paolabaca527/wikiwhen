import type { CategoryId } from './data/categories';

export interface HistoricalEvent {
  id: string;
  label: string;
  desc: string;
  /** Astronomical year: 0 = 1 BCE, -43 = 44 BCE */
  year: number;
  /** Raw RDF date, e.g. "-0043-03-15" or "1969-07-20" */
  date: string;
  /**
   * "point" = happened on this date (P585); "start" = began on this date
   * (P580); "since" = a place/institution founded on this date (P571) that
   * existed through the viewed time window
   */
  dateType: 'point' | 'start' | 'since' | 'unknown';
  sitelinks: number;
  /** English Wikipedia article title */
  title: string;
  lon?: number;
  lat?: number;
  /** Coarse bucket for filtering and pin colour. */
  cat?: CategoryId;
}

export interface EventsDataset {
  generatedAt: string;
  count: number;
  events: HistoricalEvent[];
}

export interface WikiSummary {
  extract: string;
  thumbnail?: string;
  image?: string;
  url: string;
}

export interface Era {
  id: string;
  name: string;
  blurb: string;
  /** Astronomical years */
  from: number;
  to: number;
  /** Wikipedia article whose image is used as the era card hero */
  heroTitle: string;
  hue: number;
}
