#!/usr/bin/env node
/**
 * Downloads the historical border snapshots (aourednik/historical-basemaps)
 * into public/data/borders/ so the deployed site serves them itself instead
 * of hotlinking GitHub's raw servers. ~50 files, ~50MB; not committed to git
 * (see .gitignore) — run locally once and in CI before `npm run build`.
 */
import { mkdir, writeFile, access } from 'node:fs/promises';
import snapshots from '../src/data/borderSnapshots.json' with { type: 'json' };

const BASE = 'https://raw.githubusercontent.com/aourednik/historical-basemaps/master/geojson';
const OUT_DIR = new URL('../public/data/borders/', import.meta.url);

await mkdir(OUT_DIR, { recursive: true });
let done = 0;
for (const [, file] of snapshots) {
  const out = new URL(file, OUT_DIR);
  try {
    await access(out);
    done++;
    continue; // already downloaded
  } catch {
    /* not yet downloaded */
  }
  const res = await fetch(`${BASE}/${file}`);
  if (!res.ok) {
    console.error(`FAILED ${file}: HTTP ${res.status}`);
    continue;
  }
  await writeFile(out, Buffer.from(await res.arrayBuffer()));
  done++;
  console.log(`[${done}/${snapshots.length}] ${file}`);
}
console.log(`${done}/${snapshots.length} border snapshots in public/data/borders/`);
