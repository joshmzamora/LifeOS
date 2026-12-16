"use client";

/**
 * Standalone mobile startup only; no minimum delay, 7-second fail-open timeout, short fade-out.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { useEffect, useState } from "react";

// The server-rendered splash covers the brief wait for hydration and cached data.
// Never keep the user trapped behind it when a request stalls.
const STARTUP_TIMEOUT_MS = 7_000;
// Once ready, the splash fades over the app instead of cutting away. It ignores taps while it fades.
const FADE_MS = 260;

export function MobilePwaLaunchScreen({ ready }: { ready: boolean }) {
  const [timedOut, setTimedOut] = useState(false);
  const [faded, setFaded] = useState(false);
  const visible = !ready && !timedOut;

  useEffect(() => {
    if (ready || timedOut) return;
    const fallback = window.setTimeout(() => setTimedOut(true), STARTUP_TIMEOUT_MS);
    return () => window.clearTimeout(fallback);
  }, [ready, timedOut]);

  useEffect(() => {
    if (visible || faded) return;
    const done = window.setTimeout(() => setFaded(true), FADE_MS);
    return () => window.clearTimeout(done);
  }, [visible, faded]);

  if (faded) return null;

  return (
    <div className="lifeos-launch-screen" data-leaving={visible ? undefined : ""}
      role={visible ? "status" : undefined} aria-label={visible ? "Opening LifeOS" : undefined} aria-hidden={visible ? undefined : true}>
      <div className="lifeos-launch-identity">
        <span className="lifeos-launch-mark" aria-hidden="true">L</span>
        <strong>LifeOS</strong>
      </div>
      <div className="lifeos-launch-bottom">
        <span>Opening workspace</span>
        <span className="lifeos-launch-progress" aria-hidden="true"><i /></span>
      </div>
    </div>
  );
}
