"use client";

import { Check, ChevronRight, Download, MoreHorizontal, Plus, Share, Smartphone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  inferInstallStepAfterHandoff,
  immediateInstallStepForSignal,
  installStepIndex,
  type AppleInstallStep,
  type InstallHandoffEvidence,
} from "@/lib/pwa/install-coach-sync";
import { isAppleMobileDevice } from "@/lib/pwa/ios-install";
import { getWorkspaceId } from "@/lib/storage/workspace";
import styles from "./ios-install-prompt.module.css";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface ActiveHandoff extends InstallHandoffEvidence {
  startedOn: AppleInstallStep;
}

const APPLE_STEPS: Array<{
  id: AppleInstallStep;
  label: string;
  detail: string;
  icon: typeof MoreHorizontal;
}> = [
  { id: "menu", label: "Open Safari menu", detail: "Tap ••• in Safari.", icon: MoreHorizontal },
  { id: "share", label: "Tap Share", detail: "Choose Share from the menu.", icon: Share },
  { id: "home", label: "Add to Home Screen", detail: "If needed, tap View More first.", icon: Plus },
  { id: "confirm", label: "Keep Open as Web App on", detail: "Then tap Add.", icon: Smartphone },
  { id: "launch", label: "Open LifeOS", detail: "Launch it from the new Home Screen icon.", icon: Check },
];

const STEP_ORDER: AppleInstallStep[] = APPLE_STEPS.map((step) => step.id);
const SESSION_STEP_KEY = "lifeos.install-coach-step.v1";

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    || window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function persistAppleStep(step: AppleInstallStep): void {
  try {
    window.sessionStorage.setItem(SESSION_STEP_KEY, step);
  } catch {
    // Install progress is only a convenience.
  }
}

