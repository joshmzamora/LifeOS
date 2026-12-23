"use client";

/**
 * Daily Dining menu must show same-date cache immediately and revalidate without erasing data.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Search, SlidersHorizontal, UtensilsCrossed } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  diningMenuCache,
  isCacheableDiningMenu,
  fetchClientViewSnapshot,
  readClientViewSnapshot,
  DHW_LOCATION_ID,
  DINING_MENU_STALE_MAX_AGE_MS,
} from "@/lib/integrations/utd/client-view-cache";
import {
  preferredDiningMenuPeriodId,
  matchesDiningDiet,
  filterDiningMenuCategories,
  type DiningDietFilter,
  type UtdDiningLocation,
  type UtdDiningMenuCategory,
  type UtdDiningMenuPeriod,
} from "@/lib/integrations/utd/dining";
import {
  campusDateLabel as dateLabel,
  dallasDate,
  shiftCampusDate as shiftDate,
} from "@/lib/integrations/utd/campus-presentation";
import { UtdCampusLoadingRows } from "@/components/utd-campus-loading";

interface MenuResponse {
  periods: UtdDiningMenuPeriod[];
  unavailable: boolean;
  /** Some meals could not be loaded; the rest are valid. */
  incomplete?: boolean;
  message?: string;
  date?: string;
  fetchedAt?: string;
  sourceUrl: string;
}

const DINING_FILTERS = [
  { id: "vegetarian", label: "Vegetarian" },
  { id: "vegan", label: "Vegan" },
  { id: "gluten", label: "Gluten-friendly" },
] as const;

const DHW_MENU_URL = "https://dineoncampus.com/utdallasdining/whats-on-the-menu";

function readDiningMenuSnapshot(locationId: string, day: string, maxAgeMs: number): MenuResponse | null {
  const snapshot = readClientViewSnapshot<MenuResponse>(diningMenuCache(locationId, day).key, maxAgeMs);
  // Old persisted snapshots were not date-validated. Never render a menu for a
  // different date, even if it lives under today's key in browser storage.
  return isCacheableDiningMenu(snapshot, day) ? snapshot : null;
}

function isCondimentStation(name: string): boolean {
  return /condiments?|toppings?|dressings?|sauces?|fixings/i.test(name);
}

// Put meals before condiment counters. Keep original relative order inside each group.
export function orderedDiningCategories(categories: UtdDiningMenuCategory[]): UtdDiningMenuCategory[] {
  return [...categories].sort((a, b) => Number(isCondimentStation(a.name)) - Number(isCondimentStation(b.name)));
}

function initialCollapsedCategories(periods: UtdDiningMenuPeriod[], periodId: string): Set<string> {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function" || !window.matchMedia("(max-width: 720px)").matches) return new Set();
  const period = periods.find((item) => item.id === periodId) ?? periods[0];
  const categories = orderedDiningCategories(period?.categories ?? []);
  // One open food station keeps the first iPhone screen useful and the station list easy to scan.
  const foodStations = categories.filter((category) => !isCondimentStation(category.name)).slice(0, 1);
  const expanded = new Set((foodStations.length > 0 ? foodStations : categories.slice(0, 1)).map((category) => category.id));
  return new Set(categories.filter((category) => !expanded.has(category.id)).map((category) => category.id));
}

