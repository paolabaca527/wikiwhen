# WikiWhen

Travel through all of recorded history on a spinnable globe. Scrub a
non-linear timeline from 3000 BCE to today, watch political borders redraw,
and click any pin to read its Wikipedia article. Zoom into a city and hit
**Search this area** to surface everything that stood there at that moment —
the Colosseum in 223 CE, the Great Pyramid in 2500 BCE.

*Unofficial — powered by [Wikidata](https://www.wikidata.org) and
[Wikipedia](https://en.wikipedia.org). Not affiliated with the Wikimedia
Foundation.*

## Running locally

```bash
npm install
npm run fetch-borders   # downloads ~50MB of historical border GeoJSON (once)
npm run dev
```

The events dataset (`public/data/events.json`, committed) can be regenerated
with `npm run fetch-data` — it pulls ~24k notable events from the
[QLever](https://qlever.dev/) Wikidata mirror in about a minute.

## How it works

- **Baseline dataset**: events with a point-in-time (P585), start time
  (P580), or launch date (P619), an English Wikipedia article, and
  coordinates (P625), ranked by sitelink count.
- **Live depth**: zoomed past country level, the app queries QLever for all
  events in the viewport and time window; **Search this area** additionally
  finds places founded (P571) by then and not yet dissolved (P576).
- **Borders**: historical snapshots from
  [historical-basemaps](https://github.com/aourednik/historical-basemaps)
  (approximate, scholarly best-effort) replace the modern boundaries of the
  [OpenFreeMap](https://openfreemap.org/) basemap.
- **Summaries & images**: fetched live from the Wikipedia REST API and cached
  in localStorage.

## Data licenses

Wikidata data is CC0. Wikipedia article text and images are CC BY-SA (each
summary links to its source article). Border data: see the
historical-basemaps repository. Basemap: © OpenMapTiles, © OpenStreetMap
contributors.
