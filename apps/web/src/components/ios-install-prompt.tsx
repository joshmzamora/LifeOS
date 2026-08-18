"use client";

import {
  Check,
  ChevronDown,
  Download,
  Home,
  MoreHorizontal,
  Plus,
  Share,
  Smartphone,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isAppleMobileDevice } from "@/lib/pwa/ios-install";
import { getWorkspaceId } from "@/lib/storage/workspace";
import styles from "./ios-install-prompt.module.css";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type AppleInstallStep = "menu" | "share" | "home" | "confirm" | "launch";
type SafariEntry = "more" | "share";

type ReturnCheckpoint = {
  awayMs: number;
  fromStep: AppleInstallStep;
};

const STEP_ORDER: AppleInstallStep[] = ["menu", "share", "home", "confirm", "launch"];
const SESSION_STEP_KEY = "lifeos.install-coach-step.v2";
const SESSION_ENTRY_KEY = "lifeos.install-coach-entry.v1";

function stepIndex(step: AppleInstallStep): number {
  return Math.max(0, STEP_ORDER.indexOf(step));
}

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    || window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function persistStep(step: AppleInstallStep): void {
  try {
    window.sessionStorage.setItem(SESSION_STEP_KEY, step);
  } catch {
    // Install progress is only a convenience.
  }
}

function persistEntry(entry: SafariEntry): void {
  try {
    window.sessionStorage.setItem(SESSION_ENTRY_KEY, entry);
  } catch {
    // Install progress is only a convenience.
  }
}

function nextStep(step: AppleInstallStep): AppleInstallStep {
  const index = stepIndex(step);
  return STEP_ORDER[Math.min(STEP_ORDER.length - 1, index + 1)] ?? "launch";
}

function SafariPreview({ step, entry }: { step: AppleInstallStep; entry: SafariEntry }) {
  if (step === "menu") {
    return (
      <div className={styles.preview} aria-hidden="true">
        <div className={styles.previewScreen}>
          <div className={styles.previewPage}><span /><span /><span /></div>
          <div className={styles.safariToolbar}>
            <span className={styles.toolbarGhost}>‹</span>
            <span className={styles.addressPill}>lifeos</span>
            <span className={`${styles.toolbarTarget} ${styles.pulse}`}><MoreHorizontal size={22} /></span>
          </div>
        </div>
        <div className={styles.previewCallout}>Tap the <strong>•••</strong> at the bottom of Safari</div>
      </div>
    );
  }

  if (step === "share") {
    return (
      <div className={styles.preview} aria-hidden="true">
        <div className={styles.previewScreen}>
          {entry === "share" ? (
            <div className={styles.safariToolbar}>
              <span className={styles.toolbarGhost}>‹</span>
              <span className={styles.addressPill}>lifeos</span>
              <span className={`${styles.toolbarTarget} ${styles.pulse}`}><Share size={19} /></span>
            </div>
          ) : (
            <div className={styles.menuMock}>
              <div><span>New Tab</span></div>
              <div className={styles.mockTarget}><Share size={18} /><strong>Share</strong></div>
              <div><span>Find on Page</span></div>
            </div>
          )}
        </div>
        <div className={styles.previewCallout}>{entry === "share" ? "Tap the Share button in Safari" : "Tap Share in the Safari menu"}</div>
      </div>
    );
  }

  if (step === "home") {
    return (
      <div className={styles.preview} aria-hidden="true">
        <div className={styles.shareSheetMock}>
          <span className={styles.mockHandle} />
          <div><span>Copy</span></div>
          <div><span>Add Bookmark</span></div>
          <div className={styles.mockTarget}><Plus size={18} /><strong>Add to Home Screen</strong></div>
          <div><span>Find on Page</span></div>
        </div>
        <div className={styles.previewCallout}>Scroll the Share sheet and tap <strong>Add to Home Screen</strong></div>
      </div>
    );
  }

  if (step === "confirm") {
    return (
      <div className={styles.preview} aria-hidden="true">
        <div className={styles.addSheetMock}>
          <div className={styles.mockNav}><span>Cancel</span><strong>Add to Home Screen</strong><b>Add</b></div>
          <div className={styles.mockAppRow}><span className={styles.miniIcon}><i /></span><div><strong>LifeOS</strong><small>lifeos</small></div></div>
          <div className={styles.toggleRow}><span>Open as Web App</span><i className={styles.toggleOn}><b /></i></div>
        </div>
        <div className={styles.previewCallout}>Keep <strong>Open as Web App</strong> on, then tap <strong>Add</strong></div>
      </div>
    );
  }

  return (
    <div className={styles.preview} aria-hidden="true">
      <div className={styles.homeMock}>
        <span className={styles.fakeApp} />
        <span className={`${styles.homeLifeOS} ${styles.pulse}`}><span className={styles.miniIcon}><i /></span><small>LifeOS</small></span>
        <span className={styles.fakeApp} />
      </div>
      <div className={styles.previewCallout}>Go to your Home Screen and open <strong>LifeOS</strong></div>
    </div>
  );
}

