"use client";

/**
 * Daily Dining menu must show same-date cache immediately and revalidate without erasing data.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Search, SlidersHorizontal, UtensilsCrossed } from "lucide-react";
import { useEffect, useState } from "react";
import {
  diningMenuCache,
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
  const foodStations = categories.filter((category) => !isCondimentStation(category.name)).slice(0, 2);
  const expanded = new Set((foodStations.length > 0 ? foodStations : categories.slice(0, 1)).map((category) => category.id));
  return new Set(categories.filter((category) => !expanded.has(category.id)).map((category) => category.id));
}

export function DhwMenuPanel({ location, loadingLocations }: { location?: UtdDiningLocation; loadingLocations: boolean }) {
  const [date, setDate] = useState(() => dallasDate());
  const [initialMenu] = useState(() => {
    const day = dallasDate();
    return readClientViewSnapshot<MenuResponse>(
      diningMenuCache(DHW_LOCATION_ID, day).key, DINING_MENU_STALE_MAX_AGE_MS,
    );
  });
  const [menu, setMenu] = useState<MenuResponse | null>(initialMenu);
  const [periodId, setPeriodId] = useState("");
  const [followCurrentPeriod, setFollowCurrentPeriod] = useState(true);
  const [clock, setClock] = useState(() => new Date());
  const [menuQuery, setMenuQuery] = useState("");
  const [dietFilter, setDietFilter] = useState<DiningDietFilter>("all");
  const [showMenuOptions, setShowMenuOptions] = useState(false);
  const [loading, setLoading] = useState(() => !initialMenu);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(
    () => initialCollapsedCategories(
      initialMenu?.periods ?? [],
      preferredDiningMenuPeriodId(initialMenu?.periods ?? [], date) ?? "",
    ),
  );

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const locationId = location?.id ?? DHW_LOCATION_ID;
    const load = async () => {
      const cache = diningMenuCache(locationId, date);
      const cached = readClientViewSnapshot<MenuResponse>(cache.key, DINING_MENU_STALE_MAX_AGE_MS);
      const fresh = readClientViewSnapshot<MenuResponse>(cache.key, cache.maxAgeMs);
      setMenu(cached);
      setLoading(!cached);
      setRefreshing(Boolean(cached && !fresh));
      setError("");
      if (cached) {
        const nextPeriodId = preferredDiningMenuPeriodId(cached.periods, date) ?? "";
        setPeriodId(nextPeriodId);
        setCollapsedCategories(initialCollapsedCategories(cached.periods, nextPeriodId));
        setFollowCurrentPeriod(true);
      }
      try {
        const body = await fetchClientViewSnapshot<MenuResponse>(
          cache.key, cache.url, { ...cache, force: Boolean(cached && !fresh) },
        );
        if (cancelled) return;
        setMenu(body);
        if (!cached) {
          const nextPeriodId = preferredDiningMenuPeriodId(body.periods, date) ?? "";
          setPeriodId(nextPeriodId);
          setCollapsedCategories(initialCollapsedCategories(body.periods, nextPeriodId));
        }
        // A quiet background refresh must not reset the user's chosen meal or open stations.
      } catch (loadError) {
        if (!cancelled && !cached) setError(loadError instanceof Error ? loadError.message : "Dining Hall West menu could not be loaded.");
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [date, location?.id]);

  const resolvedPeriodId = followCurrentPeriod && menu
    ? preferredDiningMenuPeriodId(menu.periods, date, clock)
    : periodId;
  const activePeriod = menu?.periods.find((period) => period.id === resolvedPeriodId) ?? menu?.periods[0];
  const canGoBack = date > dallasDate();
  const allPeriodItems = activePeriod?.categories.flatMap((category) => category.items) ?? [];
  const availableDietFilters = DINING_FILTERS.map((filter) => ({
    ...filter,
    count: allPeriodItems.filter((item) => matchesDiningDiet(item, filter.id)).length,
  })).filter((filter) => filter.count > 0);
  const filteredCategories = filterDiningMenuCategories(
    orderedDiningCategories(activePeriod?.categories ?? []),
    menuQuery,
    dietFilter,
  );
  const visibleItemCount = filteredCategories.reduce((total, category) => total + category.items.length, 0);
  const changeDate = (offset: number) => {
    const nextDate = shiftDate(date, offset);
    const nextCache = diningMenuCache(location?.id ?? DHW_LOCATION_ID, nextDate);
    const saved = readClientViewSnapshot<MenuResponse>(nextCache.key, DINING_MENU_STALE_MAX_AGE_MS);
    // Swap data by date immediately so switching days never flashes yesterday's dishes.
    setDate(nextDate);
    setMenu(saved);
    setLoading(!saved);
    setFollowCurrentPeriod(true);
    setMenuQuery("");
    setDietFilter("all");
    setShowMenuOptions(false);
  };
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
      <div className="dhw-date-bar">
        <button type="button" onClick={() => changeDate(-1)} disabled={!canGoBack} aria-label="Previous day"><ChevronLeft size={18} /></button>
        <div><strong>{dateLabel(date)}</strong><small>{new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))}</small></div>
        <button type="button" onClick={() => changeDate(1)} aria-label="Next day"><ChevronRight size={18} /></button>
      </div>

      <section className="dhw-location-summary" data-open={location?.open === true || undefined} aria-label="Dining Hall West status">
        <div><span className="utd-campus-live-dot" data-open={location?.open === true} /><span><strong>Dining Hall West</strong><small title={location?.hours}>{location?.hours || "Hours updating"}</small></span></div>
        <b>{loadingLocations ? "Checking" : location?.open === true ? location.closingSoon ? "Closing soon" : "Open now" : location?.open === false ? "Closed now" : "Check hours"}</b>
      </section>

      {loading ? <UtdCampusLoadingRows /> : error || menu?.unavailable ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Today’s menu is temporarily unavailable</strong><p>{error || menu?.message}</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open Dine On Campus <ArrowUpRight size={14} /></a></div>
      ) : !menu || menu.periods.length === 0 ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>No menu is posted for this day</strong><p>That usually means the dining provider has not published this date yet.</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Check official menu <ArrowUpRight size={14} /></a></div>
      ) : (
        <>
          <nav className="dhw-period-tabs" aria-label="Meal periods">{menu.periods.map((period) => <button type="button" key={period.id} data-active={activePeriod?.id === period.id} onClick={() => choosePeriod(period.id)}>{period.name}<span>{period.categories.reduce((total, category) => total + category.items.length, 0)}</span></button>)}</nav>
          <button className="dhw-mobile-options-toggle" type="button" aria-expanded={showMenuOptions} aria-controls="dhw-search-filters" onClick={() => setShowMenuOptions(value => !value)}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>{menuQuery || dietFilter !== "all" ? "Filters active" : "Search & filters"}</span>
            <ChevronDown size={16} aria-hidden="true" data-open={showMenuOptions || undefined} />
          </button>
          <div id="dhw-search-filters" className="dhw-search-filters">
            <section className="dhw-menu-tools">
            <div className="dhw-serving-summary"><span>{allPeriodItems.length} dishes · {activePeriod?.categories.length ?? 0} stations</span>{refreshing && <small role="status">Updating menu…</small>}</div>
            <label><Search size={17} aria-hidden /><input value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="Search dishes or stations" aria-label="Search Dining Hall West menu" /></label>
          </section>
          {availableDietFilters.length > 0 && <nav className="dhw-diet-filters" aria-label="Dietary filters">
            <button type="button" data-active={dietFilter === "all"} onClick={() => setDietFilter("all")}>Everything <span>{allPeriodItems.length}</span></button>
            {availableDietFilters.map((filter) => <button type="button" key={filter.id} data-active={dietFilter === filter.id} onClick={() => setDietFilter(filter.id)}>{filter.label} <span>{filter.count}</span></button>)}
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
                {!collapsed && <div className="dhw-item-list">{category.items.map((item) => <article key={item.id}><div><strong>{item.name}</strong>{item.description && <p>{item.description}</p>}</div><div>{item.calories && <span>{item.calories}</span>}{item.labels.slice(0, 3).map((label) => <em key={label}>{label}</em>)}</div></article>)}</div>}
              </section>;
            })}
          </div>}
        </>
      )}
      {!loading && !error && menu && !menu.unavailable && menu.periods.length > 0 && <div className="dhw-source"><span>Menu data: Dine On Campus</span><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">View source <ExternalLink size={13} /></a></div>}
    </div>
  );
}
