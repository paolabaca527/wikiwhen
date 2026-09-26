import { useEffect, useRef, useState } from 'react';
import { searchEntities, type SearchHit } from '../lib/search';

interface Props {
  /** Called with the chosen entity's QID and label. */
  onPick: (hit: SearchHit) => void;
  busy: boolean;
}

export function SearchBox({ onPick, busy }: Props) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setHits([]);
      return;
    }
    const seq = ++seqRef.current;
    const timer = setTimeout(async () => {
      const results = await searchEntities(term);
      if (seqRef.current === seq) {
        setHits(results);
        setActive(0);
        setOpen(true);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  // Close the dropdown on an outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const choose = (hit: SearchHit) => {
    onPick(hit);
    setOpen(false);
    setQuery(hit.label);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open || hits.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % hits.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + hits.length) % hits.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(hits[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="search-box" ref={wrapRef}>
      <input
        type="search"
        value={query}
        placeholder="Search a place or event…"
        aria-label="Search for a place or event"
        onChange={(e) => setQuery(e.currentTarget.value)}
        onFocus={() => hits.length > 0 && setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {busy && <span className="search-spinner" aria-hidden>…</span>}
      {open && hits.length > 0 && (
        <ul className="search-results" role="listbox">
          {hits.map((hit, i) => (
            <li key={hit.id}>
              <button
                className={i === active ? 'active' : undefined}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(hit)}
              >
                <span className="search-result-label">{hit.label}</span>
                {hit.description && (
                  <span className="search-result-desc">{hit.description}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
