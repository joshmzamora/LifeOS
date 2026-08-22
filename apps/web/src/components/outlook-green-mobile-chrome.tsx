"use client";

import { CalendarDays, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./outlook-green-mobile-chrome.module.css";

const MOBILE_QUERY = "(max-width: 720px)";

type CalendarSearchHit = {
  button: HTMLButtonElement;
  title: string;
  detail: string;
};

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
  if (title.textContent !== month) title.textContent = month;
}

function calendarSearchHits(query: string): CalendarSearchHit[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return [];
  const root = weekRoot();
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button.week-native-event"))
    .map((button) => ({
      button,
      title: (button.querySelector("strong")?.textContent ?? "Event").trim(),
      detail: (button.querySelector("span")?.textContent ?? "").trim(),
    }))
    .filter((hit) => `${hit.title} ${hit.detail}`.toLocaleLowerCase().includes(normalized))
    .slice(0, 16);
}

export function OutlookGreenMobileChrome() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const hits = useMemo(() => searchOpen ? calendarSearchHits(query) : [], [query, searchOpen]);

  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY);
    let frame = 0;

    const sync = () => {
      frame = 0;
      if (!media.matches || document.documentElement.dataset.lifeosStandalone !== "true") {
        setHost(null);
        setSearchOpen(false);
        return;
      }
      const root = weekRoot();
      if (!root) {
        setHost(null);
        setSearchOpen(false);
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

  useEffect(() => {
    if (!searchOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSearchOpen(false);
        setQuery("");
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [searchOpen]);

  if (!host) return null;

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery("");
  };

  const actions = createPortal(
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
        aria-label="Search calendar"
        aria-expanded={searchOpen}
        onClick={() => setSearchOpen(true)}
      >
        <Search aria-hidden="true" size={28} />
      </button>
    </div>,
    host,
  );

  const search = searchOpen ? createPortal(
    <section className={styles.searchOverlay} role="dialog" aria-modal="true" aria-label="Search calendar">
      <header className={styles.searchHeader}>
        <label className={styles.searchField}>
          <Search aria-hidden="true" size={19} />
          <input
            autoFocus
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search calendar"
            aria-label="Search calendar"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
              <X aria-hidden="true" size={17} />
            </button>
          ) : null}
        </label>
        <button className={styles.cancel} type="button" onClick={closeSearch}>Cancel</button>
      </header>
      <div className={styles.searchResults}>
        {!query.trim() ? (
          <p>Search events in this week.</p>
        ) : hits.length === 0 ? (
          <p>No events found.</p>
        ) : (
          hits.map((hit, index) => (
            <button
              type="button"
              key={`${hit.title}-${hit.detail}-${index}`}
              onClick={() => {
                closeSearch();
                hit.button.click();
              }}
            >
              <strong>{hit.title}</strong>
              {hit.detail ? <span>{hit.detail}</span> : null}
            </button>
          ))
        )}
      </div>
    </section>,
    document.body,
  ) : null;

  return <>{actions}{search}</>;
}
