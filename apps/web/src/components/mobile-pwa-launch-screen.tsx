"use client";

/**
 * Standalone mobile startup only; no minimum wait and a 7-second fail-open timeout.
 *
 * It is the app icon come to life. While the app gets ready it stands still and is, to the pixel, the
 * launch image iOS shows before it (scripts/generate-brand-images.mjs), so there is no cut. Then, once per
 * launch, the word turns over, which reads the same, and in the same movement grows past you into the app.
 * app/layout.tsx marks a reload before the first paint; that shows no word, only the page's ground.
 * A tap skips the rest.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { PodMark } from "@/components/pod-mark";
import { OPENED_KEY } from "@/lib/brand/front-door-keys";
import { welcomeLate } from "@/lib/pwa/entrance";
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

// Never keep the user trapped behind it when a request stalls.
const STARTUP_TIMEOUT_MS = 7_000;
/** How far through the opening the app starts to show (lifeos.css, launch-dissolve). */
const SEEN_AT = .66;
/** A busy app paints the first frame late, so the opening ends when it has played, not by the clock. This is only for one that never plays. */
const NEVER_PLAYED_MS = 1_000;

/** True once per launch of the installed app, and not on a reload. */
function firstOpening(): boolean {
  const root = document.documentElement;
  const first = root.dataset.lifeosLaunch === "first";
  try { window.sessionStorage.setItem(OPENED_KEY, "1"); } catch { /* A private session only plays it again. */ }
  // It is drawn for a phone; on a wide window the word would fill the screen.
  return first && window.innerWidth < 900 && !prefersStill();
}

/** The first screen's own code can arrive after the app's. Uncovering before it would show an empty page. */
function screenIsUp(): boolean {
  const workspace = document.querySelector(".workspace");
  return !workspace || [...workspace.children].some((screen) => !screen.matches(".lifeos-workspace-banner")
    && screen.getClientRects().length > 0 && (screen.textContent?.trim() || screen.querySelector("svg, canvas, img")));
}

/** iPhone may take the next launch image from the page that is open, whose head names the usual color. */
function keepIconColor(): void {
  const icon = document.documentElement.dataset.lifeosIcon;
  if (!icon) return;
  document.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-startup-image"]').forEach((link) => {
    link.href = link.href.replace(/\/launch\/[a-z]+-/, `/launch/${icon}-`);
  });
}

type Phase = "waiting" | "opening" | "fading" | "gone";

export function MobilePwaLaunchScreen({ ready, onOpened }: { ready: boolean; onOpened?: () => void }) {
  const [phase, setPhase] = useState<Phase>("waiting");
  const opened = useRef(onOpened);
  useEffect(() => { opened.current = onOpened; }, [onOpened]);
  const leave = useCallback(() => setPhase((current) => current === "waiting" ? (firstOpening() ? "opening" : "fading") : current), []);

  useEffect(() => {
    if (phase !== "waiting") return;
    if (document.documentElement.hasAttribute("data-lifeos-new")) {
      // The profile picker is the first screen. Count this launch so the profile
      // reload does not start a second opening.
      // Let the profile sheet attach its listeners in this commit before opening it.
      let cancelled = false;
      queueMicrotask(() => {
        if (cancelled) return;
        firstOpening();
        setPhase("gone");
      });
      return () => { cancelled = true; };
    }
    const fallback = window.setTimeout(leave, STARTUP_TIMEOUT_MS);
    let up: number | undefined;
    let observer: MutationObserver | undefined;
    if (ready) {
      const check = () => {
        if (!screenIsUp()) return false;
        observer?.disconnect();
        // Its own task, so the screen below has been laid out before anything moves.
        up = window.setTimeout(leave, 0);
        return true;
      };
      if (!check()) {
        observer = new MutationObserver(check);
        observer.observe(document.querySelector(".workspace")!, { childList: true, subtree: true });
      }
    }
    return () => { window.clearTimeout(fallback); window.clearTimeout(up); observer?.disconnect(); };
  }, [leave, phase, ready]);

  useEffect(() => {
    if (phase === "waiting") return;
    const root = document.documentElement;
    if (phase === "gone") {
      delete root.dataset.lifeosLaunch;
      // Not sooner: React would add the links again beside ones changed before it has taken them over.
      keepIconColor();
      opened.current?.();
      return;
    }
    if (phase === "opening") root.dataset.lifeosLaunch = "opening";
    const length = motionToken(phase === "opening" ? "--t-launch" : "--t-state").duration;
    const done = window.setTimeout(() => setPhase("gone"), phase === "opening" ? length + NEVER_PLAYED_MS : length);
    const seen = window.setTimeout(welcomeLate, phase === "opening" ? length * SEEN_AT : 0);
    return () => { window.clearTimeout(done); window.clearTimeout(seen); };
  }, [phase]);

  if (phase === "gone") return null;
  const waiting = phase === "waiting";

  return (
    <div className="lifeos-launch-screen" data-leaving={phase === "fading" ? "" : undefined} data-opening={phase === "opening" ? "" : undefined}
      role={waiting ? "status" : undefined} aria-label={waiting ? "Opening Pod" : undefined} aria-hidden={waiting ? undefined : true}
      onAnimationEnd={(event) => { if (phase === "opening" && event.target === event.currentTarget) setPhase("gone"); }}
      // On the click, not the touch before it, or the same tap would press what is underneath.
      onClick={() => { if (phase === "opening") setPhase("gone"); }}>
      <span className="lifeos-visually-hidden">Opening workspace</span>
      <div className="launch-mark" aria-hidden="true"><PodMark /></div>
    </div>
  );
}
