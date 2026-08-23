"use client";

import { BellRing, ExternalLink, Utensils } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./mobile-dining-today.module.css";

const DINING_URL = "https://services.utdallas.edu/dining/";
const DHW_MENU_URL = "https://dineoncampus.com/utdallasdining/whats-on-the-menu";
const WEEKDAY_SLUGS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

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
        inserted.dataset.lifeosDiningTodayHost = "true";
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

  const diningHref = useMemo(() => `${DINING_URL}#${WEEKDAY_SLUGS[now.getDay()]}`, [now]);
  const dateLabel = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  if (!host) return null;

  return createPortal(
    <section className={styles.root} aria-label="UTD dining shortcuts">
      <header className={styles.header}>
        <div>
          <span className={styles.kicker}>UTD Dining</span>
          <h2>Today’s dining</h2>
        </div>
        <span className={styles.date}>{dateLabel}</span>
      </header>

      <div className={styles.alerts}>
        <a className={styles.card} href={diningHref} target="_blank" rel="noreferrer">
          <span className={styles.icon}><BellRing aria-hidden="true" size={22} /></span>
          <span className={styles.copy}>
            <small>UTD Dining</small>
            <strong>What’s open today</strong>
            <span>Open the official daily dining schedule for today.</span>
          </span>
          <ExternalLink className={styles.external} aria-hidden="true" size={18} />
        </a>

        <a className={styles.card} href={DHW_MENU_URL} target="_blank" rel="noreferrer">
          <span className={styles.icon}><Utensils aria-hidden="true" size={22} /></span>
          <span className={styles.copy}>
            <small>Dining Hall West</small>
            <strong>What’s the food today?</strong>
            <span>Open today’s live Dining Hall West menu and stations.</span>
          </span>
          <ExternalLink className={styles.external} aria-hidden="true" size={18} />
        </a>
      </div>
    </section>,
    host,
  );
}
