import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { reduce, createInitialState, isTerminal, offeredChoices } from "./engine/reducer";
import type { GameState } from "./engine/types";
import { getNode, storyMeta, actTitle, bootStory, allStoryNodes } from "./story";
import {
  clearSave,
  loadPrefs,
  loadSave,
  loadVatarTheme,
  saveVatarTheme,
  saveGame,
  savePrefs,
  type Prefs,
  type SaveRecord
} from "./lib/saves";
import { api, ensureSession, type Catalog, type Entitlements, type ReaderAccount } from "./lib/api";
import { AccountSheet } from "./components/AccountSheet";
import { ChoiceList, Paragraphs, SceneHeading } from "./components/Prose";
import { Terminal } from "./components/Terminal";
import { StoreSheet, SettingsSheet, MenuSheet } from "./components/Sheets";
import { HintBulb } from "./components/ChapterBar";
import { UpdatePrompt, IosHint } from "./components/Pwa";
import { PageImage, PageVideo } from "./components/Media";
import { audio, installAudioUnlock } from "./lib/audio";
import { AchievementPopup } from "./components/AchievementPopup";
import { claimVatarPurchase, initVatar, isVatarBuild, vatarEntitlements } from "./lib/vatar";
const VATAR_PRODUCT_ID = import.meta.env.VITE_VATAR_FULL_ACCESS_PRODUCT_ID || "full_privileges";

