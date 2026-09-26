#!/usr/bin/env node
/**
 * Fetches notable historical events from Wikidata into public/data/events.json.
 *
 * Uses the QLever Wikidata SPARQL endpoint (a full mirror of Wikidata) —
 * the canonical WDQS endpoint times out on these queries and throttles
 * aggressively. Strategy: a handful of large date-range queries taking every
 * item with a point-in-time (P585) or start-time (P580), an English Wikipedia
 * article, ranked by sitelink count; calendar-unit and media classes excluded.
 *
 * Note: the minimum-sitelinks cut is applied CLIENT-SIDE — QLever returns
 * zero rows when a numeric filter on ?s is combined with this join shape
 * (planner bug), so we ORDER BY DESC(?s), cap with LIMIT, and filter here.
 *
 * Years are stored in astronomical numbering (0 = 1 BCE, -43 = 44 BCE),
 * matching the RDF dates the endpoint returns.
 */

import { categorize, JUNK_CLASS_PATTERN } from '../src/data/categories.ts';

const ENDPOINT = 'https://qlever.dev/api/wikidata';
const USER_AGENT = 'TimeVoyagePrototype/0.1 (paolabaca527@gmail.com)';
const OUT_PATH = new URL('../public/data/events.json', import.meta.url);

const CURRENT_YEAR = new Date().getFullYear();
const PER_YEAR_CAP = 80;
const CHUNK_LIMIT = 40000;

// P31 classes to exclude: calendar year, year, decade, century, millennium,
// "events in a specific year", year BC, film, album, song, written work,
// literary work, calendar month of a given year, then start-time noise:
// TV series, TV program, animated series, currency, periodical, newspaper,
// radio station
const EXCLUDED_CLASSES = [
  'Q3186692', 'Q577', 'Q39911', 'Q578', 'Q36507', 'Q18340514', 'Q29964144',
  'Q11424', 'Q482994', 'Q7366', 'Q47461344', 'Q7725634', 'Q47018478',
  'Q5398426', 'Q15416', 'Q581714', 'Q8142', 'Q1002697', 'Q11032', 'Q14350',
];

/** Large ranges [from, to) in astronomical years, with the client-side sitelinks cut. */
const CHUNK_PLAN = [
  { from: -3500, to: -1000, minSitelinks: 3 },
  { from: -1000, to: 1, minSitelinks: 3 },
  { from: 1, to: 1000, minSitelinks: 3 },
  { from: 1000, to: 1500, minSitelinks: 4 },
  { from: 1500, to: 1800, minSitelinks: 5 },
  { from: 1800, to: 1900, minSitelinks: 8 },
  { from: 1900, to: 1950, minSitelinks: 10 },
  { from: 1950, to: 2000, minSitelinks: 10 },
  { from: 2000, to: CURRENT_YEAR + 1, minSitelinks: 10 },
];

function buildQuery(from, to) {
  const excluded = EXCLUDED_CLASSES.map((q) => `wd:${q}`).join(' ');
  return `
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX schema: <http://schema.org/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT ?item ?label ?desc ?date ?dateType ?s ?title ?coord ?locCoord ?clsLabel WHERE {
  { ?item wdt:P585 ?date . BIND("point" AS ?dateType) }
  UNION
  { ?item wdt:P580 ?date . FILTER NOT EXISTS { ?item wdt:P585 [] } BIND("start" AS ?dateType) }
  UNION
  { ?item wdt:P619 ?date .
    FILTER NOT EXISTS { ?item wdt:P585 [] }
    FILTER NOT EXISTS { ?item wdt:P580 [] }
    BIND("point" AS ?dateType) }
  FILTER(YEAR(?date) >= ${from} && YEAR(?date) < ${to})
  ?item wikibase:sitelinks ?s .
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> ;
           schema:name ?title .
  ?item rdfs:label ?label . FILTER(LANG(?label) = "en")
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }
  OPTIONAL { ?item wdt:P625 ?coord }
  OPTIONAL { ?item wdt:P276 ?locItem . ?locItem wdt:P625 ?locCoord }
  OPTIONAL { ?item wdt:P31 ?cls . ?cls rdfs:label ?clsLabel . FILTER(LANG(?clsLabel) = "en") }
  MINUS { VALUES ?bad { ${excluded} } ?item wdt:P31 ?bad . }
}
ORDER BY DESC(?s)
LIMIT ${CHUNK_LIMIT}`;
}

