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
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { FeatureCollection, Point } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { HistoricalEvent } from '../types';
import { formatYear } from '../lib/timescale';

// Vite's dep optimizer fails to emit maplibre's worker bundle (404), which
// silently kills every GeoJSON source. Point maplibre at the real file.
setWorkerUrl(maplibreWorkerUrl);

// OpenFreeMap: free vector tiles, no API key, no rate-limit policy
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const SOURCE_ID = 'events';
const CIRCLE_LAYER = 'event-dots';
const LABEL_LAYER = 'event-labels';
/** How many of the bucket's top events get a text label on the map. */
const LABELED_COUNT = 12;

export interface MapFocus {
  bounds: [[number, number], [number, number]];
  key: number;
}

export interface MapViewport {
  west: number;
  south: number;
  east: number;
  north: number;
  zoom: number;
}

interface Props {
  /** Located events of the current bucket, sorted by importance. */
  events: HistoricalEvent[];
  accent: string;
  focus: MapFocus | null;
  /** True while a live area query is in flight (shows the scanning chip). */
  busy: boolean;
  onOpenEvent: (event: HistoricalEvent) => void;
  onViewChange: (view: MapViewport) => void;
}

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

export function MapView({ events, accent, focus, busy, onOpenEvent, onViewChange }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const readyRef = useRef(false);
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const openRef = useRef(onOpenEvent);
  openRef.current = onOpenEvent;
  const viewRef = useRef(onViewChange);
  viewRef.current = onViewChange;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: STYLE_URL,
      center: [20, 25],
      zoom: 1.4,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    if (import.meta.env.DEV) (window as unknown as { __map?: unknown }).__map = map;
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

      map.addSource(SOURCE_ID, { type: 'geojson', data: toGeoJSON(eventsRef.current) });
      map.addLayer({
        id: CIRCLE_LAYER,
        type: 'circle',
        source: SOURCE_ID,
        paint: {
          'circle-radius': [
            'interpolate', ['linear'], ['get', 'sitelinks'],
            3, 4,
            50, 8,
            200, 13,
          ],
          'circle-color': accent,
          'circle-opacity': 0.85,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': 'rgba(255,255,255,0.9)',
        },
      });
      map.addLayer({
        id: LABEL_LAYER,
        type: 'symbol',
        source: SOURCE_ID,
        filter: ['==', ['get', 'labeled'], 1],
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

      map.on("mouseenter", CIRCLE_LAYER, (e: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = 'pointer';
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties as HistoricalEvent;
        popup
          .setLngLat((f.geometry as Point).coordinates as [number, number])
          .setHTML(
            `<strong>${String(p.label).replace(/</g, '&lt;')}</strong><br>${formatYear(p.year)}`
          )
          .addTo(map);
      });
      map.on('mouseleave', CIRCLE_LAYER, () => {
        map.getCanvas().style.cursor = '';
        popup.remove();
      });
      map.on("click", CIRCLE_LAYER, (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (f) openRef.current(f.properties as HistoricalEvent);
      });

      const reportView = () => {
        const b = map.getBounds();
        viewRef.current({
          west: b.getWest(),
          south: b.getSouth(),
          east: b.getEast(),
          north: b.getNorth(),
          zoom: map.getZoom(),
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

  // Marker color follows the era theme
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    map.setPaintProperty(CIRCLE_LAYER, 'circle-color', accent);
  }, [accent]);

  // Fly to an era's bounding box when requested
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    map.fitBounds(focus.bounds, { padding: 60, duration: 1600, maxZoom: 5.5 });
  }, [focus]);

  return (
    <div className="map-wrap">
      <div ref={containerRef} className="map-container" />
      {busy && <div className="map-busy">Scanning this area…</div>}
    </div>
  );
}