type SheetKind = "store" | "settings" | "menu" | "account" | null;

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
  const [account, setAccount] = useState<ReaderAccount | null>(null);
  const [busySku, setBusySku] = useState<string | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [restoreCodeFromPayment, setRestoreCodeFromPayment] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rewindBusy, setRewindBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const [muted, setMuted] = useState(audio.isMuted());
  const [soundUnlocked, setSoundUnlocked] = useState(audio.isUnlocked());
  const [vatarPlayer, setVatarPlayer] = useState<{ name: string; avatar: string | null } | null>(null);
  const [vatarTheme, setVatarTheme] = useState<"dark" | "light">("dark");
  const [vatarThemeOverride, setVatarThemeOverride] = useState<Prefs["theme"] | null>(() => loadVatarTheme());
  const [vatarShopOpen, setVatarShopOpen] = useState(false);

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

  /* Theme: readers without privileges use the dark default; full privileges unlock theme selection. */
  useEffect(() => {
    const root = document.documentElement;
    const effective = isVatarBuild ? (vatarThemeOverride ?? vatarTheme) : privileges ? prefs.theme : "dark";
    if (effective === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", effective);
    root.dataset.motion = prefs.reduceMotion ? "reduced" : "full";
    savePrefs(prefs);
    if (isVatarBuild) saveVatarTheme(vatarThemeOverride);
    const meta = document.querySelector('meta[name="theme-color"]');
    const dark =
      effective === "dark" || effective === "cia" ||
      (effective === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (meta) meta.setAttribute("content", dark ? "#14120f" : "#f4efe4");
  }, [prefs, privileges, vatarTheme, vatarThemeOverride]);

  useEffect(() => {
    document.documentElement.dataset.act = currentAct ?? "act-1";
  }, [currentAct]);

  useEffect(() => {
    if (!isVatarBuild) return;
    let live = true;
    let offPurchase: (() => void) | undefined;
    let offPause: (() => void) | undefined;
    let offResume: (() => void) | undefined;
    let offTheme: (() => void) | undefined;
    void initVatar().then(async ({ player, theme }) => {
      if (!live || !window.Vatar) return;
      setVatarPlayer({ name: player.name, avatar: player.avatar });
      setVatarTheme(theme);
      document.documentElement.setAttribute("data-theme", theme);
      const access = await vatarEntitlements();
      if (live) setEnt({ privileges: access.privileges, lifetimeCents: 0, restoreCodes: [] });
      const sdk = window.Vatar;
      const claim = async (purchase: { purchaseId: string }) => {
        const result = await claimVatarPurchase(purchase.purchaseId);
        if (live && result.privileges) {
          const latest = await vatarEntitlements();
          setEnt({ privileges: latest.privileges, lifetimeCents: 0, restoreCodes: [] });
          setNotice("Your Vatar purchase has been verified and delivered.");
        }
      };
      offPurchase = sdk.onPurchase((purchase) => { void claim(purchase).catch(() => setNotice("Your purchase is awaiting server verification. Please reopen the game shortly.")); });
      let wasMuted = audio.isMuted();
      offPause = sdk.onPause(() => { wasMuted = audio.isMuted(); audio.setMuted(true); });
      offResume = sdk.onResume(() => audio.setMuted(wasMuted));
      offTheme = sdk.onTheme((next) => { setVatarTheme(next); document.documentElement.setAttribute("data-theme", next); });
      const pending = await sdk.purchases();
      for (const purchase of pending) await claim(purchase).catch(() => undefined);
    }).catch(() => { if (live) setNotice("Open this game from the Vatar Games player to establish your player session."); });
    return () => { live = false; offPurchase?.(); offPause?.(); offResume?.(); offTheme?.(); };
  }, []);

  useEffect(() => {
    if (isVatarBuild) return;
    let live = true;
    const query = new URLSearchParams(window.location.search);
    const paymentReturned = query.get("payment") === "success";
    const emailVerification = query.get("email_verified");
    if (paymentReturned || emailVerification) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("payment");
      cleanUrl.searchParams.delete("email_verified");
      window.history.replaceState(null, "", cleanUrl.pathname + cleanUrl.search);
      if (paymentReturned) setNotice("Payment returned successfully. Confirming it with the payment provider…");
      else if (emailVerification === "success") setNotice("Your email address has been verified.");
      else setNotice("That verification link is invalid or has expired. You can request a new one from your account.");
    }
    void ensureSession().then(async (e) => {
      if (!live || !e) return;
      setEnt(e);
      const accountResult = await api.account().catch(() => null);
      if (!live) return;
      if (accountResult?.account.email) {
        const remote = await api.progress().catch(() => ({ progress: null }));
        if (!live) return;
        const local = saved.current;
        if (remote.progress && (!local || Date.parse(remote.progress.updatedAt) > local.updatedAt)) {
          dispatch({ type: "HYDRATE", state: remote.progress.state });
          const record = recordFor(remote.progress.state);
          saveGame(record);
          saved.current = record;
          setStarted(true);
          setNotice("Your reading progress was restored from your account.");
        } else if (local) {
          await api.saveProgress(storyMeta.id, local.state).catch(() => undefined);
        }
        if (!live) return;
        setAccount(accountResult.account);
      } else if (accountResult) {
        setAccount(accountResult.account);
      }
      if (!paymentReturned) return;

      // The browser may return before Bachs has delivered its signed webhook.
      // Wait for the server-side entitlement before issuing a recovery code.
      let confirmed = e.privileges;
      for (let attempt = 0; !confirmed && attempt < 15 && live; attempt++) {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        if (!live) return;
        const latest = await api.entitlements().catch(() => null);
        if (latest) {
          setEnt(latest);
          confirmed = latest.privileges;
        }
      }
      if (!live) return;
      if (!confirmed) {
        setNotice("Your payment is still being confirmed. Open Support again in a moment; your purchase will appear once confirmation arrives.");
        setSheet("store");
        return;
      }
      if (!accountResult?.account.email) {
        try {
          const result = await api.issueRestoreCode();
          if (!live) return;
          setRestoreCodeFromPayment(result.code);
          setNotice("Payment confirmed. Your recovery code is ready—save it somewhere safe.");
        } catch {
          if (live) setNotice("Payment confirmed. Open Support and choose Create recovery code to secure your purchase.");
        }
      } else {
        setNotice("Payment confirmed. Your purchase is linked to your reader account.");
      }
      if (live) setSheet("store");
    }).catch(() => {
      if (live) setNotice("Reader account services are temporarily unavailable. The story remains readable.");
    });
    void api.catalog().then(
      (c) => { if (live) setCatalog(c); },
      () => { if (live) setNotice("Catalogue prices are temporarily unavailable. Please try again shortly."); }
    );
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (sheet !== "account" || !account?.email) return;
    let live = true;
    void api.account().then((result) => { if (live) setAccount(result.account); }).catch(() => undefined);
    return () => { live = false; };
  }, [sheet, account?.email]);

  /* Autosave every reached node, including game-over screens, so Resume restores the exact state. */
  useEffect(() => {
    if (!started || !node) return;
    const rec = recordFor(game);
    saveGame(rec);
    saved.current = rec;
    if (account?.email) void api.saveProgress(storyMeta.id, game).catch(() => undefined);
  }, [game, node, started, privileges, account?.email]);

  /* Focus and scroll to new prose on every transition */
  useEffect(() => {
    if (!started) return;
    if (lastRevision.current === game.revision) return;
    lastRevision.current = game.revision;
    document.querySelector<HTMLElement>("[data-scene-title]")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "auto" });
    setHint(null);
  }, [game.revision, started]);

  const choose = (target: string) => {
    if (!getNode(target)) return;
    dispatch({ type: "CHOOSE", target });
  };

  const continuePage = () => {
    if (!node?.continuation || !getNode(node.continuation.target)) return;
    dispatch({ type: "CONTINUE" });
  };

  const followTerminalLink = () => {
    const target = node?.terminalLink?.target;
    if (!target || !getNode(target)) return;
    dispatch({ type: "TERMINAL_LINK", target });
  };

  const back = () => {
    if (game.history.length <= 1) return;
    if (node?.kind === "gameover" && !privileges) {
      setSheet("store");
      return;
    }
    dispatch({ type: "BACK" });
  };

  const resetRun = () => {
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
      if (!isVatarBuild) {
        const e = await api.spendRewind();
        setEnt(e);
      }
      dispatch({ type: "BACK" });
    } catch {
      setStoreError("That rewind could not be confirmed. Check your connection.");
      setSheet("store");
    } finally {
      setRewindBusy(false);
    }
  };

  const jumpToPage = (nodeId: string) => {
    if (!getNode(nodeId)) return;
    dispatch({ type: "JUMP", target: nodeId });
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

  const toggleHint = () => {
    if (hint !== null) { setHint(null); return; }
    void revealHint();
  };

  const finishAccountAuth = async (result: Awaited<ReturnType<typeof api.login>>) => {
    // Reconcile local and cloud saves before enabling autosync.
    const remote = await api.progress().catch(() => ({ progress: null }));
    const local = saved.current;
    if (remote.progress && (!local || Date.parse(remote.progress.updatedAt) > local.updatedAt)) {
      dispatch({ type: "HYDRATE", state: remote.progress.state });
      const rec = recordFor(remote.progress.state);
      saveGame(rec);
      saved.current = rec;
      setStarted(true);
      setNotice("Your reading progress was restored from your account.");
    } else if (local) {
      await api.saveProgress(storyMeta.id, local.state).catch(() => undefined);
    }
    setAccount(result.account);
    setEnt({ privileges: result.privileges, lifetimeCents: result.lifetimeCents, restoreCodes: result.restoreCodes });
  };

  const registerAccount = async (email: string, password: string) => {
    const result = await api.register(email, password);
    await finishAccountAuth(result);
    setNotice(result.verificationSent
      ? "Your account has been created. Check your email (including spam) and open the verification link to confirm your address."
      : "Your account has been created, but the verification email could not be sent. Open Reader account and use Resend verification link.");
    return result.verificationSent;
  };
  const loginAccount = async (email: string, password: string) => {
    const result = await api.login(email, password);
    await finishAccountAuth(result);
  };
  const resendVerification = async () => {
    const result = await api.resendVerification();
    if (result.alreadyVerified) {
      const latest = await api.account();
      setAccount(latest.account);
      return false;
    }
    if (!result.sent) throw new Error("The verification email could not be sent. Please try again shortly.");
    return true;
  };
  const logoutAccount = async () => {
    await api.logout();
    setAccount(null);
    const next = await ensureSession();
    setEnt(next);
  };

  const buyVatar = async () => {
    if (!window.Vatar || busySku) return;
    setBusySku(VATAR_PRODUCT_ID);
    setStoreError(null);
    try {
      const purchase = await window.Vatar.purchase(VATAR_PRODUCT_ID);
      const result = await claimVatarPurchase(purchase.purchaseId);
      if (result.privileges) {
        const latest = await vatarEntitlements();
        setEnt({ privileges: latest.privileges, lifetimeCents: 0, restoreCodes: [] });
        setVatarShopOpen(false);
        setNotice("Your Vatar purchase has been verified and delivered.");
      }
    } catch (error) {
      setStoreError(error instanceof Error ? error.message : "The Vatar purchase could not be completed.");
    } finally { setBusySku(null); }
  };

  const buy = async (skuId: string, email: string, consent: boolean, amount?: string) => {
    setBusySku(skuId);
    setStoreError(null);
    try {
      const checkout = await api.checkout({ skuId, amount, email: email || undefined, consent });
      if (checkout.provider === "stub") {
        setEnt(await api.stubComplete(checkout.reference));
        setNotice("Test payment complete.");
        setSheet(null);
      } else {
        window.location.assign(checkout.url);
      }
    } catch (err) {
      setStoreError(err instanceof Error ? err.message : "The checkout could not be created. Please try again.");
    } finally {
      setBusySku(null);
    }
  };

  const issueRestoreCode = async () => {
    setBusySku("restore-code");
    setStoreError(null);
    try {
      const result = await api.issueRestoreCode();
      return result.code;
    } catch (err) {
      setStoreError(err instanceof Error ? err.message : "A recovery code could not be created.");
      throw err;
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
      window.history.replaceState(null, "", url.pathname + url.search);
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
        <UpdatePrompt />
        {notice && (
          <div className="notice" role="status">
            <span>{notice}</span>
            <button type="button" className="notice-close" onClick={() => setNotice(null)} aria-label="Dismiss">
              ×
            </button>
          </div>
        )}
        <div className="title-inner">
          <p className="kicker">A choose-your-own-adventure novel</p>
          <h1 className="title-display">{BOOK_TITLE}</h1>
          <section className="front-matter" aria-labelledby="instructions-title">
            <h2 id="instructions-title" className="front-matter-title">PAGE 0: INSTRUCTIONS</h2>
            <p className="front-matter-welcome">Welcome to the Mission.</p>
            <p className="title-deck">
              In this story, you are not just a reader; you are the protagonist. Your name is
              Toby. You are a Black American operative with Nigerian roots, sent to a land that
              looks like you but doesn't quite know you yet. Your mission is to determine the
              connection between Lagos elites and the despicable militants wreaking havoc on
              the nation. You don’t pack much; a duffel bag containing 120,000 naira, your
              ‘tools’, your laptop &amp; phone, a few clothes and some files.
            </p>
            <p className="title-note sound-warning" role="note"><strong>Sound warning:</strong> This story includes ambient sounds and sudden sound effects. If you are sensitive to loud or unexpected audio, lower your device volume or mute it before you begin.</p>
            <h3 className="front-matter-subtitle">How to Play</h3>
            <ol className="front-matter-list">
              <li><strong>The Links:</strong> Do not read this book front-to-back. At the end of each section, you will be given choices. Click the blue link to “jump” to your destiny.</li>
              <li><strong>The Achievement Log:</strong> Unlock achievements as you play. Open the chapter menu to see your total and the pages where you have earned an achievement. Can you find all 21?</li>
              <li><strong>Dead Ends:</strong> Nigeria is beautiful but “no be beans.” One wrong move can lead to a “Dead Point.” If you die, you must start again from the beginning or your last safe “Checkpoint.”</li>
              <li><strong>The Language:</strong> You will encounter other languages asides English. If you don't understand, pay attention to the context—just like the protagonist has to.</li>
            </ol>
            <p className="front-matter-welcome">Are you ready to land?</p>
          </section>
          <div className="title-actions">
            {!isVatarBuild && <button type="button" className="btn btn--wide" onClick={() => setSheet("account")}>Reader account</button>}
            <button type="button" className="btn btn--primary btn--wide" onClick={startNew}>
              Begin Mission
            </button>
            {isVatarBuild && <button type="button" className="btn btn--wide" onClick={() => setVatarShopOpen(true)}>Unlock full privileges</button>}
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
        {!isVatarBuild && sheet === "account" && (
          <AccountSheet account={account} onRegister={registerAccount} onLogin={loginAccount} onLogout={logoutAccount} onRevoke={async (id) => { const updated = await api.revokeDevice(id); setAccount(updated); }} onResendVerification={resendVerification} onClose={() => setSheet(null)} />
        )}
        {!isVatarBuild && sheet === "store" && (
          <StoreSheet
            catalog={catalog}
            entitlements={ent}
            account={account}
            onBuy={buy}
            onRestore={restore}
            onIssueRestoreCode={issueRestoreCode}
            initialRestoreCode={restoreCodeFromPayment}
            onStubRef={completeStub}
            onClose={() => { setSheet(null); setStoreError(null); }}
            busy={busySku}
            error={storeError}
          />
        )}
        {isVatarBuild && vatarShopOpen && <div className="sheet-scrim" role="presentation" onClick={() => setVatarShopOpen(false)}><section className="sheet" role="dialog" aria-modal="true" aria-labelledby="vatar-shop-title" onClick={(event) => event.stopPropagation()}><div className="sheet-head"><h2 id="vatar-shop-title">Full privileges</h2><button type="button" className="icon-btn" onClick={() => setVatarShopOpen(false)} aria-label="Close">×</button></div><div className="sheet-body"><p>Unlock additional story tools through Vatar checkout.</p>{storeError && <p className="form-error" role="alert">{storeError}</p>}<button type="button" className="btn btn--primary btn--wide" disabled={busySku !== null || privileges} onClick={() => void buyVatar()}>{privileges ? "Already unlocked" : busySku ? "Opening Vatar checkout…" : "Purchase through Vatar"}</button><p className="fineprint">Payment is handled by Vatar. Access is granted only after server-side verification.</p></div></section></div>}
        {!isVatarBuild && <IosHint />}
      </div>
    );
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#prose">
        Skip to the story
      </a>
      <UpdatePrompt />
      <p className="title-note sound-warning reader-sound-warning" role="note">
        <strong>Sound warning:</strong> This story includes ambient sounds and sudden sound effects. If you are sensitive to loud or unexpected audio, lower your device volume or mute it before continuing.
      </p>
      <AchievementPopup nodeId={game.nodeId} enabled={started} />
      <header className="topbar">
        <button
          type="button"
          className="icon-btn"
          onClick={back}
          disabled={game.history.length <= 1 || node?.kind === "gameover"}
          aria-label="Go back one choice"
        >
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <path d="M16 10H5M9.5 5.5 5 10l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="btn-label">Back</span>
        </button>
        <span className="wordmark">{BOOK_TITLE}</span>
        <button type="button" className="icon-btn menu-trigger" onClick={() => setSheet("menu")} aria-label="Open menu">Menu</button>
        {isVatarBuild && vatarPlayer && <span className="wordmark">{vatarPlayer.name}</span> }
        {node && !terminal && (
          <HintBulb
            privileges={privileges}
            hasHint={hint === null ? null : hint.length > 0}
            hint={hint}
            loading={hintLoading}
            onReveal={toggleHint}
            onClose={() => setHint(null)}
            onLocked={() => isVatarBuild ? setVatarShopOpen(true) : setSheet("store")}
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
        {!isVatarBuild && <button type="button" className="icon-btn account-trigger" onClick={() => setSheet("account")} aria-label="Reader account" title="Reader account">
          <span aria-hidden="true">👤</span>
        </button>}
        {!isVatarBuild && <button type="button" className="icon-btn" onClick={() => setSheet("store")}>
          Support
        </button>}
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
              if (isVatarBuild) setVatarShopOpen(true); else setSheet("store");
            }}
            rewindBusy={rewindBusy}
          />
        ) : (
          <article
            className={`scene${node.presentation ? " scene--" + node.presentation : ""}${isVatarBuild ? " scene--vatar-reader" : ""}`}
            key={game.revision}
          >
            <SceneHeading node={node} actTitle={actTitle(node.act)} vatarDesign={isVatarBuild} />
            {node.media?.image && <PageImage image={node.media.image} />}
            {node.media?.video && <PageVideo video={node.media.video} />}
            <div className={isVatarBuild ? "prose prose--vatar" : "prose"}>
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
                <ChoiceList choices={choices} onChoose={choose} busy={false} vatarDesign={isVatarBuild} />
              </div>
            ) : null}
          </article>
        )}
      </main>

      {sheet === "store" && (
        <StoreSheet
          catalog={catalog}
          entitlements={ent}
          account={account}
          onBuy={buy}
          onRestore={restore}
          onIssueRestoreCode={issueRestoreCode}
          initialRestoreCode={restoreCodeFromPayment}
          onStubRef={completeStub}
          onClose={() => {
            setSheet(null);
            setStoreError(null);
          }}
          busy={busySku}
          error={storeError}
        />
      )}
      {sheet === "menu" && (
        <MenuSheet nodes={allStoryNodes()} currentPage={game.nodeId} privileges={privileges} onJump={(nodeId) => { jumpToPage(nodeId); setSheet(null); }} onLocked={() => { if (isVatarBuild) setVatarShopOpen(true); else { setStoreError("Unlock full privileges to jump between story pages."); setSheet("store"); } }} onInstructions={() => { setSheet(null); setStarted(false); }} onClose={() => setSheet(null)} />
      )}
      {sheet === "account" && (
        <AccountSheet
          account={account}
          onRegister={registerAccount}
          onLogin={loginAccount}
          onLogout={logoutAccount}
          onRevoke={async (id) => { const updated = await api.revokeDevice(id); setAccount(updated); }}
          onResendVerification={resendVerification}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "settings" && (
        <SettingsSheet
          theme={isVatarBuild ? (vatarThemeOverride ?? vatarTheme) : prefs.theme}
          reduceMotion={prefs.reduceMotion}
          privileges={privileges}
          onTheme={(t) => {
            if (isVatarBuild) setVatarThemeOverride(t);
            else setPrefs((p) => ({ ...p, theme: t }));
          }}
          onReduceMotion={(v) => setPrefs((p) => ({ ...p, reduceMotion: v }))}
          onClose={() => setSheet(null)}
        />
      )}
      {isVatarBuild && vatarShopOpen && <div className="sheet-scrim" role="presentation" onClick={() => setVatarShopOpen(false)}><section className="sheet" role="dialog" aria-modal="true" aria-labelledby="vatar-shop-title" onClick={(event) => event.stopPropagation()}><div className="sheet-head"><h2 id="vatar-shop-title">Full privileges</h2><button type="button" className="icon-btn" onClick={() => setVatarShopOpen(false)} aria-label="Close">×</button></div><div className="sheet-body"><p>Unlock additional story tools through Vatar checkout.</p>{storeError && <p className="form-error" role="alert">{storeError}</p>}<button type="button" className="btn btn--primary btn--wide" disabled={busySku !== null || privileges} onClick={() => void buyVatar()}>{privileges ? "Already unlocked" : busySku ? "Opening Vatar checkout…" : "Purchase through Vatar"}</button><p className="fineprint">Payment is handled by Vatar. Access is granted only after server-side verification.</p></div></section></div>}
      {!isVatarBuild && <IosHint />}
    </div>
  );
}
