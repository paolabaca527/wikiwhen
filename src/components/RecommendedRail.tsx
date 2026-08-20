import { useEffect, useState } from 'react';
import type { Era } from '../types';
import { ERAS } from '../data/eras';
import { fetchSummary } from '../lib/wikipedia';
import { formatYear } from '../lib/timescale';

interface Props {
  activeEraId: string | null;
  onSelectEra: (era: Era) => void;
}

function EraCard({ era, active, onSelect }: { era: Era; active: boolean; onSelect: () => void }) {
  const [image, setImage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchSummary(era.heroTitle).then((s) => {
      if (!cancelled && s?.thumbnail) setImage(s.thumbnail);
    });
    return () => {
      cancelled = true;
    };
  }, [era.heroTitle]);

  return (
    <button
      className={`era-card${active ? ' active' : ''}`}
      style={{ ['--era-hue' as string]: era.hue }}
      onClick={onSelect}
    >
      <div className="era-card-media">
        {image && <img src={image} alt="" loading="lazy" />}
      </div>
      <div className="era-card-body">
        <span className="era-card-range">
          {formatYear(era.from)} – {formatYear(era.to)}
        </span>
        <span className="era-card-name">{era.name}</span>
      </div>
    </button>
  );
}

export function RecommendedRail({ activeEraId, onSelectEra }: Props) {
  return (
    <section className="recommended">
      <h2 className="recommended-title">Recommended voyages</h2>
      <div className="era-rail">
        {ERAS.map((era) => (
          <EraCard
            key={era.id}
            era={era}
            active={era.id === activeEraId}
            onSelect={() => onSelectEra(era)}
          />
        ))}
      </div>
    </section>
  );
}
