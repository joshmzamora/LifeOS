"use client";

import { CalendarDays, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./outlook-green-mobile-chrome.module.css";

const MOBILE_QUERY = "(max-width: 720px)";

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function headerActionsHost(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('header [class*="controls"]');
}

function syncMonthTitle(root: HTMLElement): void {
  const title = root.querySelector<HTMLElement>("header h1");
  if (!title) return;
  const month = (title.textContent ?? "Calendar").trim().split(/[\s–-]+/, 1)[0] || "Calendar";
  title.dataset.outlookMobileMonth = month;
}

export function OutlookGreenMobileChrome() {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY);
    let frame = 0;

    const sync = () => {
      frame = 0;
      if (!media.matches || document.documentElement.dataset.lifeosStandalone !== "true") {
        setHost(null);
        return;
      }
      const root = weekRoot();
      if (!root) {
        setHost(null);
        return;
      }
      syncMonthTitle(root);
      const nextHost = headerActionsHost(root);
      setHost((current) => current === nextHost ? current : nextHost);
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(sync);
    };

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    media.addEventListener("change", schedule);
    window.addEventListener("resize", schedule);
    schedule();

    return () => {
      observer.disconnect();
      media.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  if (!host) return null;

  return createPortal(
    <div className={styles.actions} data-outlook-mobile-calendar-actions="true">
      <button
        type="button"
        aria-label="Jump to today"
        onClick={() => weekRoot()?.querySelector<HTMLButtonElement>(".today-jump")?.click()}
      >
        <CalendarDays aria-hidden="true" size={27} />
      </button>
      <button
        type="button"
        aria-label="Search LifeOS"
        onClick={() => window.dispatchEvent(new Event("lifeos:open-command"))}
      >
        <Search aria-hidden="true" size={28} />
      </button>
    </div>,
    host,
  );
}
