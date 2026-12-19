import { useEffect, useRef, useState } from "react";
import type { StoryNode, Choice, AudioCue } from "../engine/types";
import { CueParagraph } from "./Media";
import { renderInlineText } from "../lib/inlineText";

export function Paragraphs({
  text,
  dropCap,
  cues = [],
  nodeId = ""
}: {
  text: string;
  dropCap: boolean;
  cues?: AudioCue[];
  nodeId?: string;
}) {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return (
    <>
      {paras.map((p, i) =>
        cues.length ? (
          <CueParagraph
            key={i}
            text={p}
            paragraphIndex={i}
            cues={cues}
            dropCap={dropCap && i === 0}
            nodeId={nodeId}
          />
        ) : (
          i === 0 && nodeId === "page-10" ? (
            <aside key={i} className="fourth-wall-note" aria-label="A note from the editor">
              <p className="para"><em>{renderInlineText(p.replace(/^<em>|<\/em>$/g, ""))}</em></p>
            </aside>
          ) : (
            <p key={i} className={dropCap && i === 0 ? "para drop-cap" : "para"}>
              {renderInlineText(p)}
            </p>
          )
        )
      )}
    </>
  );
}

interface ChoiceListProps {
  choices: Choice[];
  onChoose: (target: string) => void;
  busy: boolean;
  vatarDesign?: boolean;
}

export function ChoiceList({ choices, onChoose, busy, vatarDesign = false }: ChoiceListProps) {
  const ref = useRef<HTMLUListElement>(null);
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const transitionTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (transitionTimer.current !== null) window.clearTimeout(transitionTimer.current);
  }, []);

  const selectChoice = (target: string) => {
    if (busy || selectedTarget !== null) return;
    setSelectedTarget(target);
    transitionTimer.current = window.setTimeout(() => onChoose(target), vatarDesign ? 300 : 0);
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const n = Number(e.key);
      if (!Number.isInteger(n) || n < 1 || n > choices.length) return;
      e.preventDefault();
      selectChoice(choices[n - 1].target);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choices, onChoose, selectedTarget, busy]);

  return (
    <ul className={vatarDesign ? "choices choices--vatar" : "choices"} ref={ref} aria-label="Choices">
      {choices.map((c, i) => (
        <li key={c.id ?? `${c.target}-${i}`}>
          <button
            type="button"
            className={`choice-card${selectedTarget === c.target ? " choice-card--selected" : ""}`}
            onClick={() => selectChoice(c.target)}
            disabled={busy || selectedTarget !== null}
          >
            <span className="choice-key" aria-hidden="true">
              {i + 1}
            </span>
            <span className="choice-label">{renderInlineText(c.label)}</span>
            <svg className="choice-arrow" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M4 10h11M10.5 5.5 15 10l-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SceneHeading({ node, actTitle, vatarDesign = false }: { node: StoryNode; actTitle: string; vatarDesign?: boolean }) {
  return (
    <header className={vatarDesign ? "scene-head scene-head--vatar" : "scene-head"}>
      <p className="kicker">
        {node.presentation === "fourth-wall" ? "Fourth-wall interlude" : actTitle}
      </p>
      {vatarDesign && <span className="scene-page-marker">FIELD NOTE · {node.id.replace(/^page-/i, "PAGE ")}</span>}
      <h1 className="scene-title" tabIndex={-1} data-scene-title>
        {renderInlineText(node.title)}
      </h1>
    </header>
  );
}
