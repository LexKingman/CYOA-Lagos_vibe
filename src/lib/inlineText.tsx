import type { ReactNode } from "react";

/**
 * Render the story's tiny, safe inline-markup vocabulary.
 * Only explicit <em>...</em> spans are interpreted; all other text remains
 * ordinary React text and is escaped by React (never injected as HTML).
 */
export function renderInlineText(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /<em>([\s\S]*?)<\/em>/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) parts.push(text.slice(cursor, match.index));
    parts.push(<em key={key++}>{match[1]}</em>);
    cursor = pattern.lastIndex;
  }

  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}
