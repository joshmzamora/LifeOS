"use client";

/** A small phone with the app's own tab bar, cards and rows in it. Nothing here is saved. */
import { Check, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { EventPoster, EventRow } from "@/components/events-view";
import { DESTINATIONS, Navigation, OPEN_TIDE_EVENT, tabKeyFor, type AppView, type UtdSection } from "@/components/navigation";
import { OrcaScene, type OrcaAct } from "@/components/orca-scene";
import { buildSections } from "@/lib/events/picks";
import { playHaptic } from "@/lib/haptics";
import { DALLAS_EVENTS_CACHE, isUsableUpcomingFeed, type UpcomingFeed } from "@/lib/integrations/utd/client-view-cache";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { TabKey } from "@/lib/preferences/preferences";
import { enterAfter } from "@/lib/pwa/entrance";

/** One line for every screen Pod has. A new destination doesn't compile until it has one. */
export const INSIDE: Record<TabKey, string> = {
  calendar: "What’s worth going to, on campus and around Dallas. Tap I’m in and your roommates see it.",
  gym: "Your next workout, ready to go. Log sets, see your progress, check if the rec center is open.",
  chores: "Whose turn it is, without the group chat. Everyone’s list in one place.",
  dining: "Tonight’s dining hall menu, and whether it’s open.",
  tide: "An orca you raise together. Chores feed it, workouts teach it tricks.",
  hours: "What’s open on campus right now.",
  todo: "Your own lists and notes, on every device.",
  settings: "Six vibes, or your own mix of color, lettering, corners and motion.",
  home: "On a computer: everything at a glance, in the order you like.",
};
const TABS: TabKey[] = ["calendar", "gym", "chores", "dining"];
export const isInDemo = (tab: TabKey) => TABS.includes(tab) || tab === "tide";

const soon = (days: number, hour: number) => { const date = new Date(); date.setDate(date.getDate() + days); date.setHours(hour, 0, 0, 0); return date; };
/** Until the real ones arrive, or when they can't. */
const sampleEvents = (): UtdEventCandidate[] => [["Movie Trivia Night", 1, 19, "Free"], ["Stand-up Comedy", 1, 20, "$10"], ["Sunday Run Club", 3, 9, "Free"], ["Live Music on the Lawn", 4, 19, "Free"]]
  .map(([title, days, hour, cost], index) => {
    const start = soon(Number(days), Number(hour));
    return { externalId: `sample-${index}`, title: String(title), start: start.toISOString(), end: new Date(start.getTime() + 7_200_000).toISOString(), allDay: false, venue: "Near you", cost: String(cost), url: "", sourceIds: ["visit-plano"] };
  });

function DemoEvents() {
  const [events, setEvents] = useState<UtdEventCandidate[]>(sampleEvents);
  const [now] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    // Not through the app's saved views: this page must leave nothing behind, or a newcomer would look like
    // someone who already uses Pod (lookAround in front-door.tsx).
    fetch(DALLAS_EVENTS_CACHE.url).then((response) => response.ok ? response.json() as Promise<UpcomingFeed> : null)
      .then((feed) => { if (active && isUsableUpcomingFeed(feed) && feed.events.length > 5) setEvents(feed.events); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const { top, rest } = useMemo(() => {
    const sections = buildSections(events, { now });
    return { top: sections.top, rest: [...sections.today, ...sections.weekend, ...sections.later.flatMap(({ events: list }) => list)].slice(0, 4) };
  }, [events, now]);
  const open = (event: UtdEventCandidate) => { if (event.url) window.open(event.url, "_blank", "noopener"); };
  return (
    <>
      {top && <EventPoster lead event={top} now={now} going={[]} hold={{}} onOpen={() => open(top)} />}
      <div className="event-list">{rest.map((event) => <EventRow key={event.externalId} event={event} now={now} going={[]} hold={{}} onOpen={() => open(event)} />)}</div>
    </>
  );
}

function Checklist({ items, label }: { items: Array<[string, string]>; label: string }) {
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  return (
    <ul className="simple-list" aria-label={label}>
      {items.map(([title, note]) => (
        <li key={title} className="simple-row" data-done={done.has(title) || undefined}>
          <button type="button" className="simple-check" aria-pressed={done.has(title)} onClick={() => {
            playHaptic("confirm");
            setDone((old) => { const next = new Set(old); if (!next.delete(title)) next.add(title); return next; });
          }}>
            <span className="suite-instance-check" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
            <span className="simple-copy"><strong>{title}</strong><small>{note}</small></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function DemoGym() {
  const [started, setStarted] = useState(false);
  const plan: Array<[string, string]> = [["Bench press", "3 × 8–10"], ["Lat pulldown", "3 × 10–12"], ["Shoulder press", "3 × 8–10"], ["Cable row", "3 × 10–12"]];
  if (started) return <Checklist label="Workout" items={plan} />;
  return (
    <section className="simple-card" aria-label="Next workout">
      <small>Up next</small>
      <h2>Upper A</h2>
      <ol>{plan.map(([name, sets]) => <li key={name}><span>{name}</span><small>{sets}</small></li>)}</ol>
      <button type="button" className="lifeos-action button-primary simple-start" onClick={() => setStarted(true)}>Start</button>
    </section>
  );
}

function DemoTide({ onClose }: { onClose(): void }) {
  const [trick, setTrick] = useState<{ act: OrcaAct; count: number }>({ act: null, count: 0 });
  const play = (act: OrcaAct) => { playHaptic("success"); setTrick(({ count }) => ({ act, count: count + 1 })); };
  return (
    <div className="demo-tide">
      <button type="button" className="demo-tide_close" aria-label="Close Tide" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      <OrcaScene act={trick.act} size="sheet" replay={trick.count} />
      <h3>Tide</h3>
      <p>Tide learned the backflip this week. Eight more chores and it grows up.</p>
      <div className="demo-tide_acts">
        <button type="button" className="lifeos-action" onClick={() => play("pet")}>Pet</button>
        <button type="button" className="lifeos-action" onClick={() => play("ball")}>Toss ball</button>
        <button type="button" className="lifeos-action" onClick={() => play("flip")}>Backflip</button>
      </div>
    </div>
  );
}

const SCREENS: Partial<Record<TabKey, () => ReactNode>> = {
  calendar: () => <DemoEvents />,
  gym: () => <DemoGym />,
  chores: () => <Checklist label="Your chores" items={[["Take out the trash", "Today"], ["Vacuum the living room", "This week"], ["Clean the bathroom", "Your turn until Sunday"], ["Buy dish soap", "Added by a roommate"]]} />,
  dining: () => (
    <div className="event-list">{[["Smash burger", "Grill"], ["Margherita pizza", "Oven"], ["Chicken tikka masala", "Global kitchen"], ["Soft serve", "Sweets, obviously"], ["Garlic green beans", "Vegan"]].map(([dish, place]) => (
      <div key={dish} className="event-row"><span className="event-row_copy"><strong>{dish}</strong><small>{place}</small></span></div>))}</div>
  ),
};
const NOTES: Partial<Record<TabKey, string>> = { calendar: "Real ones, near campus", gym: "Rec center open until 11 PM", chores: "4 left", dining: "Dinner · open until 9 PM" };

export function FrontDoorDemo({ tab, onTab }: { tab: TabKey; onTab(tab: TabKey): void }) {
  // Tide opens over the tab you were on, like in the app.
  const [under, setUnder] = useState<TabKey>(tab === "tide" ? "calendar" : tab);
  if (tab !== "tide" && tab !== under) setUnder(tab);
  const { view = "upcoming", section = "dining" } = DESTINATIONS[under];
  useEffect(() => {
    const tide = () => onTab("tide");
    window.addEventListener(OPEN_TIDE_EVENT, tide);
    return () => window.removeEventListener(OPEN_TIDE_EVENT, tide);
  }, [onTab]);
  const change = (next: AppView, part: UtdSection) => {
    const chosen = tabKeyFor(next, part);
    const screen = document.querySelector(".demo-screen > header");
    const from = TABS.indexOf(chosen) > TABS.indexOf(under) ? "right" : "left";
    onTab(chosen);
    if (screen) requestAnimationFrame(() => enterAfter(screen, from));
  };
  return (
    <div className="demo-phone" role="group" aria-label="Demo">
      <div className="demo-screen" key="screen">
        <header className="lifeos-page-header"><div><h3 className="lifeos-page-title">{DESTINATIONS[under].label}</h3><p>{NOTES[under]}</p></div></header>
        <div className="demo-content" key={under}>{SCREENS[under]?.()}</div>
      </div>
      <div className="mobile-nav-wrap">
        <Navigation activeView={view} section={section} tabs={TABS} profileName="You" onChange={(next) => change(next, "dining")} onUtdShortcut={(part) => change("utd", part)} />
      </div>
      {tab === "tide" && <DemoTide onClose={() => onTab(under)} />}
    </div>
  );
}
