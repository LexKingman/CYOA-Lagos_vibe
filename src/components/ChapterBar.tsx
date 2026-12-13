import { useMemo, useState } from "react";
import type { StoryNode } from "../engine/types";

function pageNumber(id: string): string {
  return id.match(/\\d+/)?.[0] ?? id;
}

function plainTitle(title: string): string {
  return title.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").trim();
}

export function ChapterBar({
  nodes,
  currentPage,
  privileges,
  onJump,
  onLocked
}: {
  nodes: StoryNode[];
  currentPage: string;
  privileges: boolean;
  onJump: (nodeId: string) => void;
  onLocked: () => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return nodes;
    return nodes.filter((node) =>
      `page ${pageNumber(node.id)} ${plainTitle(node.title)}`.toLocaleLowerCase().includes(q)
    );
  }, [nodes, query]);

  return (
    <section className="page-menu" aria-label="Story pages">
      <label className="page-menu-search">
        <span className="quiet">Find a page</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search page number or title"
          aria-label="Search story pages"
        />
      </label>
      <p className="page-menu-count">{filtered.length} of {nodes.length} pages</p>
      <nav className="chapter-bar page-menu-list" aria-label="Story pages">
        {filtered.map((node) => {
          const current = node.id === currentPage;
          return (
            <button
              key={node.id}
              type="button"
              className={current ? "chapter-btn chapter-btn--current" : "chapter-btn"}
              aria-current={current ? "page" : undefined}
              onClick={() => {
                if (current) return;
                if (privileges) onJump(node.id);
                else onLocked();
              }}
            >
              <span className="chapter-num">{pageNumber(node.id)}</span>
              <span className="chapter-name">{plainTitle(node.title)}</span>
              {!privileges && !current && (
                <svg className="chapter-lock" viewBox="0 0 20 20" width="12" height="12" aria-hidden="true">
                  <rect x="4.5" y="9" width="11" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M7 9V6.8a3 3 0 0 1 6 0V9" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              )}
            </button>
          );
        })}
        {filtered.length === 0 && <p className="empty-note">No pages match that search.</p>}
      </nav>
    </section>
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
