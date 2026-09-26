import { CATEGORIES, type CategoryId } from '../data/categories';

interface Props {
  /** null means "everything" — the default, with no chip highlighted. */
  active: Set<CategoryId> | null;
  counts: Map<CategoryId, number>;
  onToggle: (id: CategoryId) => void;
  onClear: () => void;
  includeUndated: boolean;
  onToggleUndated: () => void;
}

export function CategoryFilter({
  active,
  counts,
  onToggle,
  onClear,
  includeUndated,
  onToggleUndated,
}: Props) {
  return (
    <div className="cat-filter">
      {CATEGORIES.map((cat) => {
        const n = counts.get(cat.id) ?? 0;
        const on = active === null || active.has(cat.id);
        return (
          <button
            key={cat.id}
            className={`cat-chip${on ? ' on' : ''}`}
            style={{ ['--cat-color' as string]: cat.color }}
            aria-pressed={on}
            disabled={n === 0 && active === null}
            title={`${cat.label}: ${n} here`}
            onClick={() => onToggle(cat.id)}
          >
            <span className="cat-dot" aria-hidden />
            {cat.label}
            {n > 0 && <span className="cat-count">{n}</span>}
          </button>
        );
      })}
      <button
        className={`cat-chip undated${includeUndated ? ' on' : ''}`}
        style={{ ['--cat-color' as string]: '#94a3b8' }}
        aria-pressed={includeUndated}
        title="Also show geotagged places Wikidata gives no date for — they may not have existed in this year"
        onClick={onToggleUndated}
      >
        <span className="cat-dot" aria-hidden />
        Undated places
      </button>
      {active !== null && (
        <button className="cat-clear" onClick={onClear}>
          Show all
        </button>
      )}
    </div>
  );
}