export function MobileInstallGate() {
  const [appleDevice, setAppleDevice] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [entry, setEntry] = useState<SafariEntry | null>(null);
  const [appleStep, setAppleStep] = useState<AppleInstallStep>("menu");
  const [returnCheckpoint, setReturnCheckpoint] = useState<ReturnCheckpoint | null>(null);
  const [showAllSteps, setShowAllSteps] = useState(false);
  const leftPageAt = useRef<number | null>(null);
  const leftFromStep = useRef<AppleInstallStep>("menu");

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
        const storedEntry = window.sessionStorage.getItem(SESSION_ENTRY_KEY) as SafariEntry | null;
        const storedStep = window.sessionStorage.getItem(SESSION_STEP_KEY) as AppleInstallStep | null;
        if (storedEntry === "more" || storedEntry === "share") setEntry(storedEntry);
        if (storedStep && STEP_ORDER.includes(storedStep)) setAppleStep(storedStep);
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
    if (!appleDevice || !entry || standaloneApp()) return;

    const rememberAway = () => {
      if (leftPageAt.current !== null) return;
      leftPageAt.current = Date.now();
      leftFromStep.current = appleStep;
    };

    const reconcileOnReturn = () => {
      const leftAt = leftPageAt.current;
      if (leftAt === null) return;
      const awayMs = Date.now() - leftAt;
      leftPageAt.current = null;
      if (awayMs < 300) return;
      setReturnCheckpoint({ awayMs, fromStep: leftFromStep.current });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") rememberAway();
      else reconcileOnReturn();
    };

    window.addEventListener("blur", rememberAway);
    window.addEventListener("focus", reconcileOnReturn);
    window.addEventListener("pageshow", reconcileOnReturn);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("blur", rememberAway);
      window.removeEventListener("focus", reconcileOnReturn);
      window.removeEventListener("pageshow", reconcileOnReturn);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [appleDevice, appleStep, entry]);

  function chooseEntry(nextEntry: SafariEntry) {
    setEntry(nextEntry);
    persistEntry(nextEntry);
    const firstStep: AppleInstallStep = nextEntry === "more" ? "menu" : "share";
    setAppleStep(firstStep);
    persistStep(firstStep);
    setReturnCheckpoint(null);
  }

  function chooseStep(step: AppleInstallStep) {
    setAppleStep(step);
    persistStep(step);
    setReturnCheckpoint(null);
  }

  function advance() {
    chooseStep(nextStep(appleStep));
  }

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setInstallPrompt(null);
  }

  const currentIndex = stepIndex(appleStep);
  const likelyAdvanced = Boolean(returnCheckpoint && returnCheckpoint.awayMs > 2_500);

  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-labelledby="mobile-install-title">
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
                <p className={styles.eyebrow}>Guided install</p>
                <h1 id="mobile-install-title">I’ll walk you through it</h1>
                <div className={styles.syncBadge}><Check aria-hidden="true" size={13} /> Workspace linked</div>
              </div>

              {!entry ? (
                <section className={styles.layoutChooser}>
                  <div className={styles.chooserTitle}>
                    <strong>What button do you see in Safari?</strong>
                    <span>This makes the guide match your screen.</span>
                  </div>
                  <div className={styles.layoutChoices}>
                    <button type="button" onClick={() => chooseEntry("more")}>
                      <span><MoreHorizontal aria-hidden="true" size={23} /></span>
                      <strong>I see •••</strong>
                      <small>Usually bottom-right</small>
                    </button>
                    <button type="button" onClick={() => chooseEntry("share")}>
                      <span><Share aria-hidden="true" size={21} /></span>
                      <strong>I see Share</strong>
                      <small>Square with arrow</small>
                    </button>
                  </div>
                </section>
              ) : (
                <>
                  {returnCheckpoint ? (
                    <section className={styles.returnCard}>
                      <div className={styles.returnTop}>
                        <span><Check aria-hidden="true" size={18} /></span>
                        <div>
                          <small>Safari gave control back</small>
                          <strong>Where did you get?</strong>
                        </div>
                      </div>
                      {likelyAdvanced && <p>Looks like Safari was open for a few seconds. Pick the furthest point you actually reached.</p>}
                      <div className={styles.returnChoices}>
                        {returnCheckpoint.fromStep === "menu" && (
                          <button type="button" onClick={() => chooseStep("share")}><MoreHorizontal size={17} /><span><strong>I opened •••</strong><small>Next: tap Share</small></span></button>
                        )}
                        <button type="button" onClick={() => chooseStep("home")}><Share size={17} /><span><strong>I saw the Share sheet</strong><small>Next: Add to Home Screen</small></span></button>
                        <button type="button" onClick={() => chooseStep("confirm")}><Plus size={17} /><span><strong>I found Add to Home Screen</strong><small>Next: confirm the web app</small></span></button>
                        <button type="button" onClick={() => chooseStep("launch")}><Home size={17} /><span><strong>I tapped Add</strong><small>Next: open the new icon</small></span></button>
                      </div>
                      <button className={styles.stuckButton} type="button" onClick={() => setReturnCheckpoint(null)}>I got stuck, show me the same step</button>
                    </section>
                  ) : (
                    <>
                      <div className={styles.stepStatus}>
                        <span>Step {currentIndex + 1} of 5</span>
                        <button type="button" onClick={() => setEntry(null)}>Wrong Safari layout?</button>
                      </div>
                      <SafariPreview step={appleStep} entry={entry} />

                      <section className={styles.doNow}>
                        {appleStep === "menu" && <><strong>Do this now</strong><p>Tap <b>•••</b> in Safari. This page may dim or disappear while the menu is open.</p></>}
                        {appleStep === "share" && <><strong>Do this now</strong><p>Tap <b>Share</b>. Keep going in Safari even though LifeOS is behind the system sheet.</p></>}
                        {appleStep === "home" && <><strong>Do this now</strong><p>Find <b>Add to Home Screen</b>. If you don’t see it, scroll to the bottom and use <b>Edit Actions</b>.</p></>}
                        {appleStep === "confirm" && <><strong>Do this now</strong><p>Leave <b>Open as Web App</b> turned on, then tap <b>Add</b>.</p></>}
                        {appleStep === "launch" && <><strong>Last step</strong><p>Go to your Home Screen and tap the new <b>LifeOS</b> icon. The installed app will recognize itself automatically.</p></>}
                      </section>

                      {appleStep !== "launch" ? (
                        <button className={styles.manualAdvance} type="button" onClick={advance}>I already did this</button>
                      ) : (
                        <button className={styles.manualAdvanceSecondary} type="button" onClick={() => chooseStep("confirm")}>I don’t see the LifeOS icon</button>
                      )}
                    </>
                  )}

                  <button className={styles.allStepsToggle} type="button" onClick={() => setShowAllSteps((current) => !current)} aria-expanded={showAllSteps}>
                    <span>All install steps</span><ChevronDown aria-hidden="true" size={16} data-open={showAllSteps} />
                  </button>
                  {showAllSteps && (
                    <ol className={styles.compactSteps}>
                      {STEP_ORDER.filter((step) => !(entry === "share" && step === "menu")).map((step) => (
                        <li key={step} data-active={step === appleStep}>
                          <button type="button" onClick={() => chooseStep(step)}>
                            <span>{stepIndex(step) + 1}</span>
                            <strong>{step === "menu" ? "Open •••" : step === "share" ? "Tap Share" : step === "home" ? "Add to Home Screen" : step === "confirm" ? "Keep Open as Web App on, then Add" : "Open LifeOS from Home Screen"}</strong>
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}

                  <p className={styles.installFootnote}>Safari does not expose its private menu taps to websites. LifeOS can detect when Safari takes control and when it returns, then reconcile the exact step with you. Installation is confirmed only when the Home Screen app launches.</p>
                </>
              )}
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
                  <li><span><Download aria-hidden="true" size={21} /></span><p><strong>Open your browser menu</strong><small>Choose Install app or Add to Home Screen.</small></p></li>
                  <li><span><Check aria-hidden="true" size={21} /></span><p><strong>Confirm</strong><small>Then launch LifeOS from its new icon.</small></p></li>
                </ol>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
