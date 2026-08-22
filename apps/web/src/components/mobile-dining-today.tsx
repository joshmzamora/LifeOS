"use client";

import { BellRing, ExternalLink, Utensils } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./mobile-dining-today.module.css";

const MOBILE_QUERY = "(max-width: 720px)";
const DINING_URL = "https://services.utdallas.edu/dining/";
const DHW_MENU_URL = "https://dineoncampus.com/utdallasdining/whats-on-the-menu";
const WEEKDAY_SLUGS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

function phoneStandalone(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    && window.matchMedia(MOBILE_QUERY).matches;
}

function activeCoreView(): string | undefined {
  return document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav")?.dataset.activeView
    ?? document.querySelector<HTMLElement>(".sidebar .primary-nav")?.dataset.activeView;
}

export function MobileDiningToday() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let inserted: HTMLElement | null = null;
    let frame = 0;

    const clear = () => {
      delete document.documentElement.dataset.lifeosDiningToday;
      inserted?.remove();
      inserted = null;
      setHost(null);
    };

    const sync = () => {
      frame = 0;
      if (!phoneStandalone() || activeCoreView() !== "today") {
        clear();
        return;
      }

      const workspace = document.querySelector<HTMLElement>(".workspace");
      if (!workspace) {
        clear();
        return;
      }

      document.documentElement.dataset.lifeosDiningToday = "true";
      if (!inserted || !inserted.isConnected || inserted.parentElement !== workspace) {
        inserted?.remove();
        inserted = document.createElement("div");
        inserted.dataset.lifeosDiningTodayHost = "true";
        workspace.append(inserted);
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
    window.addEventListener("resize", schedule);
    schedule();

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
      clear();
    };
  }, []);

  const diningHref = useMemo(() => `${DINING_URL}#${WEEKDAY_SLUGS[now.getDay()]}`, [now]);
  const dateLabel = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  if (!host) return null;

  return createPortal(
    <main className={styles.root} aria-label="Today dining alerts">
      <header className={styles.header}>
        <span className={styles.kicker}>Today</span>
        <h1>{dateLabel}</h1>
      </header>

      <section className={styles.alerts} aria-label="Dining alerts">
        <a className={styles.card} href={diningHref} target="_blank" rel="noreferrer">
          <span className={styles.icon}><BellRing aria-hidden="true" size={23} /></span>
          <span className={styles.copy}>
            <small>UTD Dining</small>
            <strong>What’s open today</strong>
            <span>Open the official daily dining schedule for today.</span>
          </span>
          <ExternalLink className={styles.external} aria-hidden="true" size={18} />
        </a>

        <a className={styles.card} href={DHW_MENU_URL} target="_blank" rel="noreferrer">
          <span className={styles.icon}><Utensils aria-hidden="true" size={23} /></span>
          <span className={styles.copy}>
            <small>Dining Hall West</small>
            <strong>What’s the food today?</strong>
            <span>Open today’s live Dining Hall West menu and stations.</span>
          </span>
          <ExternalLink className={styles.external} aria-hidden="true" size={18} />
        </a>
      </section>
    </main>,
    host,
  );
}