export function DhwMenuPanel({ location, loadingLocations }: { location?: UtdDiningLocation; loadingLocations: boolean }) {
  const [date, setDate] = useState(() => dallasDate());
  const [followToday, setFollowToday] = useState(true);
  const [initialMenu] = useState(() => {
    const day = dallasDate();
    return readDiningMenuSnapshot(DHW_LOCATION_ID, day, DINING_MENU_STALE_MAX_AGE_MS);
  });
  const [menu, setMenu] = useState<MenuResponse | null>(initialMenu);
  const lastGoodMenu = useRef<{ date: string; value: MenuResponse } | null>(
    initialMenu && !initialMenu.unavailable && initialMenu.periods.length > 0 ? { date, value: initialMenu } : null,
  );
  const preparedMeal = useRef("");
  const [periodId, setPeriodId] = useState("");
  const [followCurrentPeriod, setFollowCurrentPeriod] = useState(true);
  const [clock, setClock] = useState(() => new Date());
  const [menuQuery, setMenuQuery] = useState("");
  const [dietFilter, setDietFilter] = useState<DiningDietFilter>("all");
  const [showMenuOptions, setShowMenuOptions] = useState(false);
  const [loading, setLoading] = useState(() => !initialMenu);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(
    () => initialCollapsedCategories(
      initialMenu?.periods ?? [],
      preferredDiningMenuPeriodId(initialMenu?.periods ?? [], date) ?? "",
    ),
  );

  useLayoutEffect(() => {
    const syncDay = () => {
      setClock(new Date());
      const today = dallasDate();
      if (!followToday && date === today) {
        // A date picked in advance becomes the live day once midnight arrives.
        setFollowToday(true);
        return;
      }
      // A day browsed in advance can also pass entirely before the app is opened again.
      if (date === today || (!followToday && date > today)) return;
      // Installed PWAs can stay mounted overnight. A saved yesterday menu must
      // never remain the default after Dallas crosses into a new day.
      const saved = readDiningMenuSnapshot(location?.id ?? DHW_LOCATION_ID, today, DINING_MENU_STALE_MAX_AGE_MS);
      if (saved && !saved.unavailable && saved.periods.length > 0) lastGoodMenu.current = { date: today, value: saved };
      setFollowToday(true);
      setDate(today);
      setMenu(saved);
      setLoading(!saved);
      setPeriodId("");
      setFollowCurrentPeriod(true);
      setMenuQuery("");
      setDietFilter("all");
      setShowMenuOptions(false);
      setRetryCount(0);
    };
    const timer = window.setInterval(syncDay, 60_000);
    window.addEventListener("focus", syncDay);
    document.addEventListener("visibilitychange", syncDay);
    // React Activity reconnects layout effects before paint when Dining is
    // revealed, even if window focus and visibility did not change.
    syncDay();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", syncDay);
      document.removeEventListener("visibilitychange", syncDay);
    };
  }, [date, followToday, location?.id]);

  useEffect(() => {
    let cancelled = false;
    const locationId = location?.id ?? DHW_LOCATION_ID;
    const load = async () => {
      const cache = diningMenuCache(locationId, date);
      const saved = readDiningMenuSnapshot(locationId, date, DINING_MENU_STALE_MAX_AGE_MS);
      // The fetch cache can hold an unavailable response after a provider outage.
      // A manual retry must keep the good menu already visible in this view.
      const cached = retryCount > 0 && lastGoodMenu.current?.date === date
        ? lastGoodMenu.current.value : saved;
      const fresh = readDiningMenuSnapshot(locationId, date, cache.maxAgeMs);
      if (cached && !cached.unavailable && cached.periods.length > 0) lastGoodMenu.current = { date, value: cached };
      setMenu(cached);
      setLoading(!cached);
      setRefreshing(Boolean(cached && (!fresh || retryCount > 0)));
      setError("");
      setRefreshError("");
      if (cached && retryCount === 0) {
        const nextPeriodId = preferredDiningMenuPeriodId(cached.periods, date) ?? "";
        const meal = `${date}:${nextPeriodId}`;
        // React Activity reruns this effect when Dining is shown again. Keep the
        // user's meal and open stations until a different meal is being served.
        if (preparedMeal.current !== meal) {
          preparedMeal.current = meal;
          setPeriodId(nextPeriodId);
          setCollapsedCategories(initialCollapsedCategories(cached.periods, nextPeriodId));
          setFollowCurrentPeriod(true);
        }
      }
      try {
        const body = await fetchClientViewSnapshot<MenuResponse>(
          cache.key, cache.url, {
            ...cache,
            force: Boolean((cached && !fresh) || retryCount > 0),
            shouldCache: (value) => isCacheableDiningMenu(value, date),
          },
        );
        if (cancelled) return;
        if (!body || !Array.isArray(body.periods) || typeof body.unavailable !== "boolean") {
          throw new Error("Dining menu response could not be read. Please try again.");
        }
        if (body.date && body.date !== date) throw new Error("The menu returned for a different day. Please try again.");
        if (!body.unavailable && body.periods.length > 0 && !isCacheableDiningMenu({ ...body, incomplete: false }, date)) {
          throw new Error("Dining menu response could not be read. Please try again.");
        }
        // The provider can return a valid HTTP response with unavailable=true.
        // Keep the saved menu for this date rather than replacing it with an error.
        if ((body.unavailable || body.incomplete) && cached && !cached.unavailable && cached.periods.length > 0) {
          setRefreshError("The latest menu is unavailable. Showing saved dishes.");
          return;
        }
        if (!body.unavailable && body.periods.length > 0) lastGoodMenu.current = { date, value: body };
        setMenu(body);
        if (body.incomplete) setRefreshError("Some meals could not be loaded.");
        if (!cached) {
          const nextPeriodId = preferredDiningMenuPeriodId(body.periods, date) ?? "";
          preparedMeal.current = `${date}:${nextPeriodId}`;
          setPeriodId(nextPeriodId);
          setCollapsedCategories(initialCollapsedCategories(body.periods, nextPeriodId));
        }
        // A quiet background refresh must not reset the user's chosen meal or open stations.
      } catch {
        if (!cancelled) {
          // Upstream network/HTTP/parser errors are implementation details.
          if (cached && !cached.unavailable && cached.periods.length > 0) {
            setRefreshError("Could not update the menu. Showing saved dishes.");
          } else {
            setError("Dining Hall West menu could not be loaded. Please try again.");
          }
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [date, location?.id, retryCount]);

  const resolvedPeriodId = followCurrentPeriod && menu
    ? preferredDiningMenuPeriodId(menu.periods, date, clock)
    : periodId;
  const activePeriod = menu?.periods.find((period) => period.id === resolvedPeriodId) ?? menu?.periods[0];
  const collapseScope = `${date}:${activePeriod?.id ?? ""}`;
  const previousCollapseScope = useRef(collapseScope);
  useLayoutEffect(() => {
    if (previousCollapseScope.current === collapseScope) return;
    previousCollapseScope.current = collapseScope;
    if (followCurrentPeriod) preparedMeal.current = collapseScope;
    // A clock-driven meal switch must open the first station for that meal,
    // not keep breakfast's station IDs (or expand every new lunch station).
    setCollapsedCategories(initialCollapsedCategories(menu?.periods ?? [], activePeriod?.id ?? ""));
  }, [collapseScope, followCurrentPeriod, menu?.periods, activePeriod?.id]);
  const today = dallasDate();
  const canGoBack = date > today;
  const allPeriodItems = useMemo(() => activePeriod?.categories.flatMap((category) => category.items) ?? [], [activePeriod]);
  const availableDietFilters = useMemo(() => DINING_FILTERS.map((filter) => ({
    ...filter,
    count: allPeriodItems.filter((item) => matchesDiningDiet(item, filter.id)).length,
  })).filter((filter) => filter.count > 0), [allPeriodItems]);
  const filteredCategories = useMemo(() => filterDiningMenuCategories(
    orderedDiningCategories(activePeriod?.categories ?? []),
    menuQuery,
    dietFilter,
  ), [activePeriod, menuQuery, dietFilter]);
  const visibleItemCount = filteredCategories.reduce((total, category) => total + category.items.length, 0);
  const showDate = (nextDate: string) => {
    const saved = readDiningMenuSnapshot(location?.id ?? DHW_LOCATION_ID, nextDate, DINING_MENU_STALE_MAX_AGE_MS);
    // Swap data by date immediately so switching days never flashes yesterday's dishes.
    if (saved && !saved.unavailable && saved.periods.length > 0) lastGoodMenu.current = { date: nextDate, value: saved };
    setFollowToday(nextDate === dallasDate());
    setDate(nextDate);
    setMenu(saved);
    setLoading(!saved);
    setPeriodId("");
    setFollowCurrentPeriod(true);
    setMenuQuery("");
    setDietFilter("all");
    setShowMenuOptions(false);
    setError("");
    setRefreshError("");
    setRetryCount(0);
  };
  const changeDate = (offset: number) => showDate(shiftDate(date, offset));
  const choosePeriod = (nextPeriodId: string) => {
    setPeriodId(nextPeriodId);
    setCollapsedCategories(initialCollapsedCategories(menu?.periods ?? [], nextPeriodId));
    setFollowCurrentPeriod(false);
    setMenuQuery("");
    setDietFilter("all");
    setShowMenuOptions(false);
  };

  return (
    <div className="dhw-panel" data-options-open={showMenuOptions} data-filtered={Boolean(menuQuery || dietFilter !== "all")}>
      <header className="lifeos-page-header">
        <div>
          <h1 className="lifeos-page-title">Dining</h1>
          <p>{new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))}</p>
        </div>
        <div className="lifeos-stepper" role="group" aria-label="Change dining day">
          <button type="button" onClick={() => changeDate(-1)} disabled={!canGoBack} aria-label="Previous day"><ChevronLeft size={18} aria-hidden="true" /></button>
          <button type="button" onClick={() => showDate(today)} aria-label={date === today ? undefined : "Back to today"}>Today</button>
          <button type="button" onClick={() => changeDate(1)} aria-label="Next day"><ChevronRight size={18} aria-hidden="true" /></button>
        </div>
      </header>

      <section className="dhw-location-summary" data-open={location?.open === true || undefined} aria-label="Dining Hall West status">
        <div><span className="utd-campus-live-dot" data-open={location?.open === true} /><span><strong>Dining Hall West</strong><small title={location?.hours}>{location?.hours || "Hours updating"}</small></span></div>
        <b>{loadingLocations ? "Checking" : location?.open === true ? location.closingSoon ? "Closing soon" : "Open now" : location?.open === false ? "Closed now" : "Check hours"}</b>
      </section>

      {loading ? <div role="status" aria-label={`Loading Dining Hall West menu for ${dateLabel(date)}`}><UtdCampusLoadingRows /></div> : error || menu?.unavailable ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Menu temporarily unavailable for {dateLabel(date).toLowerCase()}</strong><p>{error || menu?.message}</p><button type="button" onClick={() => setRetryCount((value) => value + 1)}>Try again</button><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open Dine On Campus <ArrowUpRight size={14} /></a></div>
      ) : !menu || menu.periods.length === 0 ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>No menu is posted for this day</strong><p>That usually means the dining provider has not published this date yet.</p><button type="button" onClick={() => setRetryCount((value) => value + 1)}>Check again</button><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Check official menu <ArrowUpRight size={14} /></a></div>
      ) : (
        <>
          <nav data-switches-content="" className="lifeos-segmented dhw-period-tabs" aria-label="Meal periods">{menu.periods.map((period) => <button type="button" key={period.id} aria-pressed={activePeriod?.id === period.id} data-active={activePeriod?.id === period.id} onClick={() => choosePeriod(period.id)}>{period.name}<span>{period.categories.reduce((total, category) => total + category.items.length, 0)}</span></button>)}</nav>
          {refreshError && <div className="utd-campus-alert" role="status"><span>{refreshError}</span><button type="button" onClick={() => setRetryCount((value) => value + 1)}>Try again</button></div>}
          <button className="dhw-mobile-options-toggle" type="button" aria-expanded={showMenuOptions} aria-controls="dhw-search-filters" onClick={() => setShowMenuOptions(value => !value)}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>{menuQuery || dietFilter !== "all" ? "Filters active" : "Search & filters"}</span>
            <ChevronDown size={16} aria-hidden="true" data-open={showMenuOptions || undefined} />
          </button>
          <div id="dhw-search-filters" className="dhw-search-filters">
            <section className="dhw-menu-tools">
            <div className="dhw-serving-summary"><span>{allPeriodItems.length} dishes · {activePeriod?.categories.length ?? 0} stations</span>{refreshing && <small role="status">Updating menu…</small>}</div>
            <label><Search size={17} aria-hidden /><input type="search" enterKeyHint="search" onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="Search dishes or stations" aria-label="Search Dining Hall West menu" /></label>
          </section>
          {availableDietFilters.length > 0 && <nav className="lifeos-filters dhw-diet-filters" aria-label="Dietary filters">
            <button type="button" aria-pressed={dietFilter === "all"} data-active={dietFilter === "all"} onClick={() => setDietFilter("all")}>Everything <span>{allPeriodItems.length}</span></button>
            {availableDietFilters.map((filter) => <button type="button" key={filter.id} aria-pressed={dietFilter === filter.id} data-active={dietFilter === filter.id} onClick={() => setDietFilter(filter.id)}>{filter.label} <span>{filter.count}</span></button>)}
          </nav>}
          </div>
          {(menuQuery || dietFilter !== "all") && visibleItemCount > 0 && <div className="dhw-results-note"><span>{visibleItemCount} matching dishes</span><button type="button" onClick={() => { setMenuQuery(""); setDietFilter("all"); }}>Clear filters</button></div>}
          {filteredCategories.length === 0 ? (
            <div className="utd-campus-empty"><Search size={24} aria-hidden /><strong>No dishes match</strong><p>Try another term or clear the dietary filter.</p><button type="button" onClick={() => { setMenuQuery(""); setDietFilter("all"); }}>Show the full menu</button></div>
          ) : <div className="dhw-menu-grid">
            {filteredCategories.map((category) => {
              const collapsed = !menuQuery && dietFilter === "all" && collapsedCategories.has(category.id);
              return <section key={category.id} data-collapsed={collapsed || undefined}>
                <button className="dhw-category-heading" type="button" aria-expanded={!collapsed} onClick={() => setCollapsedCategories((current) => {
                  const next = new Set(current);
                  if (next.has(category.id)) next.delete(category.id);
                  else next.add(category.id);
                  return next;
                })}><h3>{category.name}</h3><span>{category.items.length}</span><ChevronDown size={16} aria-hidden data-open={!collapsed || undefined} /></button>
                {!collapsed && <div className="dhw-item-list">{category.items.map((item) => <article key={item.id}><div><strong>{item.name}</strong>{item.description && <p>{item.description}</p>}</div><div>{item.calories && <span>{item.calories} cal</span>}{item.labels.slice(0, 3).map((label) => <em key={label}>{label}</em>)}</div></article>)}</div>}
              </section>;
            })}
          </div>}
        </>
      )}
      {!loading && !error && menu && !menu.unavailable && menu.periods.length > 0 && <div className="dhw-source"><span>Menu data: Dine On Campus</span><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">View source <ExternalLink size={13} /></a></div>}
    </div>
  );
}
