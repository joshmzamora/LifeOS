"use client";

import { Download, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isAppleMobileDevice } from "@/lib/pwa/ios-install";
import { iosInstallPromptStyles as styles } from "@/components/lifeos-style-classes";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const APPLE_STEPS = [
  ["Open Share", "In Safari, open the Share menu."],
  ["Add to Home Screen", "Choose Add to Home Screen and keep Open as Web App enabled if shown."],
  ["Tap Add", "Then open LifeOS from its new icon."],
] as const;

/** Optional installation help, opened from More. Safari can use the app directly. */
export function MobileInstallGate() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [appleDevice, setAppleDevice] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    function openGuide() {
      setAppleDevice(isAppleMobileDevice({ userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints }));
      setOpen(true);
    }
    function captureInstallPrompt(event: Event) {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    }
    function installed() { setOpen(false); setInstallPrompt(null); }
    window.addEventListener("lifeos:open-install", openGuide);
    window.addEventListener("beforeinstallprompt", captureInstallPrompt);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("lifeos:open-install", openGuide);
      window.removeEventListener("beforeinstallprompt", captureInstallPrompt);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setOpen(false);
    setInstallPrompt(null);
  }

  return (
    <dialog ref={dialogRef} className={styles.sheet} aria-labelledby="mobile-install-title" onClose={() => setOpen(false)}
      onCancel={() => setOpen(false)} onClick={event => {
        if (event.target !== event.currentTarget) return;
        // A click in the dialog's empty interior is not a backdrop dismissal.
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right
          || event.clientY < bounds.top || event.clientY > bounds.bottom) setOpen(false);
      }}>
      <header><h2 id="mobile-install-title">Install LifeOS</h2><button type="button" aria-label="Close installation help" onClick={() => setOpen(false)}><X size={20} aria-hidden="true" /></button></header>
      <p>You can keep using LifeOS in your browser.</p>
      {appleDevice ? <ol>{APPLE_STEPS.map(([label, detail]) => <li key={label}><strong>{label}</strong><span>{detail}</span></li>)}</ol>
        : installPrompt ? <button className={styles.installButton} type="button" onClick={() => void installApp()}><Download size={18} aria-hidden="true" /> Install</button>
          : <p>Open your browser menu and choose Install app or Add to Home Screen.</p>}
      <button className={styles.done} type="button" onClick={() => setOpen(false)}>Done</button>
    </dialog>
  );
}
