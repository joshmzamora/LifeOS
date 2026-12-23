"use client";

/**
 * Standalone mobile startup only; no minimum wait and a 7-second fail-open timeout.
 *
 * It is the app icon come to life, and its first frame is the launch image iOS shows before it
 * (scripts/generate-brand-images.mjs), so there is no cut. While the app gets ready the rings sway. On a
 * fresh launch the word turns over, which reads the same, and its middle ring opens into the app.
 * A reload only fades. A tap skips the rest.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { useCallback, useEffect, useState } from "react";
import { PodMark } from "@/components/pod-mark";
import { enterScreen } from "@/lib/pwa/entrance";
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

// Never keep the user trapped behind it when a request stalls.
const STARTUP_TIMEOUT_MS = 7_000;
// Once ready, a reload's splash fades over the app instead of cutting away. It ignores taps while it fades.
const FADE_MS = 260;
/** How far through the opening the circle starts to open (lifeos.css, "Splash"). */
const OPENS_AT = .62;
const OPENED_KEY = "lifeos.opened.v1";

/** iOS starts a new session with every launch, so this is true once per launch and not on a reload. */
function firstOpening(): boolean {
  try {
    if (window.sessionStorage.getItem(OPENED_KEY)) return false;
    window.sessionStorage.setItem(OPENED_KEY, "1");
    // It is drawn for a phone; on a wide window its ring would fill the screen.
    return document.documentElement.dataset.lifeosStandalone === "true" && window.innerWidth < 900 && !prefersStill();
  } catch { return false; }
}

type Phase = "waiting" | "opening" | "fading" | "gone";

export function MobilePwaLaunchScreen({ ready }: { ready: boolean }) {
  const [phase, setPhase] = useState<Phase>("waiting");
  const leave = useCallback(() => setPhase((current) => current === "waiting" ? (firstOpening() ? "opening" : "fading") : current), []);

  useEffect(() => {
    if (phase !== "waiting") return;
    // A frame later, so the water has been painted before it rises.
    if (ready) { const frame = window.setTimeout(leave, 0); return () => window.clearTimeout(frame); }
    const fallback = window.setTimeout(leave, STARTUP_TIMEOUT_MS);
    return () => window.clearTimeout(fallback);
  }, [leave, phase, ready]);

  useEffect(() => {
    if (phase !== "opening" && phase !== "fading") return;
    const length = phase === "opening" ? motionToken("--t-open").duration : FADE_MS;
    const done = window.setTimeout(() => setPhase("gone"), length);
    const arrive = phase === "opening" ? window.setTimeout(() => enterScreen("open"), length * OPENS_AT) : undefined;
    return () => { window.clearTimeout(done); window.clearTimeout(arrive); };
  }, [phase]);

  if (phase === "gone") return null;
  const waiting = phase === "waiting";

  return (
    <div className="lifeos-launch-screen" data-leaving={phase === "fading" ? "" : undefined} data-opening={phase === "opening" ? "" : undefined}
      role={waiting ? "status" : undefined} aria-label={waiting ? "Opening Pod" : undefined} aria-hidden={waiting ? undefined : true}
      // On the click, not the touch before it, or the same tap would press what is underneath.
      onClick={() => { if (phase === "opening") setPhase("gone"); }}>
      <span className="lifeos-visually-hidden">Opening workspace</span>
      <div className="launch-mark" aria-hidden="true"><PodMark /></div>
      <i className="launch-ring" aria-hidden="true" />
    </div>
  );
}
