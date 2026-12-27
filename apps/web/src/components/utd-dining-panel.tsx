"use client";

/**
 * Daily Dining menu must show same-date cache immediately and revalidate without erasing data.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { prefersStill } from "@/lib/pwa/motion-tokens";
import { playHaptic } from "@/lib/haptics";
import { countUse } from "@/lib/stats/count";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Heart, Search, SlidersHorizontal, UtensilsCrossed } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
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
  type UtdDiningMenuItem,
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

/** What goes on or beside a meal. One row for all of them, under the food. */
const isSideStation = (name: string) => /condiments?|toppings?|dressings?|sauces?|fixings|salad bar|beverages?|drinks?/i.test(name);

// Put meals before condiment counters. Keep original relative order inside each group.
export function orderedDiningCategories(categories: UtdDiningMenuCategory[]): UtdDiningMenuCategory[] {
  return [...categories].sort((a, b) => Number(isSideStation(a.name)) - Number(isSideStation(b.name)));
}

/** The first dishes of a closed station, so the menu reads without opening anything. */
const PREVIEW = 4;
const DIET_MARKS = [["vegan", "VG", "Vegan"], ["vegetarian", "V", "Vegetarian"], ["gluten", "GF", "Gluten-friendly"]] as const;
/** The same rule as the filters. Vegan is vegetarian already. */
function dietMarks(item: UtdDiningMenuItem) {
  const marks = DIET_MARKS.filter(([diet]) => matchesDiningDiet(item, diet));
  return marks.filter(([diet]) => diet !== "vegetarian" || marks[0][0] !== "vegan");
}

const isPhone = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 720px)").matches;

/** On a phone every station starts as one row with its first dishes; a computer has room for all of them. */
function initialCollapsedCategories(periods: UtdDiningMenuPeriod[], periodId: string): Set<string> {
  if (!isPhone()) return new Set();
  const period = periods.find((item) => item.id === periodId) ?? periods[0];
  return new Set((period?.categories ?? []).map((category) => category.id));
}

const isClosedToday = (hours?: string) => /^closed\.?$/i.test(hours?.trim() ?? "");
/** "11:00 a.m. – 9:00 p.m." is long for a row. */
const shortHours = (hours: string) => hours.replace(/:00/g, "").replace(/\s*([ap])\.?m\.?/gi, (_, half: string) => ` ${half.toUpperCase()}M`).replace(/\s*[–-]\s*/g, "–");

/** The heading already says "Open" or "Closed now", so drop it from "Open. Closes at 9:00pm." */
const withoutState = (hours: string) => hours.trim().replace(/^(?:open|closed)(?:\.\s*|\s+(?=until\b))/i, "");
/** "Closed. Opens at 11 AM" is still today. "Closed. Opens Jan 19 at 8 AM" and "Opens tomorrow" are not. */
const opensAnotherDay = (hours: string) => /^closed\b/i.test(hours.trim()) && !/\b(?:until|opens at)\s+\d/i.test(hours);

/** Healthy refreshes, shared caches included, stay well under this. */
const STATUS_MAX_AGE_MS = 20 * 60_000;
/** Whether an answer from `fetchedAt` can still describe right now. An unreadable time is not judged. */
function isCurrentStatus(fetchedAt: string | undefined, now: Date): boolean {
  const at = new Date(fetchedAt ?? "");
  if (Number.isNaN(at.getTime())) return true;
  const day = (value: Date) => value.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  return now.getTime() - at.getTime() <= STATUS_MAX_AGE_MS && day(at) === day(now);
}

const isExtra = (name: string) => /^(?:(?:dinner|bread|wheat|white) rolls?|ketchup|mustard|mayonnaise|salt|pepper|butter|ranch dressing|soy sauce|hot sauce)$/i.test(name.trim());
// The provider changes IDs between menus. Only exact normalized dish names carry over.
const dishKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
function favoriteKey() {
  return "pod.dining.favorites.v1." + (resolvePersonalProfile(localStorage)?.id ?? "none");
}
function savedDishes() {
  try { return localStorage.getItem(favoriteKey()) || "[]"; } catch { return "[]"; }
}
function subscribeDishes(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener("pod-dishes", update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener("pod-dishes", update);
  };
}
function readDishes(raw: string): Set<string> {
  try {
    const names: unknown = JSON.parse(raw);
    if (Array.isArray(names)) return new Set(names.filter(name => typeof name === "string"));
  } catch { /* Ignore a damaged device preference. */ }
  return new Set();
}

