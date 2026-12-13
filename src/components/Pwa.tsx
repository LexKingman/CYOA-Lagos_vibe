import { useEffect, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";

export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker
  } = useRegisterSW({ immediate: true });

  if (!needRefresh) return null;
  return (
    <div className="update-bar" role="status">
      <span>A new version of the story is ready.</span>
      <div className="update-actions">
        <button type="button" className="btn btn--small btn--primary" onClick={() => updateServiceWorker(true)}>
          Reload
        </button>
        <button type="button" className="btn btn--small btn--quiet" onClick={() => setNeedRefresh(false)}>
          Not now
        </button>
      </div>
    </div>
  );
}

const HINT_KEY = "lantern.ios-hint-dismissed";

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function IosHint() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      if (isIos() && !isStandalone() && !localStorage.getItem(HINT_KEY)) setShow(true);
    } catch {
      /* ignore */
    }
  }, []);
  if (!show) return null;
  return (
    <div className="ios-hint">
      <p>
        To read offline, tap Share, then <strong>Add to Home Screen</strong>. It opens like a book
        after that.
      </p>
      <button
        type="button"
        className="icon-btn"
        aria-label="Dismiss"
        onClick={() => {
          setShow(false);
          try {
            localStorage.setItem(HINT_KEY, "1");
          } catch {
            /* ignore */
          }
        }}
      >
        ×
      </button>
    </div>
  );
}
