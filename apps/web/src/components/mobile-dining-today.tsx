"use client";

import { BellRing, ChevronDown, Utensils } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type {
  UtdDiningLocation,
  UtdDiningMenuPeriod,
} from "@/lib/integrations/utd/dining";
import styles from "./mobile-dining-today.module.css";

type DiningPanel = "open" | "menu";

interface DiningResponse {
  openNow?: UtdDiningLocation[];
  locations?: UtdDiningLocation[];
  unavailable?: boolean;
  message?: string | null;
}

interface MenuResponse {
  periods?: UtdDiningMenuPeriod[];
  unavailable?: boolean;
  message?: string | null;
  error?: string;
}

function activeCoreView(): string | undefined {
  return document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav")?.dataset.activeView
    ?? document.querySelector<HTMLElement>(".sidebar .primary-nav")?.dataset.activeView;
}

export function MobileDiningToday() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [activePanel, setActivePanel] = useState<DiningPanel | null>("open");
  const [dining, setDining] = useState<DiningResponse | null>(null);
  const [diningLoading, setDiningLoading] = useState(true);
  const [diningError, setDiningError] = useState<string | null>(null);
  const [menuPeriods, setMenuPeriods] = useState<UtdDiningMenuPeriod[]>([]);
  const [activePeriodId, setActivePeriodId] = useState<string | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuLoaded, setMenuLoaded] = useState(false);
  const [menuMessage, setMenuMessage] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadDining() {
      setDiningLoading(true);
      setDiningError(null);
      try {
        const response = await fetch("/api/integrations/utd/dining", { cache: "no-store" });
        const body = await response.json() as DiningResponse & { error?: string };
        if (!response.ok) throw new Error(body.error || "Dining data unavailable.");
        if (!cancelled) setDining(body);
      } catch {
        if (!cancelled) setDiningError("Live UTD dining data could not be loaded right now.");
      } finally {
        if (!cancelled) setDiningLoading(false);
      }
    }

    void loadDining();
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

  const openNow = dining?.openNow ?? [];
  const diningHallWest = useMemo(() => (
    dining?.locations?.find((location) => /dining\s+hall\s+west/i.test(location.venue)) ?? null
  ), [dining?.locations]);

  const activeMenuPeriod = useMemo(() => {
    if (menuPeriods.length === 0) return null;
    return menuPeriods.find((period) => period.id === activePeriodId) ?? menuPeriods[0];
  }, [activePeriodId, menuPeriods]);

  const loadMenu = useCallback(async (locationId: string) => {
    setMenuLoading(true);
    setMenuMessage(null);
    try {
      const params = new URLSearchParams({ locationId });
      const response = await fetch(`/api/integrations/utd/dining/menu?${params}`, { cache: "no-store" });
      const body = await response.json() as MenuResponse;
      if (!response.ok) throw new Error(body.error || "Menu unavailable.");
      const periods = body.periods ?? [];
      setMenuPeriods(periods);
      setActivePeriodId(periods[0]?.id ?? null);
      setMenuMessage(body.message ?? (periods.length === 0 ? "No Dining Hall West menu is published right now." : null));
    } catch {
      setMenuPeriods([]);
      setActivePeriodId(null);
      setMenuMessage("The live Dining Hall West menu could not be loaded right now.");
    } finally {
      setMenuLoaded(true);
      setMenuLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activePanel !== "menu" || menuLoaded || menuLoading || !diningHallWest?.id) return;
    void loadMenu(diningHallWest.id);
  }, [activePanel, diningHallWest?.id, loadMenu, menuLoaded, menuLoading]);

  const dateLabel = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  if (!host) return null;

  return createPortal(
    <section className={styles.root} aria-label="UTD dining">
      <header className={styles.header}>
        <div>
          <span className={styles.kicker}>UTD Dining</span>
          <h2>Today’s dining</h2>
        </div>
        <span className={styles.date}>{dateLabel}</span>
      </header>

      <div className={styles.alerts}>
        <div className={styles.cardWrap} data-expanded={activePanel === "open"}>
          <button
            className={styles.card}
            type="button"
            aria-expanded={activePanel === "open"}
            onClick={() => setActivePanel((current) => current === "open" ? null : "open")}
          >
            <span className={styles.icon}><BellRing aria-hidden="true" size={22} /></span>
            <span className={styles.copy}>
              <small>UTD Dining</small>
              <strong>What’s open today</strong>
              <span>
                {diningLoading
                  ? "Loading live campus dining status…"
                  : openNow.length > 0
                    ? `${openNow.length} location${openNow.length === 1 ? "" : "s"} open right now.`
                    : "See today’s live campus dining status."}
              </span>
            </span>
            <ChevronDown className={styles.chevron} aria-hidden="true" size={19} />
          </button>

          {activePanel === "open" && (
            <div className={styles.details}>
              {diningLoading ? (
                <div className={styles.loading} role="status">Loading what’s open…</div>
              ) : diningError ? (
                <div className={styles.notice} role="status">{diningError}</div>
              ) : dining?.unavailable ? (
                <div className={styles.notice} role="status">{dining.message ?? "UTD dining data is temporarily unavailable."}</div>
              ) : openNow.length === 0 ? (
                <div className={styles.notice} role="status">{dining?.message ?? "No campus dining locations are reporting open right now."}</div>
              ) : (
                <div className={styles.locationList}>
                  {openNow.map((location) => (
                    <div className={styles.locationRow} key={`${location.id ?? location.area}:${location.venue}`}>
                      <div>
                        <strong>{location.venue}</strong>
                        <small>{location.area}</small>
                      </div>
                      <span data-soon={location.closingSoon}>
                        {location.closingSoon ? "Closing soon · " : ""}{location.hours}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className={styles.cardWrap} data-expanded={activePanel === "menu"}>
          <button
            className={styles.card}
            type="button"
            aria-expanded={activePanel === "menu"}
            onClick={() => setActivePanel((current) => current === "menu" ? null : "menu")}
          >
            <span className={styles.icon}><Utensils aria-hidden="true" size={22} /></span>
            <span className={styles.copy}>
              <small>Dining Hall West</small>
              <strong>What’s the food today?</strong>
              <span>View today’s Dining Hall West menu and stations inside LifeOS.</span>
            </span>
            <ChevronDown className={styles.chevron} aria-hidden="true" size={19} />
          </button>

          {activePanel === "menu" && (
            <div className={styles.details}>
              {diningLoading ? (
                <div className={styles.loading} role="status">Finding Dining Hall West…</div>
              ) : diningError ? (
                <div className={styles.notice} role="status">{diningError}</div>
              ) : !diningHallWest?.id ? (
                <div className={styles.notice} role="status">Dining Hall West’s live menu is not available right now.</div>
              ) : menuLoading ? (
                <div className={styles.loading} role="status">Loading today’s menu…</div>
              ) : menuMessage && menuPeriods.length === 0 ? (
                <div className={styles.notice} role="status">{menuMessage}</div>
              ) : activeMenuPeriod ? (
                <div className={styles.menuBrowser}>
                  {menuPeriods.length > 1 && (
                    <div className={styles.periodTabs} role="tablist" aria-label="Dining Hall West meal period">
                      {menuPeriods.map((period) => (
                        <button
                          type="button"
                          role="tab"
                          key={period.id}
                          aria-selected={period.id === activeMenuPeriod.id}
                          data-active={period.id === activeMenuPeriod.id}
                          onClick={() => setActivePeriodId(period.id)}
                        >
                          {period.name}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className={styles.menuCategories}>
                    {activeMenuPeriod.categories.map((category) => (
                      <section key={category.id}>
                        <h3>{category.name}</h3>
                        <div className={styles.menuItems}>
                          {category.items.map((item) => (
                            <article key={item.id}>
                              <div>
                                <strong>{item.name}</strong>
                                {item.description && <p>{item.description}</p>}
                                {item.labels.length > 0 && <small>{item.labels.slice(0, 3).join(" · ")}</small>}
                              </div>
                              {item.calories && <span>{item.calories} cal</span>}
                            </article>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                </div>
              ) : (
                <div className={styles.notice} role="status">No Dining Hall West menu is published right now.</div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>,
    host,
  );
}
