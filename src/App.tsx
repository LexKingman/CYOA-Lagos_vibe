import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { reduce, createInitialState, isTerminal, offeredChoices } from "./engine/reducer";
import type { GameState } from "./engine/types";
import { getNode, storyMeta, actTitle, entryForAct, bootStory } from "./story";
import {
  clearSave,
  loadPrefs,
  loadSave,
  saveGame,
  savePrefs,
  type Prefs,
  type SaveRecord
} from "./lib/saves";
import { api, ensureSession, type Catalog, type Entitlements } from "./lib/api";
import { ChoiceList, Paragraphs, SceneHeading } from "./components/Prose";
import { Terminal } from "./components/Terminal";
import { StoreSheet, SettingsSheet } from "./components/Sheets";
import { ChapterBar, HintBulb } from "./components/ChapterBar";
import { UpdatePrompt, IosHint } from "./components/Pwa";
import { PageImage, PageVideo } from "./components/Media";
import { audio, installAudioUnlock } from "./lib/audio";
import { AchievementPopup } from "./components/AchievementPopup";

type SheetKind = "store" | "settings" | null;

const ctx = { getNode, start: storyMeta.start };
const BOOK_TITLE = storyMeta.title;

function recordFor(state: GameState): SaveRecord {
  const node = getNode(state.nodeId);
  return {
    id: "save",
    name: "Your place",
    state,
    updatedAt: Date.now(),
    nodeTitle: node?.title ?? "Unknown scene",
    actTitle: actTitle(node?.act)
  };
}

