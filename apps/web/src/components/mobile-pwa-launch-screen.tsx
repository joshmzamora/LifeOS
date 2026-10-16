"use client";

/**
 * Standalone mobile startup only; no minimum delay, 7-second fail-open timeout.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { useEffect, useState } from "react";

// The server-rendered splash covers the brief wait for hydration and cached data.
// Never keep the user trapped behind it when a request stalls.
const STARTUP_TIMEOUT_MS = 7_000;

export function MobilePwaLaunchScreen({ ready }: { ready: boolean }) {
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (ready || timedOut) return;
    const fallback = window.setTimeout(() => setTimedOut(true), STARTUP_TIMEOUT_MS);
    return () => window.clearTimeout(fallback);
  }, [ready, timedOut]);

  const visible = !ready && !timedOut;
  if (!visible) return null;

  return (
    <div className="lifeos-launch-screen" role="status" aria-label="Opening LifeOS">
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