export function DhwMenuPanel({ location, places = [], statusAt, loadingLocations }: { location?: UtdDiningLocation; /** Every place on campus, for a day the hall is closed. */ places?: UtdDiningLocation[]; /** When the status was read. */ statusAt?: string; loadingLocations: boolean }) {
  const stored = useSyncExternalStore(subscribeDishes, savedDishes, () => "[]");
  const favorites = useMemo(() => readDishes(stored), [stored]);
  const [favoriteError, setFavoriteError] = useState(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  function toggleDish(name: string) {
    const next = readDishes(savedDishes());
    const key = dishKey(name);
    if (!next.delete(key)) next.add(key);
    try {
      localStorage.setItem(favoriteKey(), JSON.stringify([...next]));
    } catch { setFavoriteError(true); return; }
    setFavoriteError(false);
    window.dispatchEvent(new Event("pod-dishes"));
    if (next.has(key)) countUse("dish-heart");
    playHaptic("selection");
  }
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
  const [showSides, setShowSides] = useState(false);
  const [loading, setLoading] = useState(() => !initialMenu);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  /** A quiet attempt leaves the screen as it is until there is something better. */
  const [attempt, setAttempt] = useState({ count: 0, quiet: false });
  const handledAttempt = useRef(attempt);
  const lastLoad = useRef(0);
  const retry = (quiet = false) => setAttempt((value) => ({ count: value.count + 1, quiet }));
  useEffect(() => {
    if (!error && !refreshError && !menu?.unavailable) return;
    const reconnect = () => retry();
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [error, refreshError, menu?.unavailable]);
  useEffect(() => {
    // Installed apps stay mounted for days, so coming back is when a menu is checked again.
    const resume = () => {
      if (document.visibilityState !== "visible" || loading || date < dallasDate()) return;
      const locationId = location?.id ?? DHW_LOCATION_ID;
      const failed = Boolean(error || refreshError || !menu || menu.unavailable);
      const empty = menu?.periods.length === 0;
      if (!failed && !empty && readDiningMenuSnapshot(locationId, date, diningMenuCache(locationId, date).maxAgeMs)) return;
      // An unposted menu gets the normal half hour. Anything else may ask again after a minute.
      const wait = !failed && empty ? diningMenuCache(locationId, date).maxAgeMs : 60_000;
      if (Math.abs(Date.now() - lastLoad.current) < wait) return;
      lastLoad.current = Date.now(); // Focus and visibility often fire together.
      retry(true);
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [date, location?.id, loading, menu, error, refreshError]);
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
      setAttempt({ count: 0, quiet: false });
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
    // React Activity reruns this effect when Dining is shown again. That is not another retry.
    const retrying = attempt.count > 0 && attempt !== handledAttempt.current;
    const quiet = retrying && attempt.quiet;
    handledAttempt.current = attempt;
    lastLoad.current = Date.now();
    const load = async () => {
      const cache = diningMenuCache(locationId, date);
      const saved = readDiningMenuSnapshot(locationId, date, DINING_MENU_STALE_MAX_AGE_MS);
      // The fetch cache can hold an unavailable response after a provider outage.
      // A manual retry must keep the good menu already visible in this view.
      const cached = retrying && lastGoodMenu.current?.date === date
        ? lastGoodMenu.current.value : saved;
      const fresh = readDiningMenuSnapshot(locationId, date, cache.maxAgeMs);
      if (cached && !cached.unavailable && cached.periods.length > 0) lastGoodMenu.current = { date, value: cached };
      if (!quiet) {
        setMenu(cached);
        setLoading(!cached);
        setError("");
        setRefreshError("");
      }
      setRefreshing(Boolean(cached && (!fresh || retrying)));
      if (cached && !retrying) {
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
            force: Boolean((cached && !fresh) || retrying),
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
        setError("");
        setRefreshError(body.incomplete ? "Some meals could not be loaded." : "");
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
  }, [date, location?.id, attempt]);

  const resolvedPeriodId = followCurrentPeriod && menu
    ? preferredDiningMenuPeriodId(menu.periods, date, clock)
    : periodId;
  const activePeriod = menu?.periods.find((period) => period.id === resolvedPeriodId) ?? menu?.periods[0];
  const collapseScope = `${date}:${activePeriod?.id ?? ""}`;
  const jump = useRef<{ scope: string; station: string; dish: string } | null>(null);
  const previousCollapseScope = useRef(collapseScope);
  useLayoutEffect(() => {
    if (previousCollapseScope.current === collapseScope) return;
    previousCollapseScope.current = collapseScope;
    if (followCurrentPeriod) preparedMeal.current = collapseScope;
    // A shortcut has already opened its destination. Only reset implicit meal changes.
    if (jump.current?.scope === collapseScope) return;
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
    setAttempt({ count: 0, quiet: false });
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

  const narrowed = Boolean(menuQuery || dietFilter !== "all");
  // Look only in the selected day's menu. During a search keep the same scope as the results.
  const returning = useMemo(() => {
    if (!favorites.size || !menu || !activePeriod) return [];
    // Start with the selected meal, then later meals, then the rest of the day.
    const index = menu.periods.indexOf(activePeriod);
    const periods = narrowed ? [activePeriod] : [...menu.periods.slice(index), ...menu.periods.slice(0, index)];
    return periods.flatMap(period => {
      const categories = period === activePeriod ? filteredCategories : period.categories;
      return categories.flatMap(category => category.items
        .filter(item => favorites.has(dishKey(item.name)))
        .map(item => ({ period, category, item })));
    });
  }, [menu, favorites, narrowed, activePeriod, filteredCategories]);

  function revealFavorite({ period, category, item }: typeof returning[number]) {
    jump.current = { scope: `${date}:${period.id}`, station: category.id, dish: item.id };
    if (period !== activePeriod) choosePeriod(period.id);
    if (isSideStation(category.name)) setShowSides(true);
    setCollapsedCategories(current => {
      const next = new Set(current);
      next.delete(category.id);
      return next;
    });
  }

  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const target = jump.current;
    jump.current = null;
    if (!target || target.scope !== collapseScope) return;
    const row = [...(grid.current?.querySelectorAll<HTMLElement>("article[data-liked]") ?? [])]
      .find(node => node.dataset.station === target.station && node.dataset.dish === target.dish);
    row?.querySelector("button")?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: "center", behavior: prefersStill() ? "instant" : "smooth" });
  });

  const foods = filteredCategories.filter((category) => !isSideStation(category.name));
  const sides = foods.length && !narrowed ? filteredCategories.filter((category) => isSideStation(category.name)) : [];
  const clearFilters = () => { setMenuQuery(""); setDietFilter("all"); };
  const dayText = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
  const noMenu = Boolean(error || !menu || menu.unavailable || menu.periods.length === 0);
  // The status is about right now, so it says nothing about another day.
  const statusIsCurrent = date === today && isCurrentStatus(statusAt, clock);
  const closed = statusIsCurrent && isClosedToday(location?.hours) && location?.open !== true;
  const status = !statusIsCurrent || loadingLocations || location?.open === undefined ? dayText
    : closed ? "Closed today"
      : `${location.open ? location.closingSoon ? "Closing soon" : "Open" : "Closed now"}${/\d/.test(location.hours) ? ` · ${shortHours(withoutState(location.hours))}` : ""}`.replace(/^Open · (?:until|closes at) /i, "Open until ");
  const elsewhere = places.filter((place) => place.open === true || (/\d/.test(place.hours) && !opensAnotherDay(place.hours)));

  const station = (category: UtdDiningMenuCategory) => {
    const liked = category.items.filter(item => favorites.has(dishKey(item.name)));
    const other = category.items.filter(item => !favorites.has(dishKey(item.name)));
    const preview = [...liked, ...other.sort((a, b) => Number(isExtra(a.name)) - Number(isExtra(b.name)))].slice(0, PREVIEW);
    const collapsed = !narrowed && collapsedCategories.has(category.id);
    return (
      <section key={category.id} data-collapsed={collapsed || undefined}>
        <button className="dhw-category-heading" type="button" aria-expanded={!collapsed} onClick={() => setCollapsedCategories((current) => {
          const next = new Set(current);
          if (next.has(category.id)) next.delete(category.id);
          else next.add(category.id);
          return next;
        })}>
          <span><h3>{category.name}</h3>{collapsed && <small>{preview.map((item, index) => <span key={item.id}>{index > 0 && ", "}{favorites.has(dishKey(item.name)) ? <b className="dhw-loved">♥ {item.name}</b> : item.name}</span>)}</small>}</span>
          <ChevronDown size={16} aria-hidden data-open={!collapsed || undefined} />
        </button>
        {!collapsed && <div className="dhw-item-list">{category.items.map((item) => (
          <article key={item.id} data-station={category.id} data-dish={item.id} data-liked={favorites.has(dishKey(item.name)) || undefined}>
            <div>
              <strong>{item.name}</strong>
              {item.description && <p>{item.description}</p>}
              <div className="dish-facts">{item.calories && <span>{item.calories} cal</span>}{typeof item.proteinGrams === "number" && <span>{item.proteinGrams} g protein</span>}{dietMarks(item).map(([, mark, name]) => <em key={mark} title={name}><span aria-hidden="true">{mark}</span><span className="lifeos-visually-hidden">{name}</span></em>)}</div>
            </div>
            <button type="button" className="dish-heart" aria-label={`Favorite ${item.name}`} aria-pressed={favorites.has(dishKey(item.name))} onClick={() => toggleDish(item.name)}><Heart size={19} aria-hidden="true" /></button>
          </article>
        ))}</div>}
      </section>
    );
  };

  return (
    <div className="dhw-panel" data-options-open={showMenuOptions} data-filtered={narrowed}>
      <header className="lifeos-page-header">
        <div>
          <h1 className="lifeos-page-title">Dining</h1>
          <p className="dhw-status" data-open={(statusIsCurrent && location?.open === true) || undefined}>{status}</p>
        </div>
        <div className="lifeos-stepper" role="group" aria-label="Change dining day">
          <button type="button" onClick={() => changeDate(-1)} disabled={!canGoBack} aria-label="Previous day"><ChevronLeft size={18} aria-hidden="true" /></button>
          <button type="button" onClick={() => showDate(today)} aria-label={date === today ? undefined : "Back to today"}>Today</button>
          <button type="button" onClick={() => changeDate(1)} aria-label="Next day"><ChevronRight size={18} aria-hidden="true" /></button>
        </div>
      </header>

      {loading ? <div role="status" aria-label={`Loading Dining Hall West menu for ${dateLabel(date)}`}><UtdCampusLoadingRows /></div> : noMenu && closed ? (
        elsewhere.length > 0 ? (
          <section className="dhw-elsewhere" aria-label="Open today">
            <h2>Open today</h2>
            <ul>{elsewhere.map((place) => <li key={`${place.area}${place.venue}`}><span><strong>{place.venue}</strong><small>{place.area.replace(/\s*\([A-Z]+\)$/, "")}</small></span><b>{shortHours(place.hours)}</b></li>)}</ul>
          </section>
        ) : <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Everything on campus is closed today</strong></div>
      ) : noMenu ? (
        <div className="simple-notice lifeos-retry" role="status">
          <span>{error || menu?.unavailable ? "The menu couldn’t load." : "No menu yet."}</span>
          <button type="button" className="lifeos-action" onClick={() => retry()}>Try again</button>
          <a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Dine On Campus <ArrowUpRight size={14} aria-hidden /></a>
        </div>
      ) : menu && (
        <>
          <div className="dhw-meals">
            <nav data-switches-content="" className="lifeos-segmented dhw-period-tabs" aria-label="Meal periods">{menu.periods.map((period) => <button type="button" key={period.id} aria-pressed={activePeriod?.id === period.id} data-active={activePeriod?.id === period.id} onClick={() => choosePeriod(period.id)}>{period.name}</button>)}</nav>
            <button className="dhw-mobile-options-toggle" type="button" aria-label={narrowed ? "Search and filters, on" : "Search and filters"} aria-expanded={showMenuOptions} aria-controls="dhw-search-filters" onClick={() => setShowMenuOptions(value => !value)}><SlidersHorizontal size={18} aria-hidden="true" /></button>
          </div>
          {favoriteError && <p role="alert">This device couldn’t save your favorites. Try again.</p>}
          {refreshError && <div className="utd-campus-alert simple-notice lifeos-retry" role="status"><span>{refreshError}</span><button type="button" className="lifeos-action" onClick={() => retry()}>Try again</button></div>}
          <div id="dhw-search-filters" className="dhw-search-filters">
            <section className="dhw-menu-tools">
              <label><Search size={17} aria-hidden /><input type="search" enterKeyHint="search" onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="Search dishes" aria-label="Search Dining Hall West menu" /></label>
            </section>
            {availableDietFilters.length > 0 && <nav className="lifeos-filters dhw-diet-filters" aria-label="Dietary filters">
              <button type="button" aria-pressed={dietFilter === "all"} data-active={dietFilter === "all"} onClick={() => setDietFilter("all")}>All</button>
              {availableDietFilters.map((filter) => <button type="button" key={filter.id} aria-pressed={dietFilter === filter.id} data-active={dietFilter === filter.id} onClick={() => setDietFilter(filter.id)}>{filter.label}</button>)}
            </nav>}
          </div>
          {returning.length > 0 && (
            <div className="dhw-favorites" role="group" aria-label="Favorites on the menu" key={collapseScope}>
              {returning.map(match => {
                const { period, category, item } = match;
                return (
                  <button key={JSON.stringify([period.id, category.id, item.id])} type="button"
                    aria-label={`Show ${item.name} at ${category.name} for ${period.name}`} onClick={() => revealFavorite(match)}>
                    <Heart size={16} fill="currentColor" aria-hidden="true" />
                    <span><strong>{item.name}</strong><small>{period.name} · {category.name}</small></span>
                  </button>
                );
              })}
            </div>
          )}
          {refreshing && <span className="lifeos-visually-hidden" role="status">Updating menu</span>}
          {narrowed && filteredCategories.length > 0 && !showMenuOptions && <div className="dhw-results-note"><span>Showing matches only</span><button type="button" onClick={clearFilters}>Clear</button></div>}
          {filteredCategories.length === 0 ? (
            <div className="utd-campus-empty"><Search size={24} aria-hidden /><strong>No dishes match</strong><button type="button" onClick={clearFilters}>Show the full menu</button></div>
          ) : (
            <div className="dhw-menu-grid" ref={grid}
              data-no-tab-swipe=""
              onTouchStart={({ touches }) => {
                const touch = touches[0];
                swipe.current = touches.length === 1 && touch.clientX > 32 && touch.clientX < window.innerWidth - 32 ? { x: touch.clientX, y: touch.clientY } : null;
              }}
              onTouchCancel={() => { swipe.current = null; }}
              onTouchEnd={({ changedTouches }) => {
                const start = swipe.current;
                swipe.current = null;
                if (!start || !activePeriod) return;
                const dx = changedTouches[0].clientX - start.x;
                if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(changedTouches[0].clientY - start.y) * 2) return;
                const next = menu.periods[menu.periods.indexOf(activePeriod) + (dx < 0 ? 1 : -1)];
                if (next) { choosePeriod(next.id); playHaptic("selection"); }
              }}>
              {(sides.length ? foods : filteredCategories).map(station)}
              {sides.length > 0 && (showSides ? sides.map(station)
                : <button type="button" className="event-more dhw-sides" onClick={() => setShowSides(true)}>{sides.length === 1 ? sides[0].name : "Salad bar, sauces and drinks"}</button>)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