export default function App() {
  const [game, dispatch] = useReducer(
    (state: GameState, action: Parameters<typeof reduce>[1]) => reduce(state, action, ctx),
    null as unknown as GameState,
    () => createInitialState(storyMeta.start)
  );
  const [started, setStarted] = useState(false);
  const [bootState, setBootState] = useState<"loading" | "ready" | "failed">("loading");
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [ent, setEnt] = useState<Entitlements | null>(null);
  const [busySku, setBusySku] = useState<string | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rewindBusy, setRewindBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const [muted, setMuted] = useState(audio.isMuted());
  const [soundUnlocked, setSoundUnlocked] = useState(audio.isUnlocked());

  const depth = useRef(0);
  const lastRevision = useRef(game.revision);
  const saved = useRef<SaveRecord | null>(loadSave());
  const privileges = ent?.privileges ?? false;

  /* Audio needs one real gesture before it may play. */
  useEffect(() => installAudioUnlock(), []);

  useEffect(() => {
    if (soundUnlocked) return;
    const check = setInterval(() => {
      if (audio.isUnlocked()) {
        setSoundUnlocked(true);
        clearInterval(check);
      }
    }, 400);
    return () => clearInterval(check);
  }, [soundUnlocked]);

  /* Leaving a page silences whatever was playing from it. */
  useEffect(() => {
    audio.stopAll();
  }, [game.nodeId]);

  useEffect(() => {
    let live = true;
    bootStory().then(
      () => live && setBootState("ready"),
      () => live && setBootState("failed")
    );
    return () => {
      live = false;
    };
  }, []);

  const node = getNode(game.nodeId);
  const terminal = node ? isTerminal(node) : false;
  const choices = useMemo(() => offeredChoices(game, ctx), [game]);
  const currentAct = node?.act;

  /* Theme: only readers with privileges may change it; everyone else follows the device. */
  useEffect(() => {
    const root = document.documentElement;
    const effective = privileges ? prefs.theme : "system";
    if (effective === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", effective);
    root.dataset.motion = prefs.reduceMotion ? "reduced" : "full";
    savePrefs(prefs);
    const meta = document.querySelector('meta[name="theme-color"]');
    const dark =
      effective === "dark" ||
      (effective === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (meta) meta.setAttribute("content", dark ? "#14120f" : "#f4efe4");
  }, [prefs, privileges]);

  useEffect(() => {
    document.documentElement.dataset.act = currentAct ?? "act-1";
  }, [currentAct]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const e = await ensureSession();
        if (live && e) setEnt(e);
        const c = await api.catalog();
        if (live) setCatalog(c);
      } catch {
        if (live) setNotice("Tips are unreachable right now. The whole story still reads offline.");
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  /* Browser back retraces choices, but only while rewinding is allowed. */
  useEffect(() => {
    history.replaceState({ depth: 0 }, "");
    function onPop(e: PopStateEvent) {
      const d = (e.state as { depth?: number } | null)?.depth;
      const atDeadEnd = node?.kind === "gameover";
      if (typeof d === "number" && d < depth.current && !atDeadEnd) {
        const steps = depth.current - d;
        for (let i = 0; i < steps; i++) dispatch({ type: "BACK" });
        depth.current = d;
      } else {
        history.pushState({ depth: depth.current }, "");
        if (atDeadEnd) setSheet("store");
      }
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [node?.kind]);

  /* Autosave: one save. A dead end is a dead end, so it is not overwritten there. */
  useEffect(() => {
    if (!started || !node) return;
    if (node.kind === "gameover" && !privileges) return;
    const rec = recordFor(game);
    saveGame(rec);
    saved.current = rec;
  }, [game, node, started, privileges]);

  /* Focus and scroll to new prose on every transition */
  useEffect(() => {
    if (!started) return;
    if (lastRevision.current === game.revision) return;
    lastRevision.current = game.revision;
    document.querySelector<HTMLElement>("[data-scene-title]")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "auto" });
    setHint(null);
  }, [game.revision, started]);

  const pushDepth = () => {
    depth.current += 1;
    history.pushState({ depth: depth.current }, "");
  };

  const choose = (target: string) => {
    if (!getNode(target)) return;
    dispatch({ type: "CHOOSE", target });
    pushDepth();
  };

  const continuePage = () => {
    if (!node?.continuation || !getNode(node.continuation.target)) return;
    dispatch({ type: "CONTINUE" });
    pushDepth();
  };

  const followTerminalLink = () => {
    const target = node?.terminalLink?.target;
    if (!target || !getNode(target)) return;
    dispatch({ type: "TERMINAL_LINK", target });
    pushDepth();
  };

  const back = () => {
    if (game.history.length <= 1) return;
    if (node?.kind === "gameover" && !privileges) {
      setSheet("store");
      return;
    }
    if (depth.current > 0) window.history.back();
    else dispatch({ type: "BACK" });
  };

  const resetRun = () => {
    depth.current = 0;
    history.replaceState({ depth: 0 }, "");
    dispatch({ type: "RESET" });
  };

  const startNew = () => {
    clearSave();
    saved.current = null;
    resetRun();
    setStarted(true);
  };

  const continueSaved = () => {
    const rec = saved.current;
    if (!rec) return startNew();
    dispatch({ type: "HYDRATE", state: rec.state });
    depth.current = 0;
    history.replaceState({ depth: 0 }, "");
    setStarted(true);
  };

  const rewind = async () => {
    if (rewindBusy) return;
    if (node?.kind === "gameover" && !privileges) {
      setSheet("store");
      return;
    }
    setRewindBusy(true);
    try {
      const e = await api.spendRewind();
      setEnt(e);
      if (depth.current > 0) window.history.back();
      else dispatch({ type: "BACK" });
    } catch {
      setStoreError("That rewind could not be confirmed. Check your connection.");
      setSheet("store");
    } finally {
      setRewindBusy(false);
    }
  };

  const jumpToAct = (actId: string) => {
    const target = entryForAct(actId);
    if (!target) return;
    dispatch({ type: "JUMP", target });
    pushDepth();
  };

  const revealHint = async () => {
    if (!node) return;
    setHintLoading(true);
    try {
      const { hint: text } = await api.hint(node.id);
      setHint(text);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 404) setHint("");
      else if (status === 402) setSheet("store");
      else setNotice("The hint could not be fetched. It will work offline only if you have loaded it before.");
    } finally {
      setHintLoading(false);
    }
  };

  const buy = async (skuId: string, email: string, consent: boolean) => {
    setBusySku(skuId);
    setStoreError(null);
    try {
      const checkout = await api.checkout({ skuId, email: email || undefined, consent });
      if (checkout.provider === "stub") {
        setEnt(await api.stubComplete(checkout.reference));
        setNotice("Test payment complete.");
        setSheet(null);
      } else {
        window.location.assign(checkout.url);
      }
    } catch (err) {
      const status = (err as { status?: number }).status;
      setStoreError(
        status === 501
          ? "Bachs keys are configured, but the live checkout call is not wired yet."
          : status === 400
            ? "Check the email and the consent box, then try again."
            : "The checkout could not be created. Try again in a moment."
      );
    } finally {
      setBusySku(null);
    }
  };

  const restore = async (code: string) => {
    setBusySku("restore");
    setStoreError(null);
    try {
      setEnt(await api.restore(code));
      setNotice("Purchase restored on this device.");
      setSheet(null);
    } catch {
      setStoreError("No purchase matches that code.");
    } finally {
      setBusySku(null);
    }
  };

  const completeStub = async (ref: string) => {
    setBusySku("stub");
    try {
      setEnt(await api.stubComplete(ref));
      const url = new URL(window.location.href);
      url.searchParams.delete("checkout");
      url.searchParams.delete("ref");
      history.replaceState({ depth: depth.current }, "", url.pathname + url.search);
      setNotice("Test payment complete.");
    } catch {
      setStoreError("That checkout reference is no longer valid.");
    } finally {
      setBusySku(null);
    }
  };

  if (bootState === "failed") {
    return (
      <div className="title-screen">
        <div className="title-inner">
          <p className="kicker">{BOOK_TITLE}</p>
          <h1 className="title-display">The story did not load</h1>
          <p className="title-deck">
            The text could not be read. Check your connection, then reload. Once it has loaded here,
            it works offline.
          </p>
          <button type="button" className="btn btn--primary btn--wide" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }

  if (bootState === "loading") {
    return (
      <div className="title-screen">
        <div className="title-inner" aria-busy="true">
          <p className="kicker">{BOOK_TITLE}</p>
          <div className="skeleton skeleton-title" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line skeleton-line--short" />
        </div>
      </div>
    );
  }

  if (!started) {
    return (
      <div className="title-screen">
        <div className="title-inner">
          <p className="kicker">A choose-your-own-adventure novel</p>
          <h1 className="title-display">{BOOK_TITLE}</h1>
          <p className="title-deck">
            One night a year, the town of Kesh gives its light to the market, and someone has to
            carry it down to the water. This is the night you arrive.
          </p>
          <div className="title-actions">
            <button type="button" className="btn btn--primary btn--wide" onClick={startNew}>
              Begin
            </button>
            {saved.current && (
              <button type="button" className="btn btn--wide" onClick={continueSaved}>
                Continue · {saved.current.nodeTitle}
              </button>
            )}
          </div>
          <p className="title-note">
            Every chapter is free. Works offline once loaded. Your place saves itself, and going back
            is free until a dead end.
          </p>
        </div>
        <IosHint />
      </div>
    );
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#prose">
        Skip to the story
      </a>
      <UpdatePrompt />
      <AchievementPopup nodeId={game.nodeId} enabled={started} />
      <header className="topbar">
        <button
          type="button"
          className="icon-btn"
          onClick={back}
          disabled={game.history.length <= 1}
          aria-label="Go back one choice"
        >
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M16 10H5M9.5 5.5 5 10l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="btn-label">Back</span>
        </button>
        <span className="wordmark">{BOOK_TITLE}</span>
        {node && !terminal && (
          <HintBulb
            privileges={privileges}
            hasHint={hint === null ? null : hint.length > 0}
            hint={hint || null}
            loading={hintLoading}
            onReveal={revealHint}
            onLocked={() => setSheet("store")}
          />
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={muted ? "Turn sound on" : "Turn sound off"}
          aria-pressed={!muted}
          onClick={() => {
            const next = !muted;
            audio.setMuted(next);
            setMuted(next);
          }}
        >
          {muted ? (
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
              <path d="M4 8h2.5L10 5v10L6.5 12H4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="M13 7.5l4 5M17 7.5l-4 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
              <path d="M4 8h2.5L10 5v10L6.5 12H4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="M13 7a4 4 0 0 1 0 6M15.5 5a7 7 0 0 1 0 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
            </svg>
          )}
        </button>
        <button type="button" className="icon-btn" onClick={() => setSheet("store")}>
          Support
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setSheet("settings")}
          aria-label="Reading settings"
        >
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <circle cx="10" cy="10" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10 3v2M10 15v2M3 10h2M15 10h2M5.05 5.05l1.4 1.4M13.55 13.55l1.4 1.4M14.95 5.05l-1.4 1.4M6.45 13.55l-1.4 1.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <ChapterBar
        currentAct={currentAct}
        privileges={privileges}
        onJump={jumpToAct}
        onLocked={() => {
          setStoreError("Jumping between chapters is part of full privileges.");
          setSheet("store");
        }}
      />

      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" className="notice-close" onClick={() => setNotice(null)} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      <main className="main" id="prose">
        {!node ? (
          <div className="missing-scene">
            <h1 className="scene-title">This page is missing</h1>
            <p className="para">The save points at a scene the story no longer has. Start again.</p>
            <button type="button" className="btn btn--primary" onClick={startNew}>
              Begin again
            </button>
          </div>
        ) : terminal ? (
          <Terminal
            node={node}
            actTitle={actTitle(node.act)}
            privileges={privileges}
            onRewind={rewind}
            onRestart={startNew}
            onTerminalLink={followTerminalLink}
            onOpenStore={() => {
              setStoreError("A dead end ends the run. Full privileges let you rewind out of one.");
              setSheet("store");
            }}
            rewindBusy={rewindBusy}
          />
        ) : (
          <article
            className={node.presentation ? "scene scene--" + node.presentation : "scene"}
            key={game.revision}
          >
            <SceneHeading node={node} actTitle={actTitle(node.act)} />
            {node.media?.image && <PageImage image={node.media.image} />}
            {node.media?.video && <PageVideo video={node.media.video} />}
            <div className="prose">
              <Paragraphs
                text={node.text}
                dropCap={Boolean(node.opening)}
                cues={node.media?.audio ?? []}
                nodeId={node.id}
              />
            </div>
            {node.continuation ? (
              <div className="continue-block">
                <button type="button" className="continue-button" onClick={continuePage}>
                  <span>{node.continuation.label ?? "Continue"}</span>
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M4 10h11M10.5 5.5 15 10l-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </div>
            ) : choices.length > 0 ? (
              <div className="choice-block">
                <p className="choice-prompt">
                  What do you do? <span className="quiet">Press 1–{Math.min(choices.length, 9)}</span>
                </p>
                <ChoiceList choices={choices} onChoose={choose} busy={false} />
              </div>
            ) : null}
          </article>
        )}
      </main>

      {sheet === "store" && (
        <StoreSheet
          catalog={catalog}
          entitlements={ent}
          onBuy={buy}
          onRestore={restore}
          onStubRef={completeStub}
          onClose={() => {
            setSheet(null);
            setStoreError(null);
          }}
          busy={busySku}
          error={storeError}
        />
      )}
      {sheet === "settings" && (
        <SettingsSheet
          theme={prefs.theme}
          reduceMotion={prefs.reduceMotion}
          privileges={privileges}
          onTheme={(t) => setPrefs((p) => ({ ...p, theme: t }))}
          onReduceMotion={(v) => setPrefs((p) => ({ ...p, reduceMotion: v }))}
          onClose={() => setSheet(null)}
        />
      )}
      <IosHint />
    </div>
  );
}
