"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { BellRing, ChevronDown, ChevronRight, Utensils, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  preferredDiningMenuPeriodId,
  type UtdDiningLocation,
  type UtdDiningMenuPeriod,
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

const DINING_MENU_EXPANSION_KEY = "lifeos.dining-menu-expanded.v1";
const PREVIEW_CATEGORY_LIMIT = 3;
const PREVIEW_ITEM_LIMIT = 2;

function activeCoreView(): string | undefined {
  return document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav")?.dataset.activeView
    ?? document.querySelector<HTMLElement>(".sidebar .primary-nav")?.dataset.activeView;
}

function isPreviewNoiseCategory(name: string): boolean {
  return /(condiment|toppings?|sauces?|dressings?|garnish)/i.test(name);
}

function expansionKey(periodId: string, categoryId: string): string {
  return `${periodId}:${categoryId}`;
}

function loadExpandedMenuCategories(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(profileLocalStorage().getItem(DINING_MENU_EXPANSION_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((value: unknown): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
}

function saveExpandedMenuCategories(keys: string[]): void {
  try {
    profileLocalStorage().setItem(DINING_MENU_EXPANSION_KEY, JSON.stringify(keys));
  } catch {
    // The full menu still works if browser storage is unavailable.
  }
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
  const [followCurrentPeriod, setFollowCurrentPeriod] = useState(true);
  const [menuLoaded, setMenuLoaded] = useState(false);
  const [menuMessage, setMenuMessage] = useState<string | null>(null);
  const [fullMenuOpen, setFullMenuOpen] = useState(false);
  const [expandedMenuCategories, setExpandedMenuCategories] = useState<string[]>(loadExpandedMenuCategories);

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

  useEffect(() => {
    if (!fullMenuOpen) return;

    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullMenuOpen(false);
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [fullMenuOpen]);

  const openNow = dining?.openNow ?? [];
  const diningHallWest = useMemo(() => (
    dining?.locations?.find((location) => /dining\s+hall\s+west/i.test(location.venue)) ?? null
  ), [dining?.locations]);

  const activeMenuPeriod = useMemo(() => {
    if (menuPeriods.length === 0) return null;
    const resolvedPeriodId = followCurrentPeriod
      ? preferredDiningMenuPeriodId(menuPeriods, undefined, now)
      : activePeriodId;
    return menuPeriods.find((period) => period.id === resolvedPeriodId) ?? menuPeriods[0];
  }, [activePeriodId, followCurrentPeriod, menuPeriods, now]);

  const previewMenu = useMemo(() => {
    if (!activeMenuPeriod) return { categories: [], remainingCategories: 0 };
    const usefulCategories = activeMenuPeriod.categories.filter((category) => !isPreviewNoiseCategory(category.name));
    const previewSource = usefulCategories.length > 0 ? usefulCategories : activeMenuPeriod.categories;
    return {
      categories: previewSource.slice(0, PREVIEW_CATEGORY_LIMIT),
      remainingCategories: Math.max(0, previewSource.length - PREVIEW_CATEGORY_LIMIT),
    };
  }, [activeMenuPeriod]);

  useEffect(() => {
    if (activePanel !== "menu" || menuLoaded || !diningHallWest?.id) return;
    const controller = new AbortController();
    const locationId = diningHallWest.id;

    void (async () => {
      try {
        const params = new URLSearchParams({ locationId });
        const response = await fetch(`/api/integrations/utd/dining/menu?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json() as MenuResponse;
        if (!response.ok) throw new Error(body.error || "Menu unavailable.");
        const periods = body.periods ?? [];
        setMenuPeriods(periods);
        setActivePeriodId(preferredDiningMenuPeriodId(periods));
        setFollowCurrentPeriod(true);
        setMenuMessage(body.message ?? (periods.length === 0 ? "No Dining Hall West menu is published right now." : null));
      } catch {
        if (controller.signal.aborted) return;
        setMenuPeriods([]);
        setActivePeriodId(null);
        setMenuMessage("The live Dining Hall West menu could not be loaded right now.");
      } finally {
        if (!controller.signal.aborted) setMenuLoaded(true);
      }
    })();

    return () => controller.abort();
  }, [activePanel, diningHallWest?.id, menuLoaded]);

  const menuLoading = activePanel === "menu" && Boolean(diningHallWest?.id) && !menuLoaded;

  const togglePanel = (panel: DiningPanel) => {
    const next = activePanel === panel ? null : panel;
    if (next !== "menu") setFullMenuOpen(false);
    setActivePanel(next);
  };

  const toggleMenuCategory = useCallback((periodId: string, categoryId: string) => {
    const key = expansionKey(periodId, categoryId);
    setExpandedMenuCategories((current) => {
      const next = current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key];
      saveExpandedMenuCategories(next);
      return next;
    });
  }, []);

  const dateLabel = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  if (!host) return null;

  return createPortal(
    <>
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
              onClick={() => togglePanel("open")}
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
              onClick={() => togglePanel("menu")}
            >
              <span className={styles.icon}><Utensils aria-hidden="true" size={22} /></span>
              <span className={styles.copy}>
                <small>Dining Hall West</small>
                <strong>What’s the food today?</strong>
                <span>Quick look at today’s menu. Open the full menu only when you need it.</span>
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
                            onClick={() => { setActivePeriodId(period.id); setFollowCurrentPeriod(false); }}
                          >
                            {period.name}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className={styles.menuPreview}>
                      <div className={styles.previewHeading}>
                        <div>
                          <small>Quick look</small>
                          <strong>{activeMenuPeriod.name}</strong>
                        </div>
                        <span>{activeMenuPeriod.categories.length} stations</span>
                      </div>

                      {previewMenu.categories.map((category) => {
                        const visibleItems = category.items.slice(0, PREVIEW_ITEM_LIMIT);
                        const remainingItems = Math.max(0, category.items.length - visibleItems.length);
                        return (
                          <section className={styles.previewCategory} key={category.id}>
                            <div className={styles.previewCategoryHeading}>
                              <h3>{category.name}</h3>
                              <span>{category.items.length} items</span>
                            </div>
                            <div className={styles.previewItems}>
                              {visibleItems.map((item) => (
                                <div className={styles.previewItem} key={item.id}>
                                  <strong>{item.name}</strong>
                                  {item.labels.length > 0 && <small>{item.labels.slice(0, 2).join(" · ")}</small>}
                                </div>
                              ))}
                              {remainingItems > 0 && <small className={styles.previewMoreItems}>+ {remainingItems} more</small>}
                            </div>
                          </section>
                        );
                      })}

                      {previewMenu.remainingCategories > 0 && (
                        <div className={styles.previewMoreStations}>
                          + {previewMenu.remainingCategories} more station{previewMenu.remainingCategories === 1 ? "" : "s"} in the full menu
                        </div>
                      )}

                      <button className={styles.fullMenuButton} type="button" onClick={() => setFullMenuOpen(true)}>
                        <span>View full menu</span>
                        <ChevronRight aria-hidden="true" size={16} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.notice} role="status">No Dining Hall West menu is published right now.</div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {fullMenuOpen && activeMenuPeriod && (
        <div
          className={styles.menuOverlay}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setFullMenuOpen(false);
          }}
        >
          <section
            className={styles.fullMenuSheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="utd-full-menu-title"
          >
            <header className={styles.fullMenuHeader}>
              <div>
                <span className={styles.kicker}>Dining Hall West</span>
                <h2 id="utd-full-menu-title">Full menu</h2>
                <small>{activeMenuPeriod.name} · {dateLabel}</small>
              </div>
              <button
                className={styles.fullMenuClose}
                type="button"
                aria-label="Close full dining menu"
                onClick={() => setFullMenuOpen(false)}
              >
                <X aria-hidden="true" size={20} />
              </button>
            </header>

            {menuPeriods.length > 1 && (
              <div className={`${styles.periodTabs} ${styles.fullMenuPeriodTabs}`} role="tablist" aria-label="Dining Hall West meal period">
                {menuPeriods.map((period) => (
                  <button
                    type="button"
                    role="tab"
                    key={period.id}
                    aria-selected={period.id === activeMenuPeriod.id}
                    data-active={period.id === activeMenuPeriod.id}
                    onClick={() => { setActivePeriodId(period.id); setFollowCurrentPeriod(false); }}
                  >
                    {period.name}
                  </button>
                ))}
              </div>
            )}

            <div className={styles.fullMenuContent}>
              {activeMenuPeriod.categories.map((category) => {
                const categoryKey = expansionKey(activeMenuPeriod.id, category.id);
                const expanded = expandedMenuCategories.includes(categoryKey);
                return (
                  <section className={styles.fullMenuCategory} key={category.id}>
                    <button
                      className={styles.categoryToggle}
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => toggleMenuCategory(activeMenuPeriod.id, category.id)}
                    >
                      <span>
                        <strong>{category.name}</strong>
                        <small>{category.items.length} item{category.items.length === 1 ? "" : "s"}</small>
                      </span>
                      <ChevronDown aria-hidden="true" size={18} />
                    </button>

                    {expanded && (
                      <div className={styles.fullMenuItems}>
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
                    )}
                  </section>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </>,
    host,
  );
}
