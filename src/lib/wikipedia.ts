import type { WikiSummary } from '../types';

const memory = new Map<string, Promise<WikiSummary | null>>();
const LS_PREFIX = 'tv-wiki:';

function readCache(title: string): WikiSummary | null {
  try {
    const raw = localStorage.getItem(LS_PREFIX + title);
    return raw ? (JSON.parse(raw) as WikiSummary) : null;
  } catch {
    return null;
  }
}

function writeCache(title: string, summary: WikiSummary): void {
  try {
    localStorage.setItem(LS_PREFIX + title, JSON.stringify(summary));
  } catch {
    // quota exceeded: drop our cached entries and carry on
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith(LS_PREFIX)) localStorage.removeItem(key);
      }
    } catch {
      /* ignore */
    }
  }
}

/**
 * Fetch a Wikipedia page summary (extract + thumbnail) from the live REST API.
 * Cached in memory and localStorage. Returns null on failure.
 */
export function fetchSummary(title: string): Promise<WikiSummary | null> {
  const existing = memory.get(title);
  if (existing) return existing;

  const promise = (async (): Promise<WikiSummary | null> => {
    const cached = readCache(title);
    if (cached) return cached;
    try {
      const encoded = encodeURIComponent(title.replace(/ /g, '_'));
      const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const json = await res.json();
      const summary: WikiSummary = {
        extract: json.extract ?? '',
        thumbnail: json.thumbnail?.source,
        image: json.originalimage?.source,
        url: json.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encoded}`,
      };
      writeCache(title, summary);
      return summary;
    } catch {
      return null;
    }
  })();

  memory.set(title, promise);
  return promise;
}
