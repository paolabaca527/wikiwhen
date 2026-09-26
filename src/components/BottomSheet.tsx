import { useState, type ReactNode } from 'react';

interface Props {
  /** Shown on the handle when collapsed, e.g. "60 events in 1969". */
  summary: string;
  children: ReactNode;
}

/**
 * Phone-only slide-up panel. Below 760px the side panel is hidden, which
 * would otherwise leave a phone with a globe and nothing to read — and shared
 * links mostly get opened on phones.
 */
export function BottomSheet({ summary, children }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className={`bottom-sheet${open ? ' open' : ''}`}>
      <button
        className="bottom-sheet-handle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="bottom-sheet-grip" aria-hidden />
        <span>{summary}</span>
        <span aria-hidden>{open ? '▾' : '▴'}</span>
      </button>
      {open && <div className="bottom-sheet-body">{children}</div>}
    </div>
  );
}
