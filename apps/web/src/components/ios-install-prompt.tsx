"use client";

import { Check, Download, MoreHorizontal, Plus, Share, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { isAppleMobileDevice } from "@/lib/pwa/ios-install";
import { getWorkspaceId } from "@/lib/storage/workspace";
import styles from "./ios-install-prompt.module.css";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const APPLE_STEPS = [
  { label: "Open Safari menu", detail: "Tap ••• in Safari.", icon: MoreHorizontal },
  { label: "Tap Share", detail: "Choose Share from the menu.", icon: Share },
  { label: "Add to Home Screen", detail: "If needed, tap View More first.", icon: Plus },
  { label: "Keep Open as Web App on", detail: "Then tap Add.", icon: Smartphone },
  { label: "Open LifeOS", detail: "Launch it from the new Home Screen icon.", icon: Check },
];

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    || window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function MobileInstallGate() {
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

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setInstallPrompt(null);
  }

  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-labelledby="mobile-install-title">
      <div className={styles.stage}>
        <div className={styles.brand} aria-hidden="true">
          <span className={styles.appIcon}>
            <i />
          </span>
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
                <p className={styles.eyebrow}>Install LifeOS</p>
                <h1 id="mobile-install-title">Add it to your Home Screen</h1>
                <div className={styles.syncBadge}><Check aria-hidden="true" size={13} /> Workspace linked</div>
              </div>

              <ol className={styles.progressSteps} aria-label="Installation steps">
                {APPLE_STEPS.map((step) => {
                  const Icon = step.icon;
                  return (
                    <li key={step.label}>
                      <div
                        style={{
                          minHeight: 58,
                          display: "grid",
                          gridTemplateColumns: "32px minmax(0, 1fr)",
                          alignItems: "center",
                          gap: 9,
                          padding: "7px 10px",
                        }}
                      >
                        <span className={styles.progressIcon}><Icon aria-hidden="true" size={15} /></span>
                        <span style={{ minWidth: 0, display: "grid", gap: 2 }}>
                          <strong>{step.label}</strong>
                          <small>{step.detail}</small>
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>

              <p className={styles.installFootnote}>Follow these steps in Safari, then open LifeOS from the new Home Screen icon.</p>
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
