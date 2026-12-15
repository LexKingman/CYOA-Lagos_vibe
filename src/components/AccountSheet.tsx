import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { ReaderAccount } from "../lib/api";
import { Sheet } from "./Sheets";

export function AccountSheet({
  account,
  onRegister,
  onLogin,
  onLogout,
  onRevoke,
  onResendVerification,
  onClose
}: {
  account: ReaderAccount | null;
  onRegister: (email: string, password: string) => Promise<boolean>;
  onLogin: (email: string, password: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onRevoke: (id: string) => Promise<void>;
  onResendVerification: () => Promise<boolean>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setEmail(account?.email ?? "");
  }, [account?.email]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      if (mode === "register") {
        const sent = await onRegister(email.trim(), password);
        setMessage(sent
          ? "Your account has been created and a verification link has been sent. Check your inbox and spam folder."
          : "Your account has been created, but the verification email could not be sent. Use Resend verification link below to try again.");
      } else {
        await onLogin(email.trim(), password);
        setMessage("You are signed in on this device.");
      }
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The account request failed.");
    } finally { setBusy(false); }
  }

  return (
    <Sheet title="Reader account" onClose={onClose}>
      {account?.email ? (
        <>
          <div className="owned-note">
            <p><strong>{account.email}</strong></p>
            <p>{account.devices.filter((d) => d.active).length} of {account.maxDevices} active devices</p>
          </div>
          {message && <p className="owned-note" role="status">{message}</p>}
          {!account.emailVerified && (
            <div className="owned-note" role="status">
              <p><strong>Verify your email address</strong></p>
              <p>Confirm this email address to enable account syncing. If you did not receive the verification email, you can request another link below.</p>
              <button type="button" className="btn btn--quiet" disabled={busy} onClick={async () => {
                setBusy(true); setError(""); setMessage("");
                try {
                  const sent = await onResendVerification();
                  setMessage(sent
                    ? "A fresh verification link has been sent. Check your inbox and spam folder."
                    : "This email address is already verified.");
                }
                catch (e) { setError(e instanceof Error ? e.message : "Could not send a verification email."); }
                finally { setBusy(false); }
              }}>Resend verification link</button>
            </div>
          )}
          <h3>Devices</h3>
          <ul className="sku-list">
            {account.devices.map((device) => (
              <li className="sku" key={device.id}>
                <div className="sku-info">
                  <h3>{device.label}</h3>
                  <p>{device.active ? "Active" : "Revoked"} · Last used {new Date(device.lastSeenAt).toLocaleDateString()}</p>
                </div>
                {device.active && <button type="button" className="btn btn--quiet" onClick={async () => { setBusy(true); setError(""); try { await onRevoke(device.id); } catch (e) { setError(e instanceof Error ? e.message : "Could not revoke device."); } finally { setBusy(false); } }} disabled={busy}>Revoke</button>}
              </li>
            ))}
          </ul>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="button" className="btn btn--wide" onClick={async () => { setBusy(true); try { await onLogout(); onClose(); } catch (e) { setError(e instanceof Error ? e.message : "Could not sign out."); } finally { setBusy(false); } }} disabled={busy}>Sign out</button>
        </>
      ) : (
        <>
          <p className="store-intro">Create an account to keep your purchase and reading progress connected across devices.</p>
          <div className="seg" role="group" aria-label="Account action">
            <button type="button" className="seg-btn" aria-pressed={mode === "register"} onClick={() => { setMode("register"); setError(""); }}>Create account</button>
            <button type="button" className="seg-btn" aria-pressed={mode === "login"} onClick={() => { setMode("login"); setError(""); }}>Sign in</button>
          </div>
          <form className="checkout-fields" onSubmit={submit}>
            <label htmlFor="account-email">Email</label>
            <input id="account-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            <label htmlFor="account-password">Password</label>
            <input id="account-password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={10} maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 10 characters" />
            {error && <p className="form-error" role="alert">{error}</p>}
            {message && <p className="owned-note" role="status">{message}</p>}
            <button type="submit" className="btn btn--primary btn--wide" disabled={busy}>{busy ? "Please wait…" : mode === "register" ? "Create account" : "Sign in"}</button>
          </form>
          <p className="fineprint">Use a password you do not use on another service. You can manage up to three active devices. Browser and installed-app storage may be counted separately on some phones.</p>
        </>
      )}
    </Sheet>
  );
}
