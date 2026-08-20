#!/usr/bin/env node
/**
 * Fetches notable historical events from Wikidata into public/data/events.json.
 *
 * Strategy: chunked date-range queries against the WDQS SPARQL endpoint
 * (subclass traversal of "occurrence" times out, so instead we take every
 * item with a point-in-time (P585) or start-time (P580), require an English
 * Wikipedia article, rank by sitelink count, and exclude calendar-unit and
 * media classes that pollute the results).
 *
 * Years are stored in astronomical numbering (0 = 1 BCE, -43 = 44 BCE),
 * matching the RDF dates WDQS returns.
 */

const ENDPOINT = 'https://query.wikidata.org/sparql';
const USER_AGENT = 'TimeVoyagePrototype/0.1 (paolabaca527@gmail.com)';
const OUT_PATH = new URL('../public/data/events.json', import.meta.url);

const CURRENT_YEAR = new Date().getFullYear();
const PER_YEAR_CAP = 80;

// P31 classes to exclude: calendar year, year, decade, century, millennium,
// "events in a specific year", year BC, film, album, song, written work,
// literary work, calendar month of a given year
const EXCLUDED_CLASSES = [
  'Q3186692', 'Q577', 'Q39911', 'Q578', 'Q36507', 'Q18340514', 'Q29964144',
  'Q11424', 'Q482994', 'Q7366', 'Q47461344', 'Q7725634', 'Q47018478',
];

/** Chunk plan: [fromYear, toYear) in astronomical years, step size, min sitelinks. */
const CHUNK_PLAN = [
  { from: -3500, to: -500, step: 100, minSitelinks: 3 },
  { from: -500, to: 1000, step: 50, minSitelinks: 3 },
  { from: 1000, to: 1500, step: 25, minSitelinks: 4 },
  { from: 1500, to: 1800, step: 10, minSitelinks: 5 },
  { from: 1800, to: 1900, step: 5, minSitelinks: 8 },
  { from: 1900, to: CURRENT_YEAR + 1, step: 1, minSitelinks: 10 },
];

/** Format an astronomical year as an xsd:dateTime literal for Jan 1 of that year. */
function yearLiteral(y) {
  const abs = Math.abs(y).toString().padStart(4, '0');
  return `"${y < 0 ? '-' : ''}${abs}-01-01T00:00:00Z"^^xsd:dateTime`;
}

function buildQuery(from, to, minSitelinks) {
  const a = yearLiteral(from);
  const b = yearLiteral(to);
  const excluded = EXCLUDED_CLASSES.map((q) => `wd:${q}`).join(' ');
  return `
SELECT ?item ?itemLabel ?desc ?date ?dateType ?sitelinks ?title WHERE {
  {
    ?item wdt:P585 ?date .
    hint:Prior hint:rangeSafe true .
    FILTER(${a} <= ?date && ?date < ${b})
    BIND("point" AS ?dateType)
  } UNION {
    ?item wdt:P580 ?date .
    hint:Prior hint:rangeSafe true .
    FILTER(${a} <= ?date && ?date < ${b})
    FILTER NOT EXISTS { ?item wdt:P585 [] }
    BIND("start" AS ?dateType)
  }
  ?item wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= ${minSitelinks})
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> ;
           schema:name ?title .
  MINUS { VALUES ?bad { ${excluded} } ?item wdt:P31 ?bad . }
  OPTIONAL { ?item schema:description ?desc . FILTER(LANG(?desc) = "en") }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
ORDER BY DESC(?sitelinks)
LIMIT 400`;
}

async function runQuery(query, attempt = 1) {
  const url = `${ENDPOINT}?format=json&query=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/sparql-results+json' },
  });
  if (!res.ok) {
    if (attempt < 3) {
      const wait = attempt * 5000;
      console.warn(`  HTTP ${res.status}, retrying in ${wait / 1000}s...`);
      await new Promise((r) => setTimeout(r, wait));
      return runQuery(query, attempt + 1);
    }
    throw new Error(`SPARQL request failed: HTTP ${res.status}`);
  }
  return res.json();
}

/** Parse the astronomical year out of an RDF dateTime like "-0043-03-15T00:00:00Z". */
function parseYear(dateStr) {
  const m = dateStr.match(/^(-?\d+)-/);
  return m ? parseInt(m[1], 10) : null;
}

function parseBindings(json) {
  const events = [];
  for (const b of json.results.bindings) {
    const year = parseYear(b.date.value);
    if (year === null) continue;
    const label = b.itemLabel.value;
    const id = b.item.value.split('/').pop();
    if (label === id) continue; // no English label
    events.push({
      id,
      label,
      desc: (b.desc?.value ?? '').slice(0, 200),
      year,
      date: b.date.value.slice(0, 10),
      dateType: b.dateType.value,
      sitelinks: parseInt(b.sitelinks.value, 10),
      title: b.title.value,
    });
  }
  return events;
}

async function main() {
  const byId = new Map();
  const chunks = [];
  for (const { from, to, step, minSitelinks } of CHUNK_PLAN) {
    for (let y = from; y < to; y += step) {
      chunks.push({ from: y, to: Math.min(y + step, to), minSitelinks });
    }
  }
  console.log(`Fetching ${chunks.length} chunks from Wikidata...`);

  let done = 0;
  for (const { from, to, minSitelinks } of chunks) {
    const t0 = Date.now();
    try {
      const json = await runQuery(buildQuery(from, to, minSitelinks));
      const events = parseBindings(json);
      for (const ev of events) {
        const existing = byId.get(ev.id);
        // Prefer point-in-time over start-time when an item shows up twice
        if (!existing || (existing.dateType === 'start' && ev.dateType === 'point')) {
          byId.set(ev.id, ev);
        }
      }
      done++;
      console.log(
        `[${done}/${chunks.length}] years ${from}..${to}: ${events.length} events (${Date.now() - t0}ms)`
      );
    } catch (err) {
      done++;
      console.error(`[${done}/${chunks.length}] years ${from}..${to}: FAILED - ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 250));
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
  const centuries = [...perCentury.entries()].sort((a, b) => a[0] - b[0]);
  console.log('\nEvents per century:');
  for (const [c, n] of centuries) console.log(`  ${c}: ${n}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
