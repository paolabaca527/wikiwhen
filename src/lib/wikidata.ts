import type { HistoricalEvent } from '../types';
import { categorize, JUNK_CLASS_PATTERN } from '../data/categories';

/**
 * Live viewport queries against the QLever Wikidata mirror: when the user
 * zooms into an area, fetch ALL events there for the current time window —
 * including locally notable ones far below the baseline dataset's
 * importance cut.
 */

const ENDPOINT = 'https://qlever.dev/api/wikidata';

// Same exclusions as scripts/fetch-events.mjs
const EXCLUDED_CLASSES = [
  'Q3186692', 'Q577', 'Q39911', 'Q578', 'Q36507', 'Q18340514', 'Q29964144',
  'Q11424', 'Q482994', 'Q7366', 'Q47461344', 'Q7725634', 'Q47018478',
  'Q5398426', 'Q15416', 'Q581714', 'Q8142', 'Q1002697', 'Q11032', 'Q14350',
];

export interface AreaQuery {
  west: number;
  south: number;
  east: number;
  north: number;
  /** Astronomical years, inclusive */
  startYear: number;
  endYear: number;
}

function buildQuery({ west, south, east, north, startYear, endYear }: AreaQuery): string {
  const excluded = EXCLUDED_CLASSES.map((q) => `wd:${q}`).join(' ');
  // Boxes crossing the antimeridian (west > east) need an OR on longitude
  const lonFilter =
    west <= east
      ? `?lon > ${west} && ?lon < ${east}`
      : `(?lon > ${west} || ?lon < ${east})`;
  return `
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX schema: <http://schema.org/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT ?item ?label ?desc ?date ?dateType ?s ?title ?lat ?lon ?clsLabel WHERE {
  { ?item wdt:P585 ?date . BIND("point" AS ?dateType) }
  UNION
  { ?item wdt:P580 ?date . FILTER NOT EXISTS { ?item wdt:P585 [] } BIND("start" AS ?dateType) }
  FILTER(YEAR(?date) >= ${startYear} && YEAR(?date) <= ${endYear})
  ?item wdt:P625 ?coord .
  BIND(geof:latitude(?coord) AS ?lat)
  BIND(geof:longitude(?coord) AS ?lon)
  FILTER(?lat > ${south} && ?lat < ${north} && (${lonFilter}))
  ?item wikibase:sitelinks ?s .
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> ;
           schema:name ?title .
  ?item rdfs:label ?label . FILTER(LANG(?label) = "en")
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }
  OPTIONAL { ?item wdt:P31 ?cls . ?cls rdfs:label ?clsLabel . FILTER(LANG(?clsLabel) = "en") }
  MINUS { VALUES ?bad { ${excluded} } ?item wdt:P31 ?bad . }
}
ORDER BY DESC(?s)
LIMIT 300`;
}

function parseYear(dateStr: string): number | null {
  const m = dateStr.match(/^(-?\d+)-/);
  return m ? parseInt(m[1], 10) : null;
}

interface SparqlBinding {
  [key: string]: { value: string } | undefined;
}

function parseBindings(
  bindings: SparqlBinding[],
  fixedDateType?: HistoricalEvent['dateType'],
  /** Year to file undated results under, so they sit in the current window. */
  fallbackYear?: number
): HistoricalEvent[] {
  const byId = new Map<string, HistoricalEvent>();
  for (const b of bindings) {
    const id = b.item!.value.split('/').pop()!;
    const clsLabel = b.clsLabel?.value;
    if (clsLabel && JUNK_CLASS_PATTERN.test(clsLabel.toLowerCase())) continue;
    const existing = byId.get(id);
    if (existing) {
      // P31 repeats a row per class; a specific category beats "other"
      if (existing.cat === 'other') existing.cat = categorize(clsLabel);
      continue;
    }
    const year = b.date ? parseYear(b.date.value) : (fallbackYear ?? null);
    if (year === null) continue;
    byId.set(id, {
      id,
      label: b.label!.value,
      desc: (b.desc?.value ?? '').slice(0, 200),
      year,
      date: b.date ? b.date.value.slice(0, 10) : '',
      dateType: fixedDateType ?? (b.dateType!.value as HistoricalEvent['dateType']),
      sitelinks: parseInt(b.s!.value, 10),
      title: b.title!.value,
      cat: categorize(clsLabel),
      lon: Math.round(parseFloat(b.lon!.value) * 1e4) / 1e4,
      lat: Math.round(parseFloat(b.lat!.value) * 1e4) / 1e4,
    });
  }
  return [...byId.values()];
}

/**
 * "Search this area": places in the box that already existed during the time
 * window — founded (P571) by its end and not dissolved (P576) before its
 * start. This is what surfaces the Colosseum in 100 CE Rome or the Great
 * Pyramid at 2500 BCE Giza, Wikipedia-Places style.
 */
