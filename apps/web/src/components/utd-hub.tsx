"use client";

/**
 * Owns UTD section routes and scroll; the primary navigation supplies the section picker.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

import { usePreferences } from "@/lib/preferences/use-lifeos-preferences";
import { ChevronLeft } from "lucide-react";
import { Activity, useLayoutEffect, useRef, useState } from "react";
import { utdHubStyles as styles } from "@/components/lifeos-style-classes";

// The UTD destination is already lazy-loaded by the app. Don't add another
// asynchronous bundle boundary between a navigation shortcut and its content.
import { UtdCampusPanel } from "./utd-campus-panel";

const UTD_TABS = ["gym", "hours", "dining"] as const;
type UtdTab = (typeof UTD_TABS)[number];

function isUtdTab(value: string): value is UtdTab {
  return UTD_TABS.some((tab) => tab === value);
}

function requestedTab(): UtdTab {
  const hash = typeof window === "undefined" ? "" : window.location.hash.slice(1);
  return isUtdTab(hash) ? hash : "dining";
}

function saveScrollPositions(positions: Record<UtdTab, number>) {
  try { profileSessionStorage().setItem("lifeos.utd-scroll.v1", JSON.stringify(positions)); } catch {}
}

/** A section opened from Profiles gets a Back button unless it is a tab. */
export function UtdHub({ onBack }: { onBack?: () => void }) {
  const { tabs } = usePreferences();
  const [activeTab, setActiveTab] = useState<UtdTab>(requestedTab);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollByTab = useRef<Record<UtdTab, number>>({
    gym: 0,
    hours: 0,
    dining: 0,
  });
  /** The section whose scroll is on the page. Behind activeTab until a newly opened one gets its own back. */
  const scrolledTab = useRef(activeTab);
  const saveTimer = useRef<number | null>(null);
  const [visited, setVisited] = useState<Set<UtdTab>>(new Set());

  useLayoutEffect(() => {
    const positions = scrollByTab.current;
    try {
      const parsed = JSON.parse(profileSessionStorage().getItem("lifeos.utd-scroll.v1") ?? "{}") as Partial<Record<UtdTab, unknown>>;
      for (const tab of UTD_TABS) {
        const value = parsed[tab];
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
          positions[tab] = value;
        }
      }
    } catch {}

    const restore = () => {
      const nextTab = requestedTab();
      setActiveTab(nextTab);
      setVisited((current) => current.has(nextTab) ? current : new Set([...current, nextTab]));
    };

    const flush = () => {
      if (saveTimer.current === null) return;
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
      saveScrollPositions(positions);
    };
    const onVisibility = () => { if (document.hidden) flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    restore();
    window.addEventListener("popstate", restore);
    window.addEventListener("lifeos:utd-route", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("lifeos:utd-route", restore);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, []);

  useLayoutEffect(() => {
    try {
      profileLocalStorage().setItem("lifeos.utd-tab.v1", activeTab);
      profileSessionStorage().setItem("lifeos.utd-tab.v1", activeTab);
    } catch {}

    const savedTop = scrollByTab.current[activeTab] ?? 0;
    let interacted = false;
    const stop = () => { interacted = true; };
    const restoreScroll = () => {
      if (interacted) return;
      const content = contentRef.current;
      if (content) content.scrollTop = savedTop;
      scrolledTab.current = activeTab;
    };
    restoreScroll();
    if (savedTop === 0) return;
    const inputs = ["pointerdown", "touchstart", "wheel", "keydown"];
    for (const input of inputs) window.addEventListener(input, stop, { passive: true });
    let secondFrame: number | undefined;
    const firstFrame = window.requestAnimationFrame(() => {
      restoreScroll();
      secondFrame = window.requestAnimationFrame(restoreScroll);
    });
    const detach = () => inputs.forEach(input => window.removeEventListener(input, stop));
    const settleTimer = window.setTimeout(() => { detach(); restoreScroll(); }, 120);

    return () => {
      detach();
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame !== undefined) window.cancelAnimationFrame(secondFrame);
      window.clearTimeout(settleTimer);
    };
  }, [activeTab]);

  function rememberCurrentScroll(tab = activeTab) {
    const content = contentRef.current;
    if (!content) return;
    const top = content.scrollTop;
    if (scrollByTab.current[tab] === top) return;
    scrollByTab.current[tab] = top;
    // Keep tabs current in memory. Serialize only after the swipe settles.
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      saveScrollPositions(scrollByTab.current);
    }, 150);
  }

  function chooseTab(tab: UtdTab) {
    if (tab === activeTab) return;
    rememberCurrentScroll(activeTab);
    window.history.pushState({ ...window.history.state }, "", `#${tab}`);
    // pushState is silent: tell the dock and shell which section is open now.
    window.dispatchEvent(new Event("lifeos:utd-route"));
    setActiveTab(tab);
    setVisited((current) => current.has(tab) ? current : new Set([...current, tab]));
  }

  return (
    <div className={styles.hub} data-utd-active-section={activeTab}>
      <div
        className={styles.content}
        role="region"
        aria-label={`UTD ${activeTab} content`}
        ref={contentRef}
        // A shorter section makes the browser scroll up by itself. That is not where anyone left it.
        onScroll={() => { if (scrolledTab.current === activeTab) rememberCurrentScroll(); }}
      >
        {!tabs.includes(activeTab) && onBack && <button className="lifeos-back-link" type="button" onClick={onBack}><ChevronLeft size={18} aria-hidden="true" /> Back</button>}
        {(activeTab === "gym" || visited.has("gym")) && <Activity mode={activeTab === "gym" ? "visible" : "hidden"}><div className="lifeos-content-panel"><UtdCampusPanel part="gym" /></div></Activity>}
        {(["hours", "dining"] as const).map(tab => (activeTab === tab || visited.has(tab)) && (
          <Activity key={tab} mode={activeTab === tab ? "visible" : "hidden"}><div className="lifeos-content-panel">
            <UtdCampusPanel part={tab} onOpenDining={() => chooseTab("dining")} />
          </div></Activity>
        ))}
      </div>
    </div>
  );
}
