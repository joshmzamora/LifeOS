"use client";

/** A small phone with the app's own tab bar, cards and rows in it. Nothing here is saved. */
import { Check, CircleDot, Heart, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { EventPoster, EventRow, EventSheet } from "@/components/events-view";
import { DESTINATIONS, Navigation, tabKeyFor, type AppView, type UtdSection } from "@/components/navigation";
import type { OrcaAct } from "@/components/orca-scene";
import { TideWater, type TideWaterHandle } from "@/components/tide-water";
import { buildSections } from "@/lib/events/picks";
import { playHaptic } from "@/lib/haptics";
import { DALLAS_EVENTS_CACHE, isUsableUpcomingFeed, type UpcomingFeed } from "@/lib/integrations/utd/client-view-cache";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { DEFAULT_PREFERENCES, TAB_KEYS, type TabKey } from "@/lib/preferences/preferences";
import { enterAfter } from "@/lib/pwa/entrance";

/** One line for every screen Pod has. A new destination doesn't compile until it has one. */
export const INSIDE: Record<TabKey, string> = {
  calendar: "Find something to do on campus or around Dallas.",
  gym: "Your next workout, ready to go. Log sets, see your progress, check if the rec center is open.",
  chores: "Whose turn it is, without the group chat. Everyone’s list in one place.",
  dining: "Tonight’s dining hall menu, and whether it’s open.",
  tide: "An orca you raise together. Chores feed it, workouts teach it tricks.",
  hours: "What’s open on campus right now.",
  todo: "Your own lists and notes, on every device.",
  settings: "Pick a vibe or your own mix of color, lettering, corners and motion.",
  home: "Arrange the cards on your computer in the order you like.",
};
const TABS = DEFAULT_PREFERENCES.tabs;
export const TOUR = [...TABS, ...TAB_KEYS.filter(key => !TABS.includes(key))];

// Each destination needs a concrete action. Labels, icons and order come from Pod.
export const GUIDE: Record<TabKey, string> = {
  calendar: "Open an event and tap I’m in. In Pod, your suite can see who’s going.",
  gym: "Tap Start, then check off Bench press. Equipment taken? Use Do later in Pod to circle back.",
  chores: "Check off Take out the trash to feed Tide. Tap again to undo it.",
  dining: "Heart a dish. In Pod, tap a favorite to jump to its meal and station. Swipe the menu to switch meals.",
  tide: "Tap Ball to play with Tide, then try Backflip. In Pod, tap More for goals and tricks.",
  home: "On your computer, open Home and choose Customize. Drag a card to the top and select Done.",
  hours: "Open Campus hours from your profile, or from the sidebar on a computer. Choose Open now, then search for a place.",
  todo: "Choose To Do from your profile, or from the sidebar on a computer. Enter a task under Personal, then press Return. Tap its circle to finish it.",
  settings: "Open Settings from your profile, or from the sidebar on a computer, and choose Tabs. Use the arrows to move a tab earlier or later.",
};
export const isInDemo = (tab: TabKey) => TABS.includes(tab);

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
  const [selected, open] = useState<UtdEventCandidate | null>(null);
  const [joined, setJoined] = useState<string[]>([]);
  return (
    <>
      {selected && <EventSheet event={selected} me={null} going={[]} demoJoined={joined.includes(selected.externalId)}
        onToggle={() => setJoined(ids => ids.includes(selected.externalId)
          ? ids.filter(id => id !== selected.externalId) : [...ids, selected.externalId])}
        onClose={() => open(null)} />}
      {top && <EventPoster lead event={top} now={now} going={[]} hold={{}} onOpen={() => open(top)} />}
      <div className="event-list">{rest.map((event) => <EventRow key={event.externalId} event={event} now={now} going={[]} hold={{}} onOpen={() => open(event)} />)}</div>
    </>
  );
}

