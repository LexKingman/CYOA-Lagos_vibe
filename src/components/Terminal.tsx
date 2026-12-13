import type { StoryNode } from "../engine/types";
import { storyMeta } from "../story";
import { renderInlineText } from "../lib/inlineText";

export function Terminal({
  node,
  actTitle,
  privileges,
  onRewind,
  onRestart,
  onTerminalLink,
  onOpenStore,
  rewindBusy
}: {
  node: StoryNode;
  actTitle: string;
  privileges: boolean;
  onRewind: () => void;
  onRestart: () => void;
  onTerminalLink: () => void;
  onOpenStore: () => void;
  rewindBusy: boolean;
}) {
  const gameover = node.kind === "gameover";
  const epilogue = node.presentation === "epilogue";
  const canRewind = privileges || !gameover;

  return (
    <div
      className={
        epilogue
          ? "terminal terminal--epilogue"
          : gameover
            ? "terminal terminal--gameover"
            : "terminal terminal--ending"
      }
    >
      <div className="terminal-inner" key={node.id}>
        <p className="kicker">{epilogue ? "Epilogue" : gameover ? "A dead end" : "An ending"}</p>
        <h1 className="terminal-title" tabIndex={-1} data-scene-title>
          {renderInlineText(node.title)}
        </h1>
        {node.epitaph && <p className="epitaph">{node.epitaph}</p>}
        <div className="terminal-prose">
          {node.text.split(/\n\s*\n/).map((p, i) => (
            <p key={i} className="para">
              {renderInlineText(p.trim())}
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
          {node.terminalLink ? (
            <button type="button" className="btn" onClick={onTerminalLink}>
              {node.terminalLink.label}
            </button>
          ) : (
            <button type="button" className={canRewind ? "btn" : "btn btn--quiet"} onClick={onRestart}>
              Begin again
            </button>
          )}
        </div>

        {gameover && !privileges && !epilogue && !node.terminalLink && (
          <p className="terminal-note">
            A dead end ends the run. Full privileges let you step back from one instead.
          </p>
        )}
        {epilogue && (
          <p className="terminal-note">
            This epilogue closes this route. You can begin again to explore another path.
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
