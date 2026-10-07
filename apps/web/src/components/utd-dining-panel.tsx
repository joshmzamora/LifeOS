"use client";

import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Search, UtensilsCrossed } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  diningMenuCache,
  fetchClientViewSnapshot,
  readClientViewSnapshot,
} from "@/lib/integrations/utd/client-view-cache";
import {
  preferredDiningMenuPeriodId,
  type UtdDiningLocation,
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
  { id: "vegetarian", label: "Vegetarian", terms: ["vegetarian"] },
  { id: "vegan", label: "Vegan", terms: ["vegan"] },
  { id: "gluten", label: "Gluten-friendly", terms: ["gluten"] },
] as const;

const DHW_MENU_URL = "https://dineoncampus.com/utdallasdining/whats-on-the-menu";

export function DhwMenuPanel({ location, loadingLocations }: { location?: UtdDiningLocation; loadingLocations: boolean }) {
  const [date, setDate] = useState(() => dallasDate());
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [periodId, setPeriodId] = useState("");
  const [followCurrentPeriod, setFollowCurrentPeriod] = useState(true);
  const [clock, setClock] = useState(() => new Date());
  const [menuQuery, setMenuQuery] = useState("");
  const [dietFilter, setDietFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());

  const initialCollapsedCategories = useCallback((periods: UtdDiningMenuPeriod[], nextPeriodId: string) => {
    if (!window.matchMedia("(max-width: 720px)").matches) return new Set<string>();
    const period = periods.find((item) => item.id === nextPeriodId) ?? periods[0];
    return new Set((period?.categories ?? []).slice(1).map((category) => category.id));
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!location?.id) return;
    let cancelled = false;
    const locationId = location.id;
    const load = async () => {
      const cache = diningMenuCache(locationId, date);
      const cached = readClientViewSnapshot<MenuResponse>(cache.key, cache.maxAgeMs);
      setLoading(!cached);
      setError("");
      if (cached) {
        setMenu(cached);
        const nextPeriodId = preferredDiningMenuPeriodId(cached.periods, date) ?? "";
        setPeriodId(nextPeriodId);
        setCollapsedCategories(initialCollapsedCategories(cached.periods, nextPeriodId));
        setFollowCurrentPeriod(true);
      }
      try {
        const body = await fetchClientViewSnapshot<MenuResponse>(cache.key, cache.url, cache);
        if (cancelled) return;
        setMenu(body);
        const nextPeriodId = preferredDiningMenuPeriodId(body.periods, date) ?? "";
        setPeriodId(nextPeriodId);
        setCollapsedCategories(initialCollapsedCategories(body.periods, nextPeriodId));
        setFollowCurrentPeriod(true);
      } catch (loadError) {
        if (!cancelled && !cached) setError(loadError instanceof Error ? loadError.message : "Dining Hall West menu could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [date, initialCollapsedCategories, location?.id]);

  const resolvedPeriodId = followCurrentPeriod && menu
    ? preferredDiningMenuPeriodId(menu.periods, date, clock)
    : periodId;
  const activePeriod = menu?.periods.find((period) => period.id === resolvedPeriodId) ?? menu?.periods[0];
  const canGoBack = date > dallasDate();
  const allPeriodItems = activePeriod?.categories.flatMap((category) => category.items) ?? [];
  const availableDietFilters = DINING_FILTERS.map((filter) => ({
    ...filter,
    count: allPeriodItems.filter((item) => {
      const searchable = `${item.name} ${item.description ?? ""} ${item.labels.join(" ")}`.toLowerCase();
      return filter.terms.some((term) => searchable.includes(term));
    }).length,
  })).filter((filter) => filter.count > 0);
  const filteredCategories = (activePeriod?.categories ?? []).map((category) => ({
    ...category,
    items: category.items.filter((item) => {
      const searchable = `${item.name} ${item.description ?? ""} ${item.labels.join(" ")}`.toLowerCase();
      if (menuQuery.trim() && !searchable.includes(menuQuery.trim().toLowerCase())) return false;
      if (dietFilter === "all") return true;
      const selected = DINING_FILTERS.find((filter) => filter.id === dietFilter);
      return selected?.terms.some((term) => searchable.includes(term)) ?? true;
    }),
  })).filter((category) => category.items.length > 0);
  const visibleItemCount = filteredCategories.reduce((total, category) => total + category.items.length, 0);
  const changeDate = (offset: number) => {
    setDate((current) => shiftDate(current, offset));
    setFollowCurrentPeriod(true);
    setMenuQuery("");
    setDietFilter("all");
  };
  const choosePeriod = (nextPeriodId: string) => {
    setPeriodId(nextPeriodId);
    setCollapsedCategories(initialCollapsedCategories(menu?.periods ?? [], nextPeriodId));
    setFollowCurrentPeriod(false);
    setMenuQuery("");
    setDietFilter("all");
  };

  return (
    <div className="dhw-panel">
      <div className="dhw-date-bar">
        <button type="button" onClick={() => changeDate(-1)} disabled={!canGoBack} aria-label="Previous day"><ChevronLeft size={18} /></button>
        <div><span>Menu for</span><strong>{dateLabel(date)}</strong><small>{new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))}</small></div>
        <button type="button" onClick={() => changeDate(1)} aria-label="Next day"><ChevronRight size={18} /></button>
      </div>

      <section className="dhw-location-summary" data-open={location?.open === true || undefined} aria-label="Dining Hall West status">
        <div><span className="utd-campus-live-dot" data-open={location?.open === true} /><span><strong>Dining Hall West</strong><small>{location?.hours || "Live hours unavailable"}</small></span></div>
        <b>{loadingLocations ? "Checking" : location?.open === true ? location.closingSoon ? "Closing soon" : "Open now" : location?.open === false ? "Closed now" : "Check hours"}</b>
      </section>

      {loadingLocations || loading ? <UtdCampusLoadingRows /> : !location?.id ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Menu source is not reporting yet</strong><p>Dining Hall West was not returned by the live location feed. Check the official menu while it refreshes.</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open official menu <ArrowUpRight size={14} /></a></div>
      ) : error || menu?.unavailable ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Today’s menu is temporarily unavailable</strong><p>{error || menu?.message}</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open Dine On Campus <ArrowUpRight size={14} /></a></div>
      ) : !menu || menu.periods.length === 0 ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>No menu is posted for this day</strong><p>That usually means the dining provider has not published this date yet.</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Check official menu <ArrowUpRight size={14} /></a></div>
      ) : (
        <>
          <nav className="dhw-period-tabs" aria-label="Meal periods">{menu.periods.map((period) => <button type="button" key={period.id} data-active={activePeriod?.id === period.id} onClick={() => choosePeriod(period.id)}>{period.name}<span>{period.categories.reduce((total, category) => total + category.items.length, 0)}</span></button>)}</nav>
          <section className="dhw-menu-tools">
            <div className="dhw-serving-summary"><span>Now browsing</span><strong>{activePeriod?.name}</strong><small>{allPeriodItems.length} dishes · {activePeriod?.categories.length ?? 0} stations</small></div>
            <label><Search size={17} aria-hidden /><input value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="Search dishes or stations" aria-label="Search Dining Hall West menu" /></label>
          </section>
          {availableDietFilters.length > 0 && <nav className="dhw-diet-filters" aria-label="Dietary filters">
            <button type="button" data-active={dietFilter === "all"} onClick={() => setDietFilter("all")}>Everything <span>{allPeriodItems.length}</span></button>
            {availableDietFilters.map((filter) => <button type="button" key={filter.id} data-active={dietFilter === filter.id} onClick={() => setDietFilter(filter.id)}>{filter.label} <span>{filter.count}</span></button>)}
          </nav>}
          {(menuQuery || dietFilter !== "all") && <div className="dhw-results-note"><span>{visibleItemCount} matching dishes</span><button type="button" onClick={() => { setMenuQuery(""); setDietFilter("all"); }}>Clear filters</button></div>}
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
      <div className="dhw-source"><span>Menu data: Dine On Campus</span><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">View source <ExternalLink size={13} /></a></div>
    </div>
  );
}
