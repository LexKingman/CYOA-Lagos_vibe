import { storyMeta } from "../story";

export function ChapterBar({
  currentAct,
  privileges,
  onJump,
  onLocked
}: {
  currentAct: string | undefined;
  privileges: boolean;
  onJump: (actId: string) => void;
  onLocked: () => void;
}) {
  return (
    <nav className="chapter-bar" aria-label="Chapters">
      {storyMeta.acts.map((act, i) => {
        const current = act.id === currentAct;
        return (
          <button
            key={act.id}
            type="button"
            className={current ? "chapter-btn chapter-btn--current" : "chapter-btn"}
            aria-current={current ? "true" : undefined}
            onClick={() => (current ? undefined : privileges ? onJump(act.id) : onLocked())}
          >
            <span className="chapter-num">{i + 1}</span>
            <span className="chapter-name">{act.title}</span>
            {!privileges && !current && (
              <svg className="chapter-lock" viewBox="0 0 20 20" width="12" height="12" aria-hidden="true">
                <rect x="4.5" y="9" width="11" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <path d="M7 9V6.8a3 3 0 0 1 6 0V9" fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            )}
          </button>
        );
      })}
    </nav>
  );
}

export function HintBulb({
  privileges,
  hasHint,
  hint,
  loading,
  onReveal,
  onClose,
  onLocked
}: {
  privileges: boolean;
  hasHint: boolean | null;
  hint: string | null;
  loading: boolean;
  onReveal: () => void;
  onClose: () => void;
  onLocked: () => void;
}) {
  return (
    <div className="hint-wrap">
      <button
        type="button"
        className="icon-btn hint-btn"
        aria-label={hint !== null ? "Close hint" : "Show a hint for this page"}
        aria-expanded={hint !== null}
        onClick={() => (privileges ? onReveal() : onLocked())}
        disabled={loading}
      >
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path
            d="M10 2.5a5 5 0 0 0-3 9v2.2c0 .5.4.8.9.8h4.2c.5 0 .9-.3.9-.8V11.5a5 5 0 0 0-3-9Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path d="M8 17.2h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          {!privileges && (
            <circle cx="15.2" cy="15.2" r="3" fill="var(--paper)" stroke="currentColor" strokeWidth="1.2" />
          )}
        </svg>
      </button>
      {hint !== null && (
        <div className="hint-pop" role="status">
          <button type="button" className="hint-close" onClick={onClose} aria-label="Close hint">×</button>
          {hasHint && hint ? hint : "Nothing to nudge at on this page."}
        </div>
      )}
    </div>
  );
}
