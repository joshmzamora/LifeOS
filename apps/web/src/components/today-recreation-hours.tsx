"use client";

import { Building2, Dumbbell, ExternalLink } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { UtdFacilityStatus } from "@/lib/integrations/utd/campus-status";
import styles from "./today-recreation-hours.module.css";

interface CampusStatusResponse {
  recreation?: UtdFacilityStatus[];
  sources?: {
    recreation?: { available?: boolean };
  };
}

const UREC_URL = "https://urec.utdallas.edu/";
const FACILITY_IDS = ["activity-center", "rec-center-west"] as const;

function activeCoreView(): string | undefined {
  return document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav")?.dataset.activeView
    ?? document.querySelector<HTMLElement>(".sidebar .primary-nav")?.dataset.activeView;
}

function statusSummary(status: UtdFacilityStatus): string {
  if (status.open === null) return "Status unavailable";
  if (status.open) return status.closesAt ? `Open until ${status.closesAt}` : "Open now";
  if (status.opensAt) return `Opens ${status.opensAt}`;
  return "Closed now";
}

export function TodayRecreationHours() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [recreation, setRecreation] = useState<UtdFacilityStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadRecreation() {
      setLoading(true);
      setUnavailable(false);
      try {
        const response = await fetch("/api/integrations/utd/campus-status", { cache: "no-store" });
        const body = await response.json() as CampusStatusResponse;
        if (!response.ok) throw new Error("Campus status unavailable.");
        if (cancelled) return;
        setRecreation(body.recreation ?? []);
        setUnavailable(body.sources?.recreation?.available === false);
      } catch {
        if (!cancelled) {
          setRecreation([]);
          setUnavailable(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadRecreation();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let inserted: HTMLElement | null = null;
    let frame = 0;

    const clear = () => {
      inserted?.remove();
      inserted = null;
      setHost(null);
    };

    const sync = () => {
      frame = 0;
      if (activeCoreView() !== "today") {
        clear();
        return;
      }

      const todayView = document.querySelector<HTMLElement>(".today-view");
      if (!todayView) {
        clear();
        return;
      }

      if (!inserted || !inserted.isConnected || inserted.parentElement !== todayView) {
        inserted?.remove();
        inserted = document.createElement("div");
        inserted.dataset.lifeosTodayRecreationHost = "true";
        todayView.append(inserted);
      }
      setHost((current) => current === inserted ? current : inserted);
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-active-view"],
    });
    schedule();

    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      clear();
    };
  }, []);

  const facilities = useMemo(() => FACILITY_IDS.map((id) => (
    recreation.find((facility) => facility.id === id) ?? null
  )), [recreation]);

  if (!host) return null;

  return createPortal(
    <section className={styles.root} aria-label="UTD recreation hours">
      <header className={styles.header}>
        <div>
          <span className={styles.kicker}>UTD Recreation</span>
          <h2>Campus recreation</h2>
        </div>
        <a href={UREC_URL} target="_blank" rel="noreferrer">
          UREC <ExternalLink aria-hidden="true" size={13} />
        </a>
      </header>

      <div className={styles.facilities}>
        {FACILITY_IDS.map((id, index) => {
          const facility = facilities[index];
          const isActivityCenter = id === "activity-center";
          return (
            <article className={styles.card} key={id} data-open={facility?.open === true}>
              <span className={styles.icon}>
                {isActivityCenter
                  ? <Building2 aria-hidden="true" size={20} />
                  : <Dumbbell aria-hidden="true" size={20} />}
              </span>
              <div className={styles.copy}>
                <small>{isActivityCenter ? "Activity Center" : "Rec Center West"}</small>
                <strong>
                  {loading
                    ? "Loading today’s hours…"
                    : facility
                      ? statusSummary(facility)
                      : "Hours unavailable"}
                </strong>
                <span>
                  {facility?.hoursToday
                    ? `Today · ${facility.hoursToday}`
                    : unavailable
                      ? "UTD has not published live hours here right now."
                      : "Today’s hours are unavailable."}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </section>,
    host,
  );
}
