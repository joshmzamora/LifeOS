"use client";

import { Download, Plus, Share, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { isAppleMobileDevice } from "@/lib/pwa/ios-install";
import styles from "./ios-install-prompt.module.css";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function MobileInstallGate() {
  const [appleDevice, setAppleDevice] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setAppleDevice(isAppleMobileDevice({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      }));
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
          <p>LIFEOS MOBILE APP</p>
        </div>

        <section className={styles.sheet}>
          <span className={styles.handle} aria-hidden="true" />
          <p className={styles.eyebrow}>{installed ? "Installation complete" : "Install to continue"}</p>
          <h1 id="mobile-install-title">
            {installed ? "Open LifeOS from your Home Screen." : "Put your day on your Home Screen."}
          </h1>
          <p className={styles.intro}>
            LifeOS is designed as a focused mobile app. Install it for the full-screen schedule, app navigation, and this same private workspace.
          </p>

          {!installed && appleDevice ? (
            <ol className={styles.steps}>
              <li>
                <span><Share aria-hidden="true" size={21} strokeWidth={1.8} /></span>
                <p><strong>Tap Share</strong><small>Use the Share button in Safari.</small></p>
              </li>
              <li>
                <span><Plus aria-hidden="true" size={22} strokeWidth={1.8} /></span>
                <p><strong>Add to Home Screen</strong><small>Scroll down if the option is not visible.</small></p>
              </li>
              <li>
                <span><ShieldCheck aria-hidden="true" size={21} strokeWidth={1.8} /></span>
                <p><strong>Keep “Open as Web App” on</strong><small>Tap Add, then launch LifeOS from its new icon.</small></p>
              </li>
            </ol>
          ) : !installed ? (
            <>
              {installPrompt ? (
                <button className={styles.installButton} type="button" onClick={() => void installApp()}>
                  <Download aria-hidden="true" size={19} /> Install LifeOS
                </button>
              ) : (
                <ol className={styles.steps}>
                  <li>
                    <span><Download aria-hidden="true" size={21} strokeWidth={1.8} /></span>
                    <p><strong>Open your browser menu</strong><small>Choose Install app or Add to Home Screen.</small></p>
                  </li>
                  <li>
                    <span><ShieldCheck aria-hidden="true" size={21} strokeWidth={1.8} /></span>
                    <p><strong>Confirm installation</strong><small>Then launch LifeOS from its new icon.</small></p>
                  </li>
                </ol>
              )}
            </>
          ) : null}

          <div className={styles.recoveryNote}>
            Your workspace is ready to move into the installed app. No account is required.
          </div>
        </section>
      </div>
    </div>
  );
}
