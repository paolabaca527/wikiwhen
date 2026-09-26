import { useEffect, useRef } from 'react';
import {
  Map as MapLibreMap,
  Popup,
  NavigationControl,
  GlobeControl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  setWorkerUrl,
} from 'maplibre-gl';
import type { FeatureCollection, Point } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { HistoricalEvent } from '../types';
import { formatYear } from '../lib/timescale';
import { fetchSummary } from '../lib/wikipedia';
import { CATEGORIES, CATEGORY_COLOR } from '../data/categories';

// Point maplibre at the worker copied to public/maplibre/ by
// scripts/copy-map-worker.mjs. Neither the dev optimizer nor the production
// build serves the worker next to the shared chunk it imports, so without
// this the worker 404s on that import and dies — silently killing every
// GeoJSON and vector layer while the raster basemap still renders.
setWorkerUrl(`${import.meta.env.BASE_URL}maplibre/maplibre-gl-worker.mjs`);

// OpenFreeMap: free vector tiles, no API key, no rate-limit policy
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const SOURCE_ID = 'events';
const CIRCLE_LAYER = 'event-dots';
const LABEL_LAYER = 'event-labels';
const CLUSTER_LAYER = 'event-clusters';
const CLUSTER_COUNT_LAYER = 'event-cluster-count';
/** Only unclustered points get dots and labels. */
const UNCLUSTERED: unknown = ['!', ['has', 'point_count']];
/** How many of the bucket's top events get a text label on the map. */
const LABELED_COUNT = 12;

/** A requested camera move: either fit a box, or fly to a point. */
export type MapFocus =
  | { kind: 'bounds'; bounds: [[number, number], [number, number]]; key: number }
  | { kind: 'point'; center: [number, number]; zoom: number; key: number };

export interface MapViewport {
  west: number;
  south: number;
  east: number;
  north: number;
  zoom: number;
  /** Camera centre, for the URL hash. */
  lat: number;
  lon: number;
}

interface Props {
  /** Located events of the current bucket, sorted by importance. */
  events: HistoricalEvent[];
  accent: string;
  focus: MapFocus | null;
  /** True while a live area query is in flight (shows the scanning chip). */
  busy: boolean;
  /** Historical political borders for the current time, or null while loading. */
  borders: FeatureCollection | null;
  /** Camera position restored from the URL on first load, if any. */
  initialView?: { zoom: number; lat: number; lon: number } | null;
  /** Show the "Search this area" button (i.e. zoomed in far enough). */
  canSearch: boolean;
  /** True while an area search is in flight. */
  searching: boolean;
  onSearchArea: () => void;
  onOpenEvent: (event: HistoricalEvent) => void;
  onViewChange: (view: MapViewport) => void;
}

/** Warm brown for "since" markers — places that existed during the window. */
const PLACE_COLOR = '#8d6748';
/** Slate for places with no date — present, but not claimed to be of this year. */
const UNDATED_COLOR = '#94a3b8';

/**
 * Places keep their own colour; events take their category's, falling back to
 * the accent when an event predates the categorised dataset.
 */
function circleColor(accent: string): unknown {
  const byCat: unknown[] = ['match', ['get', 'cat']];
  for (const cat of CATEGORIES) byCat.push(cat.id, CATEGORY_COLOR[cat.id]);
  byCat.push(accent);
  return [
    'case',
    ['==', ['get', 'dateType'], 'unknown'],
    UNDATED_COLOR,
    ['==', ['get', 'dateType'], 'since'],
    PLACE_COLOR,
    byCat,
  ];
}

const BORDER_SOURCE = 'historical-borders';
const BORDER_FILL = 'border-fill';
const BORDER_LINE = 'border-line';
const BORDER_LABEL = 'border-label';
const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Basemap layers showing today's political world — hidden in favor of historical borders. */
const MODERN_POLITICAL_LAYER = /^boundary_|^label_country|^label_state$/;

function toGeoJSON(events: HistoricalEvent[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: events.map((ev, i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [ev.lon!, ev.lat!] },
      properties: { ...ev, labeled: i < LABELED_COUNT ? 1 : 0 },
    })),
  };
}

