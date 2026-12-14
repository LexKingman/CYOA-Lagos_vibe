import { useEffect, useRef, useState } from "react";
import type { Catalog, Entitlements, ReaderAccount } from "../lib/api";
import type { StoryNode } from "../engine/types";
import { ChapterBar } from "./ChapterBar";

export function Sheet({
  title,
  onClose,
  children
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab" || !ref.current) return;
      const focusables = ref.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        ref={ref}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <h2 id="sheet-title">{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} ref={closeRef} aria-label="Close">
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
              <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function StoreSheet({
  catalog,
  entitlements,
  account,
  onBuy,
  onRestore,
  onIssueRestoreCode,
  initialRestoreCode,
  onStubRef,
  onClose,
  busy,
  error
}: {
  catalog: Catalog | null;
  entitlements: Entitlements | null;
  account: ReaderAccount | null;
  onBuy: (skuId: string, email: string, consent: boolean, amount?: string) => void;
  onRestore: (code: string) => void;
  onIssueRestoreCode: () => Promise<string>;
  initialRestoreCode?: string | null;
  onStubRef: (ref: string) => void;
  onClose: () => void;
  busy: string | null;
  error: string | null;
}) {
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState("");
  const [issuedCode, setIssuedCode] = useState<string | null>(initialRestoreCode ?? null);
  const [codeBusy, setCodeBusy] = useState(false);
  useEffect(() => {
    if (initialRestoreCode) setIssuedCode(initialRestoreCode);
  }, [initialRestoreCode]);
  const [tipAmount, setTipAmount] = useState("");
  const params = new URLSearchParams(window.location.search);
  const stubRef = params.get("checkout") === "stub" ? params.get("ref") : null;
  const owns = entitlements?.privileges ?? Boolean(issuedCode || initialRestoreCode);

  return (
    <Sheet title="Support the writer" onClose={onClose}>
      <p className="store-intro">
        Every chapter is free to read. Tips go to the writer. Full privileges add unlimited rewinds,
        the hint bulb, the chapter menu, and theme control.
      </p>

      {stubRef && (
        <div className="stub-box">
          <p>
            <strong>Stub checkout.</strong> No money has moved. Confirm the test payment to see the
            purchase arrive from the server.
          </p>
          <button type="button" className="btn btn--primary" onClick={() => onStubRef(stubRef)} disabled={busy !== null}>
            Complete test payment
          </button>
        </div>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}

      {owns ? (
        <div className="owned-note">
          <p>
            <strong>You have full privileges.</strong> Thank you. If you do not use an account, create a
            recovery code to move this purchase to another device. Using it elsewhere moves access off this device.
          </p>
          {!account && (issuedCode ? (
            <div className="restore-code-panel">
              <span className="restore-code-label">YOUR RECOVERY CODE</span>
              <code className="restore-code">{issuedCode}</code>
              <p className="form-hint">Save this somewhere safe. Anyone with this code can move your purchase to their device.</p>
              <button type="button" className="btn btn--quiet btn--small" onClick={() => void navigator.clipboard?.writeText(issuedCode)}>Copy code</button>
            </div>
          ) : (
            !account && <button type="button" className="btn btn--primary" disabled={codeBusy || busy !== null} onClick={async () => {
              setCodeBusy(true);
              try { setIssuedCode((await onIssueRestoreCode()).toUpperCase()); }
              catch { /* the parent displays the service error */ }
              finally { setCodeBusy(false); }
            }}>{codeBusy ? "Creating code…" : "Create recovery code"}</button>
          ))}
          {account && <p className="form-hint">Your account can use up to three devices. Sign in on another device to restore access; recovery codes are for accountless readers.</p>}
        </div>
      ) : account ? (
        <div className="checkout-fields">
          <p className="form-hint">Checkout will use your reader account email: <strong>{account.email}</strong></p>
        </div>
      ) : (
        <div className="checkout-fields">
          <label htmlFor="buyer-email">
            Email <span className="quiet">optional, for restoring your purchase</span>
          </label>
          <input
            id="buyer-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
          <label className="consent-row">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              disabled={!email.trim()}
            />
            <span>
              You may store this email to restore my purchase and contact me about it. It is not
              used for marketing and you can ask for it to be deleted at any time.
            </span>
          </label>
          {email.trim() && !consent && (
            <p className="form-hint">Tick the box, or leave the email empty. Both are fine.</p>
          )}
        </div>
      )}

      {!catalog ? (
        <p className="empty-note">Loading the catalog…</p>
      ) : (
        <ul className="sku-list">
          {catalog.skus.map((sku) => {
            const owned = sku.kind === "patron" && owns;
            return (
              <li key={sku.id} className={sku.kind === "tip" ? "sku sku--tip" : "sku"}>
                <div className="sku-info">
                  <h3>{sku.name}</h3>
                  <p>{sku.blurb}</p>
                </div>
                <div className="sku-buy">
                  {sku.kind === "patron" ? <span className="price">₦{sku.amount}</span> : <label className="tip-amount" htmlFor="tip-amount">₦ <input id="tip-amount" type="number" inputMode="decimal" min="1" step="0.01" value={tipAmount} onChange={(e) => setTipAmount(e.target.value)} placeholder="Enter amount" /></label>}
                  <button
                    type="button"
                    className={sku.kind === "tip" ? "btn btn--quiet" : "btn btn--primary"}
                    onClick={() => onBuy(sku.id, account?.email ?? email.trim(), account ? false : consent, sku.kind === "tip" ? (Number(tipAmount) > 0 ? Number(tipAmount).toFixed(2) : undefined) : undefined)}
                    disabled={busy !== null || owned || (sku.kind === "tip" && !(Number(tipAmount) > 0))}
                  >
                    {owned ? "Active" : busy === sku.id ? "Opening…" : sku.kind === "tip" ? "Send tip" : "Unlock"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="restore-form"
        onSubmit={(e) => {
          e.preventDefault();
          onRestore(code.trim());
        }}
      >
        <label htmlFor="restore-code">Restore a purchase</label>
        <div className="save-form-row">
          <input
            id="restore-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="XXXXXXXX-XXXXXXXX"
            maxLength={17}
            autoComplete="off"
          />
          <button type="submit" className="btn" disabled={busy !== null || code.replace(/[^a-z0-9]/gi, "").length !== 16}>
            Restore
          </button>
        </div>
      </form>

      <p className="fineprint">
        Payments are confirmed by the payment provider before access is granted.
      </p>
    </Sheet>
  );
}

export function MenuSheet({
  nodes, currentPage, privileges, onJump, onLocked, onInstructions, onClose
}: {
  nodes: StoryNode[];
  currentPage: string;
  privileges: boolean;
  onJump: (nodeId: string) => void;
  onLocked: () => void;
  onInstructions: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Story pages" onClose={onClose}>
      <p className="store-intro">
        Browse all numbered pages in the manuscript. Full privileges let you jump directly to any page.
      </p>
      <button type="button" className="btn btn--wide" onClick={onInstructions}>Page 0 · Instructions</button>
      <ChapterBar nodes={nodes} currentPage={currentPage} privileges={privileges} onJump={onJump} onLocked={onLocked} />
      {!privileges && <p className="lock-note">You can read the story for free. Unlock full privileges to jump directly to another page.</p>}
    </Sheet>
  );
}

export function SettingsSheet({
  theme,
  reduceMotion,
  privileges,
  onTheme,
  onReduceMotion,
  onClose
}: {
  theme: "light" | "dark" | "system" | "cia";
  reduceMotion: boolean;
  privileges: boolean;
  onTheme: (t: "light" | "dark" | "system" | "cia") => void;
  onReduceMotion: (v: boolean) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Reading settings" onClose={onClose}>
      <fieldset className="setting-group">
        <legend>Appearance</legend>
        <div className={privileges ? "seg" : "seg seg--locked"} role="group" aria-label="Theme">
          {(["light", "dark", "system", "cia"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={theme === t}
              className="seg-btn"
              disabled={!privileges}
              onClick={() => onTheme(t)}
            >
              {t === "cia" ? "CIA Template" : t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
        {!privileges && (
          <p className="lock-note">Theme control comes with full privileges. The page still follows your device.</p>
        )}
      </fieldset>
      <label className="toggle-row">
        <span>
          Reduce motion
          <small>Turn off prose transitions even if your device does not ask.</small>
        </span>
        <input type="checkbox" checked={reduceMotion} onChange={(e) => onReduceMotion(e.target.checked)} />
      </label>
      <p className="fineprint">Text size follows your browser and system settings.</p>
    </Sheet>
  );
}