async function runQuery(query, attempt = 1) {
  try {
    const url = `${ENDPOINT}?query=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/sparql-results+json' },
      signal: AbortSignal.timeout(180000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (attempt < 3) {
      const wait = attempt * 5000;
      console.warn(`  ${err.message}, retrying in ${wait / 1000}s...`);
      await new Promise((r) => setTimeout(r, wait));
      return runQuery(query, attempt + 1);
    }
    throw err;
  }
}

/** Parse the astronomical year out of an RDF dateTime like "-0043-03-15T00:00:00Z". */
function parseYear(dateStr) {
  const m = dateStr.match(/^(-?\d+)-/);
  return m ? parseInt(m[1], 10) : null;
}

/** Parse a WKT literal like "POINT(1.887778 50.256389)" to [lon, lat]. */
function parsePoint(wkt) {
  const m = wkt?.match(/POINT\((-?[\d.]+) (-?[\d.]+)\)/i);
  if (!m) return null;
  return [Math.round(parseFloat(m[1]) * 1e4) / 1e4, Math.round(parseFloat(m[2]) * 1e4) / 1e4];
}

function parseBindings(json, minSitelinks) {
  const events = [];
  for (const b of json.results.bindings) {
    const sitelinks = parseInt(b.s.value, 10);
    if (!(sitelinks >= minSitelinks)) continue;
    const year = parseYear(b.date.value);
    if (year === null) continue;
    // Wikimedia's own list/category pages are not history — drop them
    const clsLabel = b.clsLabel?.value;
    if (clsLabel && JUNK_CLASS_PATTERN.test(clsLabel.toLowerCase())) continue;
    // Prefer the event's own coordinate over its location's
    const point = parsePoint(b.coord?.value) ?? parsePoint(b.locCoord?.value);
    events.push({
      id: b.item.value.split('/').pop(),
      label: b.label.value,
      desc: (b.desc?.value ?? '').slice(0, 200),
      year,
      date: b.date.value.slice(0, 10),
      dateType: b.dateType.value,
      sitelinks,
      title: b.title.value,
      cat: categorize(clsLabel),
      lon: point?.[0],
      lat: point?.[1],
    });
  }
  return events;
}

async function main() {
  const byId = new Map();
  console.log(`Fetching ${CHUNK_PLAN.length} chunks from QLever (Wikidata mirror)...`);

  let done = 0;
  for (const { from, to, minSitelinks } of CHUNK_PLAN) {
    const t0 = Date.now();
    try {
      const json = await runQuery(buildQuery(from, to));
      const rows = json.results.bindings.length;
      const events = parseBindings(json, minSitelinks);
      for (const ev of events) {
        const existing = byId.get(ev.id);
        // Prefer point-in-time over start-time when an item shows up twice;
        // keep the first coordinate seen (OPTIONAL joins duplicate rows)
        if (!existing) {
          byId.set(ev.id, ev);
        } else if (existing.dateType === 'start' && ev.dateType === 'point') {
          ev.lon ??= existing.lon;
          ev.lat ??= existing.lat;
          byId.set(ev.id, ev);
        } else {
          if (existing.lon === undefined && ev.lon !== undefined) {
            existing.lon = ev.lon;
            existing.lat = ev.lat;
          }
          // P31 rows repeat per class; a specific category beats "other"
          if (existing.cat === 'other' && ev.cat !== 'other') existing.cat = ev.cat;
        }
      }
      done++;
      const truncated = rows >= CHUNK_LIMIT ? ' (LIMIT hit — low-importance tail dropped)' : '';
      console.log(
        `[${done}/${CHUNK_PLAN.length}] years ${from}..${to}: ${events.length} kept of ${rows} rows (${Date.now() - t0}ms)${truncated}`
      );
    } catch (err) {
      done++;
      console.error(`[${done}/${CHUNK_PLAN.length}] years ${from}..${to}: FAILED - ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  // Cap events per year to keep the dataset small
  const byYear = new Map();
  for (const ev of byId.values()) {
    if (!byYear.has(ev.year)) byYear.set(ev.year, []);
    byYear.get(ev.year).push(ev);
  }
  const events = [];
  for (const list of byYear.values()) {
    list.sort((a, b) => b.sitelinks - a.sitelinks);
    events.push(...list.slice(0, PER_YEAR_CAP));
  }
  events.sort((a, b) => a.year - b.year || b.sitelinks - a.sitelinks);

  const out = { generatedAt: new Date().toISOString(), count: events.length, events };
  const { writeFile, mkdir } = await import('node:fs/promises');
  await mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
  await writeFile(OUT_PATH, JSON.stringify(out));
  console.log(`\nWrote ${events.length} events to public/data/events.json`);

  // Coverage sanity check: events per century
  const perCentury = new Map();
  for (const ev of events) {
    const c = Math.floor(ev.year / 100) * 100;
    perCentury.set(c, (perCentury.get(c) ?? 0) + 1);
  }
  const perCat = new Map();
  for (const ev of events) perCat.set(ev.cat, (perCat.get(ev.cat) ?? 0) + 1);
  console.log('\nEvents per category:');
  for (const [c, n] of [...perCat.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${c}: ${n}`);
  }

  const centuries = [...perCentury.entries()].sort((a, b) => a[0] - b[0]);
  console.log('\nEvents per century:');
  for (const [c, n] of centuries) console.log(`  ${c}: ${n}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