function buildPlacesQuery({ west, south, east, north, startYear, endYear }: AreaQuery): string {
  const excluded = EXCLUDED_CLASSES.map((q) => `wd:${q}`).join(' ');
  const lonFilter =
    west <= east
      ? `?lon > ${west} && ?lon < ${east}`
      : `(?lon > ${west} || ?lon < ${east})`;
  return `
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX schema: <http://schema.org/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT ?item ?label ?desc ?date ?s ?title ?lat ?lon ?clsLabel WHERE {
  ?item wdt:P625 ?coord .
  BIND(geof:latitude(?coord) AS ?lat)
  BIND(geof:longitude(?coord) AS ?lon)
  FILTER(?lat > ${south} && ?lat < ${north} && (${lonFilter}))
  # inception, else official opening, else start time — each fallback only
  # when the more specific property is absent, so an item yields one row
  {
    ?item wdt:P571 ?date .
  } UNION {
    ?item wdt:P1619 ?date . FILTER NOT EXISTS { ?item wdt:P571 [] }
  } UNION {
    ?item wdt:P580 ?date . FILTER NOT EXISTS { ?item wdt:P571 [] } FILTER NOT EXISTS { ?item wdt:P1619 [] }
  }
  FILTER(YEAR(?date) <= ${endYear})
  FILTER NOT EXISTS { ?item wdt:P576 ?dis . FILTER(YEAR(?dis) < ${startYear}) }
  ?item wikibase:sitelinks ?s .
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> ;
           schema:name ?title .
  ?item rdfs:label ?label . FILTER(LANG(?label) = "en")
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }
  OPTIONAL { ?item wdt:P31 ?cls . ?cls rdfs:label ?clsLabel . FILTER(LANG(?clsLabel) = "en") }
  MINUS { VALUES ?bad { ${excluded} } ?item wdt:P31 ?bad . }
}
ORDER BY DESC(?s)
LIMIT 600`;
}

/**
 * Geotagged articles carrying no date at all — about a third of what
 * Wikipedia's own Places layer shows. Opt-in, because we cannot know whether
 * an undated thing existed in the year being viewed; results are labelled
 * "date unknown" rather than pretending to be period-accurate.
 */
function buildUndatedQuery({ west, south, east, north }: AreaQuery): string {
  const excluded = EXCLUDED_CLASSES.map((q) => `wd:${q}`).join(' ');
  const lonFilter =
    west <= east ? `?lon > ${west} && ?lon < ${east}` : `(?lon > ${west} || ?lon < ${east})`;
  return `
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX schema: <http://schema.org/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT ?item ?label ?desc ?s ?title ?lat ?lon ?clsLabel WHERE {
  ?item wdt:P625 ?coord .
  BIND(geof:latitude(?coord) AS ?lat)
  BIND(geof:longitude(?coord) AS ?lon)
  FILTER(?lat > ${south} && ?lat < ${north} && (${lonFilter}))
  FILTER NOT EXISTS { ?item wdt:P571 [] }
  FILTER NOT EXISTS { ?item wdt:P1619 [] }
  FILTER NOT EXISTS { ?item wdt:P580 [] }
  FILTER NOT EXISTS { ?item wdt:P585 [] }
  ?item wikibase:sitelinks ?s .
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> ;
           schema:name ?title .
  ?item rdfs:label ?label . FILTER(LANG(?label) = "en")
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }
  OPTIONAL { ?item wdt:P31 ?cls . ?cls rdfs:label ?clsLabel . FILTER(LANG(?clsLabel) = "en") }
  MINUS { VALUES ?bad { ${excluded} } ?item wdt:P31 ?bad . }
}
ORDER BY DESC(?s)
LIMIT 400`;
}

const cache = new Map<string, Promise<HistoricalEvent[]>>();
const CACHE_MAX = 60;

function cacheKey(q: AreaQuery): string {
  const r = (n: number) => Math.round(n * 20) / 20; // ~5km grid
  return [r(q.west), r(q.south), r(q.east), r(q.north), q.startYear, q.endYear].join('|');
}

function runCached(
  key: string,
  sparql: string,
  fixedDateType?: HistoricalEvent['dateType'],
  fallbackYear?: number
): Promise<HistoricalEvent[]> {
  const cached = cache.get(key);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const url = `${ENDPOINT}?query=${encodeURIComponent(sparql)}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/sparql-results+json' },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return parseBindings(json.results.bindings, fixedDateType, fallbackYear);
    } catch {
      cache.delete(key);
      return [];
    }
  })();

  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, promise);
  return promise;
}

/** Fetch events in an area and time window. Cached; returns [] on failure. */
export function fetchAreaEvents(query: AreaQuery): Promise<HistoricalEvent[]> {
  return runCached('ev|' + cacheKey(query), buildQuery(query));
}

/**
 * Fetch places that existed in the area during the time window ("Search this
 * area"). Cached; returns [] on failure.
 */
export function fetchAreaPlaces(query: AreaQuery): Promise<HistoricalEvent[]> {
  return runCached('pl|' + cacheKey(query), buildPlacesQuery(query), 'since');
}

/** Geotagged articles with no date, filed under the current window. */
export function fetchAreaUndated(query: AreaQuery): Promise<HistoricalEvent[]> {
  return runCached('un|' + cacheKey(query), buildUndatedQuery(query), 'unknown', query.startYear);
}
