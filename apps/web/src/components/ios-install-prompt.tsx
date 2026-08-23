"use client";

import { Check, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isAppleMobileDevice } from "@/lib/pwa/ios-install";
import { getWorkspaceId } from "@/lib/storage/workspace";
import styles from "./ios-install-prompt.module.css";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const APPLE_STEPS = [
  ["Tap •••", "Open Safari's menu."],
  ["Tap Share", "Choose Share."],
  ["Add to Home Screen", "Tap View More first if you don't see it."],
  ["Keep Open as Web App ON", "Leave the switch enabled."],
  ["Tap Add", "Use Add in the top-right."],
  ["Open LifeOS", "Launch it from your Home Screen."],
] as const;

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    || window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function MobileInstallGate() {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [appleDevice, setAppleDevice] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (standaloneApp()) return;

    const frame = window.requestAnimationFrame(() => {
      setAppleDevice(isAppleMobileDevice({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      }));

      try {
        getWorkspaceId();
      } catch {
        // The install guide can still work even when browser storage is restricted.
      }

      if (document.documentElement.dataset.lifeosMobileBrowser === "true") {
        dialogRef.current?.focus({ preventScroll: true });
      }
    });

    function captureInstallPrompt(event: Event) {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    }

    function markInstalled() {
      setInstalled(true);
      setInstallPrompt(null);
    }

    window.addEventListener("beforeinstallprompt", captureInstallPrompt);
    window.addEventListener("appinstalled", markInstalled);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("beforeinstallprompt", captureInstallPrompt);
      window.removeEventListener("appinstalled", markInstalled);
    };
  }, []);

  function keepFocusInDialog(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      .filter((element) => !element.hidden && element.getAttribute("aria-hidden") !== "true");

    if (focusable.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (event.shiftKey && (active === first || active === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || active === dialog)) {
      event.preventDefault();
      first.focus();
    }
  }

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setInstallPrompt(null);
  }

  return (
    <div
      ref={dialogRef}
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="mobile-install-title"
      tabIndex={-1}
      onKeyDown={keepFocusInDialog}
    >
      <div className={styles.stage}>
        <div className={styles.brand} aria-hidden="true">
          <span className={styles.appIcon}><i /></span>
        </div>

        <section className={styles.sheet}>
          <span className={styles.handle} aria-hidden="true" />

          {installed ? (
            <div className={styles.completeState}>
              <span><Check aria-hidden="true" size={24} /></span>
              <h1 id="mobile-install-title">Installed</h1>
              <p>Open LifeOS from your Home Screen.</p>
            </div>
          ) : appleDevice ? (
            <>
              <div className={styles.installHeading}>
                <div>
                  <p className={styles.eyebrow}>Install LifeOS</p>
                  <h1 id="mobile-install-title">Add to Home Screen</h1>
                </div>
                <div className={styles.syncBadge}><Check aria-hidden="true" size={12} /> Workspace linked</div>
              </div>

              <ol className={styles.guideSteps} aria-label="How to install LifeOS">
                {APPLE_STEPS.map(([label, detail], index) => (
                  <li key={label}>
                    <span className={styles.guideNumber}>{index + 1}</span>
                    <span className={styles.guideCopy}>
                      <strong>{label}</strong>
                      <small>{detail}</small>
                    </span>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <>
              <p className={styles.eyebrow}>Install LifeOS</p>
              <h1 id="mobile-install-title">Add it to your device</h1>
              {installPrompt ? (
                <button className={styles.installButton} type="button" onClick={() => void installApp()}>
                  <Download aria-hidden="true" size={19} /> Install
                </button>
              ) : (
                <ol className={styles.steps}>
                  <li>
                    <span><Download aria-hidden="true" size={21} strokeWidth={1.8} /></span>
                    <p><strong>Open your browser menu</strong><small>Choose Install app or Add to Home Screen.</small></p>
                  </li>
                  <li>
                    <span><Check aria-hidden="true" size={21} strokeWidth={1.8} /></span>
                    <p><strong>Confirm</strong><small>Then launch LifeOS from its new icon.</small></p>
                  </li>
                </ol>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
