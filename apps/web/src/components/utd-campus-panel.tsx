"use client";

/**
 * Menu data and status are independent; never block Dining on Gym/campus feeds.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import dynamic from "next/dynamic";
import { EmbeddedGymSurface } from "@/components/embedded-gym-surface";
import { viewLoaders } from "@/lib/navigation/view-preload";
import {
  CAMPUS_STATUS_CACHE,
  DINING_STATUS_CACHE,
  fetchClientViewSnapshot,
  readClientViewSnapshot,
  DHW_LOCATION_ID,
} from "@/lib/integrations/utd/client-view-cache";
import type { UtdDiningLocation } from "@/lib/integrations/utd/dining";
import { UtdCampusLoadingRows } from "@/components/utd-campus-loading";
import type { CampusStatusResponse, DiningResponse } from "@/components/utd-campus-types";

type DiningPanel = Awaited<ReturnType<typeof viewLoaders.DhwMenuPanel>>["DhwMenuPanel"];

/** Reveal the menu when its shared import resolves. A Suspense fallback can
 * otherwise linger after the menu is ready when switching out of Gym. */
function DhwMenuPanel(props: ComponentProps<DiningPanel>) {
  const [Panel, setPanel] = useState<DiningPanel | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (Panel || failed) return;
    let current = true;
    void viewLoaders.DhwMenuPanel().then(module => {
      if (current) setPanel(() => module.DhwMenuPanel);
    }, () => {
      if (current) setFailed(true);
    });
    return () => { current = false; };
  }, [Panel, failed]);

  if (Panel) return <Panel {...props} />;
  if (!failed) return <UtdCampusLoadingRows />;
  return <div className="simple-notice lifeos-retry" role="status">
    <span>Couldn’t open Dining.</span>
    <button type="button" className="lifeos-action" onClick={() => setFailed(false)}>Try again</button>
  </div>;
}

// Each shortcut warms only its own panel alongside the shared hub.
const RcwGymPanel = dynamic(() => viewLoaders.RcwGymPanel().then((m) => m.RcwGymPanel));
const UtdHoursPanel = dynamic(() => viewLoaders.UtdHoursPanel().then((m) => m.UtdHoursPanel));

interface UtdCampusPanelProps {
  part: "gym" | "hours" | "dining";
  onOpenDining?(): void;
}

const DHW_MENU_URL = "https://dineoncampus.com/utdallasdining/whats-on-the-menu";

