"use client";

import { ChevronRight, Clock3, Dumbbell, ExternalLink, MapPin, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { UtdDiningDayId, UtdDiningLocation, UtdDiningScheduleItem } from "@/lib/integrations/utd/dining";
import {
  campusDateLabel as dateLabel,
  dallasWeekday,
  liveDiningLocationFor as liveLocationFor,
  isDiningClosedForDay,
  isDiningOpenNow,
} from "@/lib/integrations/utd/campus-presentation";
import { matchesCampusPlace } from "@/lib/integrations/utd/place-search";
import type { CampusStatusResponse, DiningResponse } from "@/components/utd-campus-types";
import { UtdCampusLoadingRows } from "@/components/utd-campus-loading";
import { utdDiscoveryStyles as discovery } from "@/components/lifeos-style-classes";

const UREC_URL = "https://urec.utdallas.edu/";
const UTD_DINING_URL = "https://services.utdallas.edu/dining/";

type HoursFilter = "all" | "open" | "dining" | "facilities";

export function UtdHoursPanel({
  campus,
  dining,
  loading,
  onOpenDining,
}: {
  campus: CampusStatusResponse | null;
  dining: DiningResponse | null;
  loading: boolean;
  onOpenDining: () => void;
}) {
  const [query, setQuery] = useState("");
  /** Empty follows today, so the panel moves on at midnight. */
  const [selectedDay, setSelectedDay] = useState<UtdDiningDayId | "">("");
  const [showClosed, setShowClosed] = useState(false);
  const [filter, setFilter] = useState<HoursFilter>("all");
  const facilities = useMemo(() => [
    ...(campus?.library ? [campus.library] : []),
    ...(campus?.recreation ?? []),
  ], [campus]);
  const today = dallasWeekday();
  const schedule = dining?.schedule ?? [];
  const activeDay = schedule.find((day) => day.id === selectedDay)
    ?? schedule.find((day) => day.id === today)
    ?? schedule[0];
  const groupedDining = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const groups = new Map<string, UtdDiningScheduleItem[]>();
    if (filter === "facilities") return [];
    const ranked = [...(activeDay?.items ?? [])].sort((left, right) => {
      if (activeDay?.id !== today) return left.venue.localeCompare(right.venue);
      const leftLive = liveLocationFor(left, dining?.locations ?? []);
      const rightLive = liveLocationFor(right, dining?.locations ?? []);
      const rank = (item: UtdDiningScheduleItem, live?: UtdDiningLocation) => item.closed ? 3 : live?.open === true ? 0 : live?.open === false ? 2 : 1;
      return rank(left, leftLive) - rank(right, rightLive) || left.venue.localeCompare(right.venue);
    });
    for (const item of ranked) {
      const live = activeDay?.id === today ? liveLocationFor(item, dining?.locations ?? []) : undefined;
      if (!showClosed && isDiningClosedForDay(item, live, activeDay?.id === today)) continue;
      if (filter === "open" && !isDiningOpenNow(item, live, activeDay?.id === today)) continue;
      if (!matchesCampusPlace(normalizedQuery, `${item.area} ${item.venue} dining`)) continue;
      groups.set(item.area, [...(groups.get(item.area) ?? []), item]);
    }
    return [...groups.entries()];
  }, [activeDay, dining?.locations, filter, query, showClosed, today]);
  const visibleFacilities = facilities.filter((facility) => {
    if (filter === "dining") return false;
    if (filter === "open" && facility.open !== true) return false;
    if (!showClosed && facility.open === false) return false;
    return matchesCampusPlace(query, `${facility.name} campus facility ${campus?.library?.id === facility.id ? "library" : "recreation"}`);
  });
  const scheduledCount = activeDay?.items.filter((item) => !item.closed).length ?? 0;
  const viewingToday = activeDay?.id === today;
  const openDiningCount = viewingToday
    ? (activeDay?.items ?? []).filter((item) => isDiningOpenNow(item, liveLocationFor(item, dining?.locations ?? []), true)).length
    : scheduledCount;
  const openFacilityCount = facilities.filter((facility) => facility.open === true).length;
  const hasResults = groupedDining.length > 0 || visibleFacilities.length > 0;
  const chooseDay = (day: UtdDiningDayId) => {
    setSelectedDay(day === today ? "" : day);
    if (day !== today && filter === "open") setFilter("all");
  };

  return (
    <div className="utd-hours-panel">
      <section className="hours-overview" aria-label="UTD hours summary">
        {/* Nothing known is a dash: 0 would say that everything is closed. */}
        <div><span>{viewingToday || !activeDay ? "Open now" : activeDay.label}</span><strong>{activeDay ? openDiningCount : "–"}</strong><small>{viewingToday || !activeDay ? "dining locations" : "dining locations scheduled"}</small></div>
        <div><span>Campus facilities</span><strong>{facilities.length ? openFacilityCount : "–"}</strong><small>open right now</small></div>
      </section>
      {/* Someone asking for one place's hours needs them most when it is closed. */}
      <nav className={discovery.shortcuts} aria-label="UTD quick access">
        <button type="button" onClick={() => { setQuery(""); setSelectedDay(""); setFilter("open"); setShowClosed(false); }}><Clock3 size={18} aria-hidden />Open now</button>
        <button type="button" onClick={() => { setQuery("library"); setFilter("facilities"); setShowClosed(true); }}><Search size={18} aria-hidden />Library hours</button>
        <button type="button" onClick={() => { setQuery("gym"); setFilter("facilities"); setShowClosed(true); }}><Dumbbell size={18} aria-hidden />Recreation hours</button>
      </nav>
      <section className="hours-controls" aria-label="Filter campus hours">
        <label><Search size={18} aria-hidden /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search DHW, Starbucks, RCW…" aria-label="Search UTD places" /></label>
        <nav className="hours-filter-tabs lifeos-filters" aria-label="Place type">
          {([ ["all", "All"], ["open", "Open now"], ["dining", "Dining"], ["facilities", "Facilities"] ] as Array<[HoursFilter, string]>).map(([id, label]) => (
            <button type="button" key={id} data-active={filter === id} aria-pressed={filter === id} disabled={id === "open" && activeDay?.id !== today} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </nav>
      </section>

      {(query || filter !== "all") && <button className={discovery.reset} type="button" onClick={() => { setQuery(""); setFilter("all"); setShowClosed(false); }}>Clear search & filters</button>}
      {schedule.length > 0 && <details className={discovery.days}>
        <summary><strong>{activeDay?.id === today ? "Today" : activeDay?.label}</strong>Change day</summary>
        <nav className="hours-day-strip" aria-label="Dining schedule days">
        {schedule.map((day) => {
          const [weekday, date] = day.label.split(",").map((part) => part.trim());
          return <button type="button" key={day.id} data-active={activeDay?.id === day.id} aria-pressed={activeDay?.id === day.id} onClick={() => chooseDay(day.id)}><strong>{weekday.slice(0, 3)}</strong><span>{date || weekday}</span>{day.id === today && <small>Today</small>}</button>;
        })}
      </nav></details>}

      {!loading && visibleFacilities.length > 0 && <section className={`hours-facility-rail ${discovery.facilities}`} aria-label="Campus facilities today">
        <div>{visibleFacilities.map((facility) => <article key={facility.id} data-open={facility.open === true}>
          <span className="utd-campus-live-dot" data-open={facility.open === true} />
          <div><strong>{facility.name}</strong><small>{facility.hoursToday ?? "Hours unavailable"}</small></div>
          <b>{facility.open === true ? "Open" : facility.open === false ? "Closed" : "Check source"}</b>
        </article>)}</div>
      </section>}

      <div className="hours-toolbar">
        <button type="button" data-active={showClosed} aria-pressed={showClosed} onClick={() => setShowClosed((current) => !current)}>{showClosed ? "Showing closed" : "Closed hidden"}</button>
      </div>

      {loading ? <UtdCampusLoadingRows /> : !hasResults ? (activeDay || facilities.length > 0) && <div className="utd-campus-empty"><Search size={24} aria-hidden /><strong>No matching places</strong><p>Try a shorter search or show closed locations.</p></div> : (
        <div className="hours-schedule">
          {groupedDining.map(([area, items]) => <section className="hours-area-group" key={area}>
            <header><MapPin size={15} aria-hidden /><h2>{area}</h2><span>{items.length}</span></header>
            <div>
              {items.map((item) => {
                const live = activeDay?.id === today ? liveLocationFor(item, dining?.locations ?? []) : undefined;
                const status = item.closed ? "closed" : live?.open === true ? "open" : live?.open === false ? "closed-now" : "scheduled";
                const statusLabel = item.closed ? "Closed" : live?.open === true ? "Open now" : live?.open === false ? "Closed now" : "Scheduled";
                return <article className="hours-venue-row" key={`${area}-${item.venue}`}>
                  <span className="hours-status" data-status={status}>{statusLabel}</span>
                  <div className="hours-venue-copy"><strong>{item.venue}</strong><small>{item.closed ? "No service scheduled" : `${item.windows.length} service ${item.windows.length === 1 ? "window" : "windows"}`}</small></div>
                  <div className="hours-window-list">{item.closed ? <span>No service</span> : item.windows.map((window) => <span key={window}><Clock3 size={13} aria-hidden />{window}</span>)}</div>
                  {/dining\s*hall\s*west/i.test(item.venue) && <button className="hours-menu-link" type="button" onClick={onOpenDining}>View menu <ChevronRight size={13} aria-hidden /></button>}
                </article>;
              })}
            </div>
          </section>)}
        </div>
      )}
      <div className="hours-links"><span>{activeDay && `${scheduledCount} dining locations`}{dining?.scheduleSource === "official-snapshot" ? ` · snapshot ${dateLabel(dining.scheduleCheckedAt ?? "2026-08-29")}` : ""}</span><a href={UREC_URL} target="_blank" rel="noreferrer">UREC hours <ExternalLink size={13} /></a><a href={`${UTD_DINING_URL}#${activeDay?.id ?? today}`} target="_blank" rel="noreferrer">Official schedule <ExternalLink size={13} /></a></div>
    </div>
  );
}
