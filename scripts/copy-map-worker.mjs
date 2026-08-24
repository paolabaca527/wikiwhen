#!/usr/bin/env node
/**
 * Copies maplibre's worker bundle *and the shared chunk it imports* into
 * public/maplibre/ so both are served side by side at a stable URL.
 *
 * Why: maplibre spawns a module worker, and that worker does
 * `import ... from "./maplibre-gl-shared.mjs"`. Neither Vite's dep optimizer
 * (dev) nor the production build emits that sibling next to the worker, so
 * the import 404s and the worker dies silently — taking every GeoJSON and
 * vector layer with it while the raster basemap keeps rendering.
 */
import { copyFile, mkdir } from 'node:fs/promises';

const FILES = ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs'];
const SRC_DIR = new URL('../node_modules/maplibre-gl/dist/', import.meta.url);
const OUT_DIR = new URL('../public/maplibre/', import.meta.url);

await mkdir(OUT_DIR, { recursive: true });
for (const file of FILES) {
  await copyFile(new URL(file, SRC_DIR), new URL(file, OUT_DIR));
}
console.log(`Copied ${FILES.length} maplibre worker files to public/maplibre/`);
