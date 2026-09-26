/**
 * Search over Wikidata entities, so you can type "Machu Picchu" or "Battle of
 * Hastings" and be taken there.
 *
 * Uses Wikidata's own API rather than the QLever mirror: wbsearchentities is
 * built for prefix search, and wbgetentities returns coordinates and dates
 * without the SPARQL endpoint's quirks. Both are CORS-open with `origin=*`.
 */

const API = 'https://www.wikidata.org/w/api.php';

export interface SearchHit {
  id: string;
  label: string;
  description: string;
}

export interface EntityTarget {
  lat?: number;
  lon?: number;
  /** Astronomical year from point-in-time, start time, or inception. */
  year?: number;
  /** English Wikipedia article title, when the entity has one. */
  title?: string;
}

function api(params: Record<string, string>): string {
  return `${API}?${new URLSearchParams({ format: 'json', origin: '*', ...params })}`;
}

const hitCache = new Map<string, Promise<SearchHit[]>>();

/** Prefix search for entities. Returns [] on failure. */
export function searchEntities(query: string, limit = 8): Promise<SearchHit[]> {
  const key = `${query.toLowerCase()}|${limit}`;
  const cached = hitCache.get(key);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const res = await fetch(
        api({ action: 'wbsearchentities', search: query, language: 'en', uselang: 'en', limit: String(limit) }),
        { signal: AbortSignal.timeout(15000) }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return (json.search ?? []).map(
        (r: { id: string; label?: string; description?: string }): SearchHit => ({
          id: r.id,
          label: r.label ?? r.id,
          description: r.description ?? '',
        })
      );
    } catch {
      hitCache.delete(key);
      return [];
    }
  })();

  hitCache.set(key, promise);
  return promise;
}

/** Parse a Wikidata time literal like "+1450-01-01T00:00:00Z" to an astronomical year. */
function parseTime(value: unknown): number | undefined {
  const time = (value as { time?: string } | undefined)?.time;
  const m = typeof time === 'string' ? time.match(/^([+-])(\d+)-/) : null;
  if (!m) return undefined;
  const year = parseInt(m[2], 10);
  return m[1] === '-' ? -year : year;
}

const targetCache = new Map<string, Promise<EntityTarget | null>>();

/** Coordinates, date and article title for one entity. Returns null on failure. */
export function fetchEntityTarget(id: string): Promise<EntityTarget | null> {
  const cached = targetCache.get(id);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const res = await fetch(
        api({ action: 'wbgetentities', ids: id, props: 'claims|sitelinks' }),
        { signal: AbortSignal.timeout(15000) }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const entity = json.entities?.[id];
      if (!entity) return null;

      const claim = (prop: string) => entity.claims?.[prop]?.[0]?.mainsnak?.datavalue?.value;
      const coord = claim('P625') as { latitude?: number; longitude?: number } | undefined;
      // point in time, then start time, then inception
      const year = parseTime(claim('P585')) ?? parseTime(claim('P580')) ?? parseTime(claim('P571'));

      return {
        lat: coord?.latitude,
        lon: coord?.longitude,
        year,
        title: entity.sitelinks?.enwiki?.title,
      };
    } catch {
      targetCache.delete(id);
      return null;
    }
  })();

  targetCache.set(id, promise);
  return promise;
}
