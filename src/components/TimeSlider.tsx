import { useMemo } from 'react';
import type { Timescale } from '../lib/timescale';
import { MAX_YEAR, formatYear } from '../lib/timescale';

const STEPS = 10000;
// -2999 astronomical = 3000 BCE
const TICK_YEARS = [-2999, 0, 1000, 1500, 1900, MAX_YEAR];

interface Props {
  pos: number;
  year: number;
  eraName: string | null;
  playing: boolean;
  timescale: Timescale;
  onScrub: (pos: number) => void;
  onTogglePlay: () => void;
  onStep: (direction: -1 | 1) => void;
}

export function TimeSlider({ pos, year, eraName, playing, timescale, onScrub, onTogglePlay, onStep }: Props) {
  const sparkline = useMemo(() => {
    const n = 240;
    const points: string[] = [`0,40`];
    for (let i = 0; i <= n; i++) {
      const p = i / n;
      const d = timescale.densityAt(timescale.posToYear(p));
      points.push(`${(p * 1000).toFixed(1)},${(40 - d * 38).toFixed(1)}`);
    }
    points.push(`1000,40`);
    return points.join(' ');
  }, [timescale]);

  const ticks = useMemo(
    () =>
      TICK_YEARS.map((y) => ({
        year: y,
        pos: timescale.yearToPos(y),
        label: y === 0 ? '1 CE' : formatYear(y),
      })),
    [timescale]
  );

  return (
    <div className="time-slider">
      <div className="time-slider-readout">
        <button
          className="voyage-btn"
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause voyage' : 'Start voyage'}
          title={playing ? 'Pause voyage' : 'Voyage forward through time'}
        >
          {playing ? '❚❚' : '▶'}
        </button>
        <div className="time-slider-year" aria-live="polite">
          {formatYear(year)}
        </div>
        {eraName && <div className="era-chip">{eraName}</div>}
        <div className="time-slider-steppers">
          <button onClick={() => onStep(-1)} aria-label="Step back in time">←</button>
          <button onClick={() => onStep(1)} aria-label="Step forward in time">→</button>
        </div>
      </div>

      <div className="time-slider-track">
        <svg className="density-spark" viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden>
          <polygon points={sparkline} />
        </svg>
        <input
          type="range"
          min={0}
          max={STEPS}
          value={Math.round(pos * STEPS)}
          onChange={(e) => onScrub(Number(e.currentTarget.value) / STEPS)}
          aria-label="Year in history"
        />
        <div className="time-slider-ticks" aria-hidden>
          {ticks.map((t) => (
            <span key={t.year} className="tick" style={{ left: `${t.pos * 100}%` }}>
              {t.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