export function UtdCampusPanel({ part, onOpenDining = () => {} }: UtdCampusPanelProps) {
  const [initialCampus] = useState(() => part === "dining" ? null : readClientViewSnapshot<CampusStatusResponse>(CAMPUS_STATUS_CACHE.key, CAMPUS_STATUS_CACHE.maxAgeMs));
  const [initialDining] = useState(() => part === "gym" ? null : readClientViewSnapshot<DiningResponse>(DINING_STATUS_CACHE.key, DINING_STATUS_CACHE.maxAgeMs));
  const [campus, setCampus] = useState<CampusStatusResponse | null>(initialCampus);
  const [dining, setDining] = useState<DiningResponse | null>(initialDining);
  const [loading, setLoading] = useState(() => part === "dining" ? !initialDining : !initialCampus && (part === "gym" || !initialDining));
  const [error, setError] = useState("");
  const initialLoadIsQuiet = useRef(Boolean(part === "dining" ? initialDining : initialCampus && (part === "gym" || initialDining)));
  const latestRequest = useRef(0);
  const requestPending = useRef(false);

  const loadCampus = useCallback(async (quiet = false, force = quiet) => {
    // Focus, visibility and polling can fire together. In particular, a quiet
    // cache hit must not supersede a still-pending explicit network retry.
    if (quiet && requestPending.current) return;
    const request = ++latestRequest.current;
    requestPending.current = true;
    const isLatest = () => latestRequest.current === request;
    if (!quiet) setLoading(true);
    // Dining's menu is independent of Gym/Hours status failures.
    if (!quiet || part === "dining") setError("");
    try {
      const tasks: Array<Promise<unknown>> = part === "dining" ? [] : [
        fetchClientViewSnapshot<CampusStatusResponse>(
          CAMPUS_STATUS_CACHE.key,
          CAMPUS_STATUS_CACHE.url,
          { ...CAMPUS_STATUS_CACHE, force },
        ).then((value) => { if (isLatest()) setCampus(value); }),
      ];
      if (part !== "gym") {
        tasks.push(fetchClientViewSnapshot<DiningResponse>(
          DINING_STATUS_CACHE.key,
          DINING_STATUS_CACHE.url,
          { ...DINING_STATUS_CACHE, force },
        ).then((value) => { if (isLatest()) setDining(value); }));
      }
      const results = await Promise.allSettled(tasks);
      if (!isLatest() || part === "dining") return;
      const failed = results.filter((result) => result.status === "rejected").length;
      setError(failed === 0 ? "" : failed === results.length
        ? "Campus hours couldn’t load."
        : "Some campus hours couldn’t load.");
    } catch (loadError) {
      // The food menu is independent of the hours feed. Don't obscure saved
      // dishes with a status-service error.
      if (isLatest() && part !== "dining") setError(loadError instanceof Error ? loadError.message : "Campus hours couldn’t load.");
    } finally {
      // A stale refresh must not dismiss the loading state of a newer request.
      if (isLatest()) {
        requestPending.current = false;
        setLoading(false);
      }
    }
  }, [part]);

  useEffect(() => {
    const loadTimer = window.setTimeout(() => void loadCampus(initialLoadIsQuiet.current, false), 0);
    return () => {
      window.clearTimeout(loadTimer);
      // Also invalidate requests when switching sections or unmounting.
      latestRequest.current += 1;
      requestPending.current = false;
    };
  }, [loadCampus]);

  useEffect(() => {
    // Resume through the cache: focus and visibility often fire together.
    // Hidden tabs do not need live facility status or dining-hours requests.
    const refresh = () => {
      if (document.visibilityState === "visible") void loadCampus(true, false);
    };
    const timer = window.setInterval(refresh, 5 * 60_000);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [loadCampus]);

  const rcw = campus?.recreation.find((facility) => /rec\s*center\s*west/i.test(facility.name));
  const diningHallWest = dining?.locations.find((location) => /dining\s*hall\s*west/i.test(location.venue)) ?? {
    id: DHW_LOCATION_ID,
    area: "Dining Hall West",
    venue: "Dining Hall West",
    hours: "Hours updating",
    closingSoon: false,
    boost: false,
    deliveryRobot: false,
    sourceIds: ["dine-on-campus"],
    menuUrl: DHW_MENU_URL,
  } satisfies UtdDiningLocation;
  const contentLoading = loading && !campus && (part === "gym" || !dining);

  return (
    <div className="utd-campus-shell" data-active-view={part} data-embedded="true">
      <section className="utd-campus-main" aria-label="UTD campus details">
        {part === "hours" && <header className="lifeos-page-header"><h1 className="lifeos-page-title">Campus hours</h1></header>}
        {part === "hours" && error && <div className="utd-campus-alert simple-notice lifeos-retry" role="status"><span>{error}</span><button type="button" className="lifeos-action" onClick={() => void loadCampus(false, true)}>Try again</button></div>}
        <section className="utd-campus-content" aria-live="polite">
          {part === "gym" && <RcwGymPanel rcw={rcw} loading={contentLoading} />}
          {part === "hours" && <UtdHoursPanel campus={campus} dining={dining} loading={contentLoading} onOpenDining={onOpenDining} />}
          {part === "dining" && <DhwMenuPanel location={diningHallWest} places={dining?.locations} statusAt={dining?.fetchedAt} loadingLocations={loading && !dining} />}
        </section>
        {part === "gym" && error && (
          <div className="utd-campus-alert simple-notice lifeos-retry" role="status">
            <span>Couldn’t refresh gym hours.</span>
            <button type="button" className="lifeos-action" onClick={() => void loadCampus(false, true)}>Try again</button>
          </div>
        )}
      </section>
      {part === "gym" && <EmbeddedGymSurface />}
    </div>
  );
}