export function MobileInstallGate() {
  const [appleDevice, setAppleDevice] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [appleStep, setAppleStep] = useState<AppleInstallStep>("menu");
  const [followedSafari, setFollowedSafari] = useState(false);
  const appleStepRef = useRef<AppleInstallStep>("menu");
  const handoffRef = useRef<ActiveHandoff | null>(null);
  const returnTimerRef = useRef<number | null>(null);

  useEffect(() => {
    appleStepRef.current = appleStep;
  }, [appleStep]);

  useEffect(() => {
    if (standaloneApp()) return;

    const frame = window.requestAnimationFrame(() => {
      const apple = isAppleMobileDevice({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      });
      setAppleDevice(apple);

      try {
        getWorkspaceId();
      } catch {
        // The install guide can still work even when browser storage is restricted.
      }

      try {
        const stored = window.sessionStorage.getItem(SESSION_STEP_KEY) as AppleInstallStep | null;
        if (stored && STEP_ORDER.includes(stored)) {
          appleStepRef.current = stored;
          setAppleStep(stored);
        }
      } catch {
        // Install progress is only a convenience.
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

  useEffect(() => {
    if (!appleDevice || standaloneApp()) return;

    let lastHeartbeat = performance.now();

    const applySyncedStep = (target: AppleInstallStep) => {
      if (installStepIndex(target) <= installStepIndex(appleStepRef.current)) return;
      appleStepRef.current = target;
      setAppleStep(target);
      setFollowedSafari(true);
      persistAppleStep(target);
    };

    const beginHandoff = (signal: "blur" | "hidden" | "pagehide" | "suspension") => {
      const now = Date.now();
      if (!handoffRef.current) {
        handoffRef.current = {
          startedOn: appleStepRef.current,
          startedAt: now,
          endedAt: now,
          sawBlur: false,
          sawHidden: false,
          sawPageHide: false,
          suspensionGaps: 0,
        };
      }

      const handoff = handoffRef.current;
      handoff.endedAt = now;
      if (signal === "blur") handoff.sawBlur = true;
      if (signal === "hidden") handoff.sawHidden = true;
      if (signal === "pagehide") handoff.sawPageHide = true;
      if (signal === "suspension") handoff.suspensionGaps += 1;

      applySyncedStep(immediateInstallStepForSignal(appleStepRef.current, signal));
    };

    const finalizeHandoff = () => {
      const handoff = handoffRef.current;
      handoffRef.current = null;
      if (!handoff) return;

      const evidence: InstallHandoffEvidence = {
        startedAt: handoff.startedAt,
        endedAt: Date.now(),
        sawBlur: handoff.sawBlur,
        sawHidden: handoff.sawHidden,
        sawPageHide: handoff.sawPageHide,
        suspensionGaps: handoff.suspensionGaps,
      };
      applySyncedStep(inferInstallStepAfterHandoff(handoff.startedOn, evidence));
    };

    const scheduleFinalize = () => {
      if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = window.setTimeout(() => {
        returnTimerRef.current = null;
        if (document.visibilityState === "visible" && document.hasFocus()) finalizeHandoff();
      }, 180);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") beginHandoff("hidden");
      else scheduleFinalize();
    };

    const onBlur = () => beginHandoff("blur");
    const onFocus = () => scheduleFinalize();
    const onPageHide = () => beginHandoff("pagehide");
    const onPageShow = () => scheduleFinalize();
    const onFreeze = () => beginHandoff("suspension");
    const onResume = () => scheduleFinalize();

    const heartbeat = window.setInterval(() => {
      const now = performance.now();
      const delta = now - lastHeartbeat;
      lastHeartbeat = now;

      // Native Safari menus and sheets can suspend page JavaScript without a
      // clean visibility transition. A large timer gap gives us another signal
      // to keep the existing install coach aligned with the system UI.
      if (delta > 900) {
        if (!handoffRef.current) {
          const wallClockNow = Date.now();
          handoffRef.current = {
            startedOn: appleStepRef.current,
            startedAt: wallClockNow - Math.min(delta, 15_000),
            endedAt: wallClockNow,
            sawBlur: !document.hasFocus(),
            sawHidden: document.visibilityState === "hidden",
            sawPageHide: false,
            suspensionGaps: 0,
          };
        }
        beginHandoff("suspension");
      }
    }, 250);

    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("freeze", onFreeze);
    document.addEventListener("resume", onResume);

    return () => {
      window.clearInterval(heartbeat);
      if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
      handoffRef.current = null;
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("freeze", onFreeze);
      document.removeEventListener("resume", onResume);
    };
  }, [appleDevice]);

  function chooseAppleStep(step: AppleInstallStep) {
    appleStepRef.current = step;
    handoffRef.current = null;
    if (returnTimerRef.current !== null) {
      window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
    }
    setAppleStep(step);
    setFollowedSafari(false);
    persistAppleStep(step);
  }

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setInstallPrompt(null);
  }

  const currentAppleStep = APPLE_STEPS.find((step) => step.id === appleStep) ?? APPLE_STEPS[0];
  const CurrentAppleIcon = currentAppleStep.icon;
  const currentIndex = installStepIndex(appleStep);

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

              <div className={styles.liveCoach} data-followed={followedSafari}>
                <div className={styles.liveCoachTop}>
                  <span className={styles.liveNumber}>{currentIndex + 1}</span>
                  <div>
                    <small>{followedSafari ? "Safari returned · next step" : `Step ${currentIndex + 1} of ${APPLE_STEPS.length}`}</small>
                    <strong>{currentAppleStep.label}</strong>
                  </div>
                  <span className={styles.liveIcon}><CurrentAppleIcon aria-hidden="true" size={21} /></span>
                </div>
                <p>{currentAppleStep.detail}</p>
                {appleStep === "home" && <p className={styles.secondaryHint}>On iOS 26, Add to Home Screen may be under <strong>View More</strong>.</p>}
                {appleStep === "confirm" && <p className={styles.secondaryHint}>Leave <strong>Open as Web App</strong> enabled.</p>}
                {appleStep === "launch" && <p className={styles.secondaryHint}>LifeOS will know it is running as the installed app when you launch the new icon.</p>}
              </div>

              <ol className={styles.progressSteps} aria-label="Installation steps">
                {APPLE_STEPS.map((step, index) => {
                  const Icon = step.icon;
                  const active = step.id === appleStep;
                  const complete = index < currentIndex;
                  return (
                    <li key={step.id} data-active={active} data-complete={complete}>
                      <button type="button" onClick={() => chooseAppleStep(step.id)} aria-current={active ? "step" : undefined}>
                        <span className={styles.progressIcon}>{complete ? <Check aria-hidden="true" size={15} /> : <Icon aria-hidden="true" size={15} />}</span>
                        <span><strong>{step.label}</strong><small>{step.detail}</small></span>
                        <ChevronRight aria-hidden="true" size={15} />
                      </button>
                    </li>
                  );
                })}
              </ol>

              <p className={styles.installFootnote}>Safari does not expose its menu taps to websites, so LifeOS follows along when Safari hands control back. Tap any step above if it guessed wrong.</p>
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