function Checklist({ items, label }: { items: Array<[string, string]>; label: string }) {
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  return (
    <>
    <p role="status">{label === "Workout" ? (done.size === items.length ? "Workout complete · Tide trained!" : `${done.size} of ${items.length} exercises`)
      : done.size ? `You fed Tide · ${done.size} fish` : "Each chore feeds Tide a fish."}</p>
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
    </>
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

function DemoTide() {
  const water = useRef<TideWaterHandle>(null);
  const [trick, setTrick] = useState<{ act: OrcaAct; count: number }>({ act: null, count: 0 });
  const play = (act: Exclude<OrcaAct, "swim" | null>) => { playHaptic("success"); water.current?.play(act); setTrick(({ count }) => ({ act, count: count + 1 })); };
  return (
    <div className="demo-tide">
      <TideWater ref={water} daytime="day" asleep={false} scale={.9} top={60} bottom={250} act={trick.act} replay={trick.count} world={DEMO_WORLD} />
      <h3>Tide</h3>
      <p>Your roommates feed it with chores and teach it tricks at the gym.</p>
      <div className="tide-toys" role="group" aria-label="Play with Tide">
        <button type="button" onClick={() => play("pet")}><Heart size={22} aria-hidden="true" />Pet</button>
        <button type="button" onClick={() => play("ball")}><CircleDot size={22} aria-hidden="true" />Ball</button>
        <button type="button" onClick={() => play("flip")}><Sparkles size={22} aria-hidden="true" />Backflip</button>
      </div>
    </div>
  );
}
const DEMO_WORLD = ["kelp", "coral", "shoal", "shells"] as const;

function DemoDining() {
  const [saved, setSaved] = useState<string[]>([]);
  return <>
    <p role="status">{saved.length ? "Pod shows you the meal and station when a favorite is back." : "Try saving a favorite."}</p>
    <div className="event-list">{[["Smash burger", "Grill"], ["Margherita pizza", "Oven"], ["Chicken tikka masala", "Global kitchen"], ["Soft serve", "Sweets"]].map(([dish, place]) => (
      <div key={dish} className="event-row">
        <span className="event-row_copy"><strong>{dish}</strong><small>{place}</small></span>
        <button className="dish-heart" type="button" aria-label={`Favorite ${dish}`} aria-pressed={saved.includes(dish)} onClick={() => {
          playHaptic("selection");
          setSaved(list => list.includes(dish) ? list.filter(name => name !== dish) : [...list, dish]);
        }}><Heart size={19} aria-hidden="true" /></button>
      </div>))}</div>
  </>;
}

const SCREENS: Partial<Record<TabKey, () => ReactNode>> = {
  calendar: () => <DemoEvents />,
  gym: () => <DemoGym />,
  chores: () => <Checklist label="Your chores" items={[["Take out the trash", "Today"], ["Vacuum the living room", "This week"], ["Clean the bathroom", "Your turn until Sunday"], ["Buy dish soap", "Added by a roommate"]]} />,
  dining: () => <DemoDining />,
};
const NOTES: Partial<Record<TabKey, string>> = { calendar: "Around campus and Dallas", gym: "Sample workout", chores: "This week", dining: "Sample dinner menu" };

// The static page has no knowledge of the visitor's local date or time zone.
const subscribe = () => () => {};

export function FrontDoorDemo({ tab, onTab }: { tab: TabKey; onTab(tab: TabKey): void }) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const { view, section = "dining" } = DESTINATIONS[tab];
  const change = (next: AppView, part: UtdSection) => {
    const chosen = tabKeyFor(next, part);
    const from = TABS.indexOf(chosen) > TABS.indexOf(tab) ? "right" : "left";
    onTab(chosen);
    requestAnimationFrame(() => {
      const header = document.querySelector(".demo-screen > header");
      if (header) enterAfter(header, from);
    });
  };
  return (
    <div className="demo-phone" role="group" aria-label="Demo">
      <div className="demo-screen" key={tab}>
        <header className="lifeos-page-header"><div><h3 className="lifeos-page-title">{DESTINATIONS[tab].label}</h3><p>{NOTES[tab]}</p></div></header>
        <div className="demo-content">{mounted && SCREENS[tab]?.()}</div>
      </div>
      {tab === "tide" && <DemoTide />}
      <div className="mobile-nav-wrap">
        <Navigation activeView={view} section={section} tabs={TABS} profileName="You" onChange={(next) => change(next, "dining")} onUtdShortcut={(part) => change("utd", part)} />
      </div>
    </div>
  );
}
