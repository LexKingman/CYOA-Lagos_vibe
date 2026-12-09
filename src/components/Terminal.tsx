import type { StoryNode } from "../engine/types";
import { storyMeta } from "../story";

export function Terminal({
  node,
  actTitle,
  privileges,
  onRewind,
  onRestart,
  onOpenStore,
  rewindBusy
}: {
  node: StoryNode;
  actTitle: string;
  privileges: boolean;
  onRewind: () => void;
  onRestart: () => void;
  onOpenStore: () => void;
  rewindBusy: boolean;
}) {
  const gameover = node.kind === "gameover";
  const canRewind = privileges || !gameover;

  return (
    <div className={gameover ? "terminal terminal--gameover" : "terminal terminal--ending"}>
      <div className="terminal-inner" key={node.id}>
        <p className="kicker">{gameover ? "A dead end" : "An ending"}</p>
        <h1 className="terminal-title" tabIndex={-1} data-scene-title>
          {node.title}
        </h1>
        {node.epitaph && <p className="epitaph">{node.epitaph}</p>}
        <div className="terminal-prose">
          {node.text.split(/\n\s*\n/).map((p, i) => (
            <p key={i} className="para">
              {p.trim()}
            </p>
          ))}
        </div>
        <p className="terminal-meta">
          {actTitle} · {storyMeta.title}
        </p>

        <div className="terminal-actions">
          {canRewind ? (
            <button type="button" className="btn btn--primary" onClick={onRewind} disabled={rewindBusy}>
              {rewindBusy ? "Rewinding…" : privileges ? "Rewind one choice" : "Go back one choice"}
            </button>
          ) : (
            <button type="button" className="btn btn--primary" onClick={onOpenStore}>
              Unlock rewinds
            </button>
          )}
          <button type="button" className={canRewind ? "btn" : "btn btn--quiet"} onClick={onRestart}>
            Begin again
          </button>
        </div>

        {gameover && !privileges && (
          <p className="terminal-note">
            A dead end ends the run. Full privileges let you step back from one instead.
          </p>
        )}
        {!gameover && (
          <p className="terminal-note">
            Thank you for reading. If it stayed with you, a tip goes straight to the writer.
          </p>
        )}
      </div>
    </div>
  );
}