export function MapView({
  events,
  accent,
  focus,
  busy,
  borders,
  initialView,
  canSearch,
  searching,
  onSearchArea,
  onOpenEvent,
  onViewChange,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const readyRef = useRef(false);
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const openRef = useRef(onOpenEvent);
  openRef.current = onOpenEvent;
  const viewRef = useRef(onViewChange);
  viewRef.current = onViewChange;
  const bordersRef = useRef(borders);
  bordersRef.current = borders;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: STYLE_URL,
      center: initialView ? [initialView.lon, initialView.lat] : [20, 25],
      zoom: initialView ? initialView.zoom : 1.4,
      attributionControl: {
        compact: true,
        customAttribution:
          'Borders © <a href="https://github.com/aourednik/historical-basemaps">historical-basemaps</a> (approximate)',
      },
    });
    mapRef.current = map;
    // Debug handle: always in dev, and in production with ?debug in the URL
    if (import.meta.env.DEV || location.search.includes('debug')) {
      (window as unknown as { __map?: unknown }).__map = map;
    }
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new GlobeControl(), 'top-right');

    const popup = new Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: 'map-popup',
    });

    map.on('style.load', () => {
      map.setProjection({ type: 'globe' });

      // Today's borders and country names are anachronistic for most of the
      // timeline — replace them with the historical snapshot layers.
      for (const layer of map.getStyle().layers) {
        if (MODERN_POLITICAL_LAYER.test(layer.id)) {
          map.setLayoutProperty(layer.id, 'visibility', 'none');
        }
      }

      map.addSource(BORDER_SOURCE, {
        type: 'geojson',
        data: bordersRef.current ?? EMPTY_FC,
      });
      // Fills and lines slide in beneath the basemap's labels (anchored where
      // the hidden modern boundaries sat); labels go on top, under event dots.
      map.addLayer(
        {
          id: BORDER_FILL,
          type: 'fill',
          source: BORDER_SOURCE,
          paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.32 },
        },
        'boundary_2'
      );
      map.addLayer(
        {
          id: BORDER_LINE,
          type: 'line',
          source: BORDER_SOURCE,
          paint: {
            'line-color': 'rgba(90, 85, 75, 0.55)',
            'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.5, 6, 1.2],
          },
        },
        'boundary_2'
      );
      map.addLayer({
        id: BORDER_LABEL,
        type: 'symbol',
        source: BORDER_SOURCE,
        filter: ['all', ['has', 'NAME'], ['!=', ['get', 'NAME'], '']],
        layout: {
          'text-field': ['get', 'NAME'],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 1, 9, 4, 12, 7, 17],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.08,
        },
        paint: {
          'text-color': '#6d6a60',
          'text-halo-color': 'rgba(255,255,255,0.85)',
          'text-halo-width': 1.3,
        },
      });

      // Clustering keeps a dense year legible: overlapping pins merge into one
      // counted circle that splits apart as you zoom in.
      map.addSource(SOURCE_ID, {
        type: 'geojson',
        data: toGeoJSON(eventsRef.current),
        cluster: true,
        clusterRadius: 45,
        clusterMaxZoom: 7,
      });
      map.addLayer({
        id: CLUSTER_LAYER,
        type: 'circle',
        source: SOURCE_ID,
        filter: ['has', 'point_count'],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['get', 'point_count'], 2, 13, 25, 22, 100, 30],
          'circle-color': accent,
          'circle-opacity': 0.75,
          'circle-stroke-width': 2,
          'circle-stroke-color': 'rgba(255,255,255,0.9)',
        },
      });
      map.addLayer({
        id: CLUSTER_COUNT_LAYER,
        type: 'symbol',
        source: SOURCE_ID,
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 12,
        },
        paint: { 'text-color': '#ffffff' },
      });
      map.addLayer({
        id: CIRCLE_LAYER,
        type: 'circle',
        source: SOURCE_ID,
        filter: UNCLUSTERED as never,
        paint: {
          'circle-radius': [
            'interpolate', ['linear'], ['get', 'sitelinks'],
            3, 4,
            50, 8,
            200, 13,
          ],
          'circle-color': circleColor(accent) as never,
          'circle-opacity': 0.85,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': 'rgba(255,255,255,0.9)',
        },
      });
      map.addLayer({
        id: LABEL_LAYER,
        type: 'symbol',
        source: SOURCE_ID,
        filter: ['all', UNCLUSTERED, ['==', ['get', 'labeled'], 1]] as never,
        layout: {
          'text-field': ['get', 'label'],
          'text-size': 11.5,
          'text-offset': [0, 1.1],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: {
          'text-color': '#1c2733',
          'text-halo-color': 'rgba(255,255,255,0.9)',
          'text-halo-width': 1.4,
        },
      });

      // Hover card: text right away, Wikipedia thumbnail swapped in when it
      // arrives (cached), so the popup never waits on the network.
      let hoverId: string | null = null;
      const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const cardHtml = (p: HistoricalEvent, thumb?: string, extract?: string) =>
        `${thumb ? `<img class="popup-thumb" src="${esc(thumb)}" alt="">` : ''}` +
        `<strong>${esc(String(p.label))}</strong>` +
        `<span class="popup-date">${
          p.dateType === 'unknown'
            ? 'date unknown'
            : `${p.dateType === 'since' ? 'est. ' : ''}${formatYear(p.year)}`
        }</span>` +
        `${extract ? `<span class="popup-extract">${esc(extract)}</span>` : ''}`;

      map.on('mouseenter', CIRCLE_LAYER, (e: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = 'pointer';
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties as HistoricalEvent;
        const at = (f.geometry as Point).coordinates as [number, number];
        hoverId = p.id;
        const firstLine = (p.desc ?? '').slice(0, 110) || undefined;
        popup.setLngLat(at).setHTML(cardHtml(p, undefined, firstLine)).addTo(map);
        fetchSummary(p.title).then((summary) => {
          // Ignore a late arrival for a pin the pointer has already left
          if (hoverId !== p.id || !summary) return;
          const extract = (summary.extract || firstLine || '').slice(0, 140);
          popup.setHTML(cardHtml(p, summary.thumbnail, extract));
        });
      });
      map.on('mouseleave', CIRCLE_LAYER, () => {
        map.getCanvas().style.cursor = '';
        hoverId = null;
        popup.remove();
      });
      map.on("click", CIRCLE_LAYER, (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (f) openRef.current(f.properties as HistoricalEvent);
      });

      map.on('click', CLUSTER_LAYER, async (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        const clusterId = f?.properties?.cluster_id;
        if (clusterId === undefined) return;
        const source = map.getSource(SOURCE_ID) as GeoJSONSource;
        const zoom = await source.getClusterExpansionZoom(clusterId as number);
        map.easeTo({ center: (f!.geometry as Point).coordinates as [number, number], zoom });
      });
      map.on('mouseenter', CLUSTER_LAYER, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', CLUSTER_LAYER, () => {
        map.getCanvas().style.cursor = '';
      });

      const reportView = () => {
        const b = map.getBounds();
        const c = map.getCenter();
        viewRef.current({
          west: b.getWest(),
          south: b.getSouth(),
          east: b.getEast(),
          north: b.getNorth(),
          zoom: map.getZoom(),
          lat: c.lat,
          lon: c.lng,
        });
      };
      map.on('moveend', reportView);
      reportView();

      readyRef.current = true;
    });

    return () => {
      readyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Update markers when the time bucket changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const source = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
    source?.setData(toGeoJSON(events));
  }, [events]);

  // Swap in the border snapshot for the current time
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const source = map.getSource(BORDER_SOURCE) as GeoJSONSource | undefined;
    source?.setData(borders ?? EMPTY_FC);
  }, [borders]);

  // Marker color follows the era theme
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    map.setPaintProperty(CIRCLE_LAYER, 'circle-color', circleColor(accent) as never);
    map.setPaintProperty(CLUSTER_LAYER, 'circle-color', accent);
  }, [accent]);

  // Move the camera when a jump is requested (era, search, surprise)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    if (focus.kind === 'bounds') {
      map.fitBounds(focus.bounds, { padding: 60, duration: 1600, maxZoom: 5.5 });
    } else {
      map.flyTo({ center: focus.center, zoom: focus.zoom, duration: 1600 });
    }
  }, [focus]);

  return (
    <div className="map-wrap">
      <div ref={containerRef} className="map-container" />
      {busy && <div className="map-busy">Scanning this area…</div>}
      <button
        className="area-search-btn"
        onClick={onSearchArea}
        disabled={searching || !canSearch}
        title={
          canSearch
            ? 'Find everything that stood here at this time'
            : 'Zoom in to search a specific area'
        }
      >
        {searching ? 'Searching…' : canSearch ? '🔍 Search this area' : '🔍 Zoom in to search'}
      </button>
    </div>
  );
}
