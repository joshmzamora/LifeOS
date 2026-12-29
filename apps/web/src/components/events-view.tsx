"use client";

/**
 * Events: what is worth leaving the house for, on campus and around Dallas. It is not a calendar.
 * Everyone keeps their own, so an event goes to that one with a tap, and "I'm in" tells the suite.
 * lib/events/picks.ts decides what shows and in which order.
 */
import { CalendarPlus, Check, Drama, Dumbbell, EyeOff, ExternalLink, GraduationCap, Handshake, Laugh, MapPin, Music, PartyPopper, Search, Share, Sparkles, Swords, Trees, Trophy, Users, Utensils, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHold, useHoldMenu } from "@/components/hold-menu";
import { ModalSheet } from "@/components/modal-sheet";
import { appleCalendarPath, canExport, directionsUrl, googleCalendarUrl } from "@/lib/events/event-links";
import { clockText, dayHeading, descriptionText, factLine, fullWhenText, metaText, milesText, placeText, repeatText, whenText } from "@/lib/events/event-text";
import { FILTERS, FILTER_LABELS, buildSections, hasFreeFood, kindOf, planId, priceLabel, showOf, titleOf, type EventFilter, type EventKind } from "@/lib/events/picks";
import { readHiddenEvents, saveHiddenEvents } from "@/lib/events/hidden-events";
import { useEvents } from "@/lib/events/use-events";
import { playHaptic } from "@/lib/haptics";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { SUITE_ACTIVITIES, type SuiteActivity, type SuiteOperationDraft, parsePlan, type SharedPlan } from "@/lib/storage/shared-suite";
import { SUITE_PEOPLE, isSuitePersonId, personLabel, type SuitePersonId } from "@/lib/suite/suite-model";

const KIND_ICONS: Record<EventKind, LucideIcon> = {
  music: Music, comedy: Laugh, sports: Trophy, games: Swords, party: PartyPopper, food: Utensils, outdoors: Trees, arts: Drama, clubs: Users, career: Handshake, campus: GraduationCap, other: Sparkles,
};
const SHOWN = 8;

/** The event's photo, or the kind of thing it is when it has none (or it doesn't load). A photo on its way
 * shows plain ground, not the icon, which would flash up and be replaced each time the app opens. */
export function EventArt({ event, eager }: { event: UtdEventCandidate; eager?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const photo = event.image && broken !== event.image ? event.image : null;
  const Icon = event.sourceIds.includes("urec-events") ? Dumbbell : KIND_ICONS[kindOf(event)];
  return (
    <span className="event-art" aria-hidden="true">
      {!photo && <Icon />}
      {photo && (
        // The organizers' own servers send these; the app has no image service to pass them through.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" loading={eager ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer"
          data-loading={loaded === photo ? undefined : ""} onLoad={() => setLoaded(photo)} onError={() => setBroken(photo)} />
      )}
    </span>
  );
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function Going({ people }: { people: SuitePersonId[] }) {
  if (!people.length) return null;
  return (
    <span className="event-going" role="img" aria-label={`${joinNames(people.map(personLabel))} ${people.length === 1 ? "is" : "are"} in`}>
      {people.map((person) => <i key={person}>{personLabel(person).charAt(0)}</i>)}
    </span>
  );
}

interface CardProps {
  event: UtdEventCandidate;
  now: number;
  going: SuitePersonId[];
  hold: Partial<ReturnType<ReturnType<typeof useHold>>>;
  onOpen(): void;
  /** The one big card. */
  lead?: boolean;
}

export function EventPoster({ event, now, going, hold, onOpen, lead }: CardProps) {
  return (
    <button type="button" className="event-poster" data-lead={lead || undefined} {...hold} onClick={onOpen}>
      <EventArt event={event} eager={lead} />
      <span className="event-poster_copy">
        <small>{whenText(event, now)}</small>
        <strong>{titleOf(event)}</strong>
        <span>{factLine(metaText(event))}</span>
      </span>
      <Going people={going} />
    </button>
  );
}

export function EventRow({ event, now, going, hold, onOpen, day }: CardProps & { day?: boolean }) {
  return (
    <button type="button" className="event-row" {...hold} onClick={onOpen}>
      <EventArt event={event} />
      <span className="event-row_copy">
        <strong>{titleOf(event)}</strong>
        <small>{factLine([day ? event.allDay ? "All day" : clockText(event.start) : whenText(event, now), metaText(event)].filter(Boolean).join(" · "))}</small>
      </span>
      <Going people={going} />
    </button>
  );
}

interface SheetProps {
  event: UtdEventCandidate;
  me: SuitePersonId | null;
  going: SuitePersonId[];
  onToggle(): void;
  onHide?(): void;
  onClose(): void;
}

export function EventSheet({ event, me, going, onToggle, onHide, onClose }: SheetProps) {
  const [reading, setReading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);
  useEffect(() => () => { if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current); }, []);
  const joined = me !== null && going.includes(me);
  const others = going.filter((person) => person !== me);
  const place = event.location ?? event.venue;
  const entry = { title: titleOf(event), start: event.start, end: event.end, url: event.url, allDay: event.allDay, ...(place ? { place } : {}) };
  const facts = [priceLabel(event) ?? event.cost, hasFreeFood(event) && "Free food", milesText(event), repeatText(event)].filter(Boolean);
  return (
    <ModalSheet label={titleOf(event)} onClose={onClose} className="event-sheet">
      <div className="event-sheet_art" data-photo={Boolean(event.image) || undefined}><EventArt event={event} /><button type="button" aria-label="Close" onClick={onClose}><X size={18} aria-hidden="true" /></button></div>
      <h2>{titleOf(event)}</h2>
      <p className="event-sheet_when"><strong>{fullWhenText(event).replace(/ (?=[AP]M\b)/g, "\u00a0")}</strong>{placeText(event) && <span>{placeText(event)}</span>}</p>
      {facts.length > 0 && <ul className="event-facts" aria-label="About this event">{facts.map((fact) => <li key={String(fact)}>{fact}</li>)}</ul>}
      {me && planOf(event) && (
        <button type="button" className={joined ? "lifeos-action event-join" : "lifeos-action button-primary event-join"} data-complete={joined || undefined} onClick={onToggle}>
          {joined ? "You’re in" : "I’m in"}
        </button>
      )}
      {going.length > 0 && <p className="event-sheet_going"><Going people={going} /> {joined && !others.length ? "Just you so far" : `${joinNames(others.map(personLabel))} ${others.length === 1 ? "is" : "are"} in${joined ? " too" : ""}`}</p>}
      {event.description && <p className="event-sheet_text" data-open={reading || undefined} onClick={() => setReading(true)}>{descriptionText(event.description)}</p>}
      <div className="event-sheet_links">
        {adding ? <>
          <a className="lifeos-action" href={appleCalendarPath(entry)} target="_blank" rel="noreferrer">Apple Calendar</a>
          <a className="lifeos-action" href={googleCalendarUrl(entry)} target="_blank" rel="noreferrer">Google Calendar</a>
        </> : canExport(entry) ? <button type="button" className="lifeos-action" onClick={(click) => { const links = click.currentTarget.parentElement; setAdding(true); requestAnimationFrame(() => links?.querySelector("a")?.focus({ preventScroll: true })); }}><CalendarPlus size={17} aria-hidden="true" /> Add to calendar</button>
          : <a className="lifeos-action" href={googleCalendarUrl(entry)} target="_blank" rel="noreferrer"><CalendarPlus size={17} aria-hidden="true" /> Add to calendar</a>}
        {place && <a className="lifeos-action" href={directionsUrl(place)} target="_blank" rel="noreferrer"><MapPin size={17} aria-hidden="true" /> Directions</a>}
        <a className="lifeos-action" href={event.url} target="_blank" rel="noreferrer"><ExternalLink size={17} aria-hidden="true" /> {priceLabel(event) && priceLabel(event) !== "Free" ? "Tickets & info" : "More info"}</a>
        <button type="button" className="lifeos-action" onClick={() => void shareEvent(event).then((result) => {
          if (result !== "copied") return;
          setCopied(true);
          if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
          copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
        })}>{copied ? <Check size={17} aria-hidden="true" /> : <Share size={17} aria-hidden="true" />} {copied ? "Link copied" : "Share"}</button>
      </div>
      {onHide && <button type="button" className="event-sheet_hide" onClick={onHide}>Not for me</button>}
    </ModalSheet>
  );
}

async function shareEvent(event: UtdEventCandidate): Promise<"shared" | "copied" | null> {
  try {
    if (navigator.share) {
      await navigator.share({ title: titleOf(event), url: event.url });
      return "shared";
    }
    await navigator.clipboard.writeText(event.url);
    return "copied";
  } catch {
    /* Closing the share sheet is not an error. */
    return null;
  }
}

/** What the suite keeps of an event, or nothing when it can't: an assistant may save one without a proper link. */
const planOf = (event: UtdEventCandidate) => parsePlan({
  id: planId(event), title: titleOf(event), start: event.start, end: event.end, url: event.url, venue: placeText(event), image: event.image, allDay: event.allDay, source: event.sourceIds[0],
});
/** A plan whose event has left its calendar still opens. */
const eventOf = (plan: SharedPlan): UtdEventCandidate => ({
  externalId: plan.id, title: plan.title, start: plan.start, end: plan.end, url: plan.url, allDay: plan.allDay === true, sourceIds: plan.source ? [plan.source] : [],
  ...(plan.venue ? { venue: plan.venue } : {}), ...(plan.image ? { image: plan.image } : {}),
});

const replies = { in: "I’m in", maybe: "Maybe", pass: "Can’t" } as const;
const activities = ["dinner", "gym", "study", "hang"] as const;
const timeAt = (ms: number) => clockText(new Date(ms).toISOString());

function SuitePlans({ me }: { me: SuitePersonId }) {
  const { snapshot, mutate, now, status, issue, retry } = useSuite();
  const [compose, setCompose] = useState<SuiteActivity | null>(null);
  const [delay, setDelay] = useState(0);
  const [minutes, setMinutes] = useState(60);
  const [error, setError] = useState(false);
  const live = (snapshot.meetups ?? []).filter(slot => slot.end > now.getTime()).sort((a, b) => a.start - b.start);
  const free = live.filter(slot => slot.activity === "free" && slot.start <= now.getTime());
  const invites = live.filter(slot => slot.activity !== "free");
  const mine = free.find(slot => slot.host === me);
  const hosting = invites.some(slot => slot.host === me);
  const sharing = compose === "free";
  const overlap = Math.min(...free.map(slot => slot.end));
  const names = free.map(slot => slot.host === me ? "You" : personLabel(slot.host));
  const together = free.length === 3 ? "Everyone" : names.join(" and ");
  const send = (op: SuiteOperationDraft) => {
    try {
      mutate(op);
      setError(false);
      setCompose(null);
      playHaptic("selection");
    } catch { setError(true); }
  };
  const open = (activity: SuiteActivity) => {
    setDelay(0);
    setMinutes(60);
    setError(false);
    setCompose(activity);
  };
  const note = error ? <p role="alert">Couldn’t save that change. Try again.</p> : null;
  return (
    <div className="suite-plans" role="region" aria-label="Suite plans">
      {free.length > 0 && <p><strong>{together}</strong> {free.length === 3 || (free.length === 1 && !mine) ? "is" : "are"} free until {timeAt(overlap)}</p>}
      {free.length > 1 && <small>{free.map(slot => (slot.host === me ? "You" : personLabel(slot.host)) + " until " + timeAt(slot.end)).join(" · ")}</small>}
      <div className="suite-choices">
        {!hosting && <button onClick={() => open("dinner")}><Users size={17} aria-hidden />Make a plan</button>}
        {mine ? <button onClick={() => send({ kind: "cancel-meet", actor: me, meetId: mine.id })}>Stop sharing</button>
          : <button onClick={() => open("free")}>I’m free</button>}
      </div>
      {invites.map(slot => {
        const host = slot.host === me;
        const answers = SUITE_PEOPLE.filter(person => slot.replies[person]).map(person =>
          personLabel(person) + " · " + ({ in: "In", maybe: "Maybe", pass: "Can’t" } as const)[slot.replies[person]!]);
        return (
          <div className="suite-invite" key={slot.id}>
            <strong>{SUITE_ACTIVITIES[slot.activity]} · {slot.start <= now.getTime() ? "Now" : timeAt(slot.start)} – {timeAt(slot.end)}</strong>
            <small>{[host ? "You invited the suite" : personLabel(slot.host) + " invited the suite", ...answers].join(" · ")}</small>
            {host ? <button className="lifeos-action" onClick={() => send({ kind: "cancel-meet", actor: me, meetId: slot.id })}>Cancel plan</button> :
              <div className="suite-choices" role="group" aria-label={"Reply to " + personLabel(slot.host)}>
                {(["in", "maybe", "pass"] as const).map(reply =>
                  <button key={reply} aria-pressed={slot.replies[me] === reply} onClick={() => send({ kind: "reply-meet", meetId: slot.id, actor: me, reply })}>{replies[reply]}</button>)}
              </div>}
          </div>
        );
      })}
      {invites.some(slot => slot.host !== me) && <small>Anyone with the Pod link can see replies.</small>}
      {status !== "All changes saved" && status !== "Connecting…" && <small role="status">{issue === "load" ? "Suite plans unavailable." : status}
        {issue && <button className="lifeos-action" onClick={() => void retry()}>Retry</button>}</small>}
      {!compose && note}
      {compose && <ModalSheet className="event-sheet" label={sharing ? "Share availability" : "Make a plan"} onClose={() => setCompose(null)}>
        <div className="suite-plan-title"><h2>{sharing ? "I’m free" : "Make a plan"}</h2>
          <button className="lifeos-action" aria-label="Close" onClick={() => setCompose(null)}><X size={18} /></button></div>
        {!sharing && <>
          <div className="suite-choices suite-activities" role="group" aria-label="Activity">
            {activities.map(activity => <button key={activity} aria-pressed={activity === compose} onClick={() => setCompose(activity)}>{SUITE_ACTIVITIES[activity]}</button>)}
          </div>
          <strong>Start</strong>
          <div className="suite-choices" role="group" aria-label="Start">
            {[0, 15, 30, 60].map(value => <button key={value} aria-label={value ? "In " + value + " min" : "Now"} aria-pressed={value === delay} onClick={() => setDelay(value)}>{value ? "+" + value + " min" : "Now"}</button>)}
          </div>
        </>}
        <strong>{sharing ? "Free from now for" : "Duration"}</strong>
        <div className="suite-choices" role="group" aria-label="Duration">
          {[30, 60, 90, 120].map(value => <button key={value} aria-pressed={value === minutes} onClick={() => setMinutes(value)}>{value + " min"}</button>)}
        </div>
        <p>Posted as {personLabel(me)}. Anyone with the Pod link can see this until it ends. No calendar details are shared.</p>
        {note}
        <button className="lifeos-action button-primary" disabled={sharing ? !!mine : hosting} onClick={() => {
          const start = Date.now() + delay * 60_000;
          send({ kind: "meet", activity: compose, actor: me, start, end: start + minutes * 60_000 });
        }}>{sharing ? "Share availability" : "Invite suite"}</button>
      </ModalSheet>}
    </div>
  );
}

export function EventsView() {
  const { events, waiting, problem, retry } = useEvents();
  const { snapshot, mutate } = useSuite();
  const [me] = useState<SuitePersonId | null>(() => { const active = resolvePersonalProfile(profileLocalStorage())?.id; return isSuitePersonId(active) ? active : null; });
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<EventFilter>("all");
  const [query, setQuery] = useState<string | null>(null);
  const [hidden, setHidden] = useState(readHiddenEvents);
  const [openEvent, setOpenEvent] = useState<UtdEventCandidate | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const { open: openMenu, sheet: menu } = useHoldMenu();
  const hold = useHold();
  const searchToggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // On a computer, / searches.
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || target?.closest("input, textarea, [contenteditable='true'], dialog")) return;
      if (!searchToggle.current?.getClientRects().length || document.querySelector("dialog[open], .sheet-backdrop")) return;
      event.preventDefault();
      setQuery((old) => old ?? "");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    // What is over leaves the list, also after a while in the background, where the timer doesn't run.
    const tick = () => setNow((old) => Math.abs(Date.now() - old) < 60_000 ? old : Date.now());
    const [first, timer] = [window.setTimeout(tick, 0), window.setInterval(tick, 5 * 60_000)];
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearTimeout(first); window.clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);

  const searching = (query ?? "").trim().length > 0;
  // The calendar's own times count: an event can move after someone joined.
  const plans = useMemo(() => (snapshot.plans ?? []).map((plan) => ({ id: plan.id, going: plan.going, event: events?.find((event) => planId(event) === plan.id) ?? eventOf(plan) }))
    .filter(({ event }) => Date.parse(event.end) > now).sort((left, right) => left.event.start.localeCompare(right.event.start)), [snapshot.plans, events, now]);
  const showPlans = !searching && filter === "all" && plans.length > 0;
  // What is under "You're going" isn't suggested again below it.
  const sections = useMemo(() => buildSections(events ?? [], { now, filter, query: query ?? "", hidden: new Set(hidden), all, going: new Set(showPlans ? plans.map((plan) => plan.id) : []) }),
    [events, now, filter, query, hidden, all, showPlans, plans]);
  const goingTo = (event: UtdEventCandidate) => plans.find((plan) => plan.id === planId(event))?.going ?? [];

  const toggle = useCallback((event: UtdEventCandidate, joined: boolean) => {
    if (!me) return;
    playHaptic(joined ? "selection" : "success");
    const plan = planOf(event);
    if (joined) mutate({ kind: "leave-plan", planId: planId(event), actor: me });
    else if (plan) mutate({ kind: "join-plan", actor: me, plan });
  }, [me, mutate]);

  function hide(event: UtdEventCandidate) {
    // The whole series: tomorrow's showing isn't for them either.
    saveHidden([showOf(event), ...hidden.filter((id) => id !== showOf(event))].slice(0, 200));
    setOpenEvent(null);
  }
  function saveHidden(next: string[]) {
    setHidden(next);
    saveHiddenEvents(next);
  }

  const cardProps = (event: UtdEventCandidate) => {
    const going = goingTo(event);
    const joined = me !== null && going.includes(me);
    return {
      event, now, going,
      onOpen: () => setOpenEvent(event),
      hold: hold((at) => openMenu({
        title: titleOf(event),
        detail: factLine([whenText(event, now), metaText(event)].filter(Boolean).join(" · ")),
        actions: [
          ...(me && planOf(event) ? [{ label: joined ? "I’m not going" : "I’m in", icon: Users, onSelect: () => toggle(event, joined) }] : []),
          { label: "Share", icon: Share, onSelect: () => void shareEvent(event) },
          // Under "You're going" it would stay in sight.
          ...(going.length ? [] : [{ label: "Not for me", icon: EyeOff, onSelect: () => hide(event) }]),
        ],
      }, at)),
    };
  };
  const rows = (list: UtdEventCandidate[], id: string, limit: number, day = false) => {
    const shown = expanded.has(id) || (limit > 0 && list.length <= limit + 1) ? list : list.slice(0, limit);
    return (
      <>
        {shown.length > 0 && <div className="event-list">{shown.map((event) => <EventRow key={event.externalId} day={day} {...cardProps(event)} />)}</div>}
        {shown.length < list.length && <button type="button" className="event-more" onClick={(event) => {
          const list = event.currentTarget.parentElement;
          setExpanded((old) => new Set(old).add(id));
          // Focus goes to the first new row instead of getting lost with the button.
          requestAnimationFrame(() => list?.querySelectorAll<HTMLElement>(".event-row")[shown.length]?.focus({ preventScroll: true }));
        }}>{list.length - shown.length} more</button>}
      </>
    );
  };

  const { top, today, weekend, later, running, dates, more } = sections;
  const nothing = events !== null && !more && !top && !running.length && !dates.length;
  const evening = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(now)) >= 16;

  return (
    <div className="view events-view">
      <header className="lifeos-page-header">
        <div>
          <h1 className="lifeos-page-title">Events</h1>
        </div>
        <button ref={searchToggle} type="button" className="event-search-toggle" aria-label={query === null ? "Search events" : "Close search"} aria-expanded={query !== null} onClick={() => setQuery(query === null ? "" : null)}>
          {query === null ? <Search size={19} aria-hidden="true" /> : <X size={19} aria-hidden="true" />}
        </button>
      </header>
      {query !== null && (
        <input className="lifeos-field" type="search" autoFocus enterKeyHint="search" aria-label="Search events" placeholder="Artist, place, trivia, pizza…" value={query}
          onChange={(event) => setQuery(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setQuery(null); searchToggle.current?.focus(); } }} />
      )}
      <div className="lifeos-filters events-filters" data-switches-content="" role="group" aria-label="Kinds of events">
        {FILTERS.map((id) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => { setFilter(id); setExpanded(new Set()); }}>{FILTER_LABELS[id]}</button>)}
      </div>

      {me && query === null && filter === "all" && <SuitePlans me={me} />}
      <div className="events-body">
        {problem && (
          <p className="simple-notice lifeos-retry" role="status"><span>{events ? "Some events couldn’t load." : "Events couldn’t load."}</span><button type="button" className="lifeos-action" onClick={() => void retry()}>Try again</button></p>
        )}
        {showPlans && (() => {
          const everyone = [...new Set(plans.flatMap(({ going }) => going))];
          return (
            <section aria-label="Your plans">
              <h2>{me && everyone.includes(me) ? "You’re going" : `${joinNames(everyone.map(personLabel))} ${everyone.length === 1 ? "is" : "are"} going`}</h2>
              {rows(plans.map(({ event }) => event), "plans", 5)}
            </section>
          );
        })()}
        {events === null && waiting && <div className="suite-skeleton events-skeleton" role="status" aria-label="Loading events"><span /><span /><span /></div>}
        {top && <EventPoster lead {...cardProps(top)} />}
        {today.length > 0 && <section><h2>{evening ? "Also tonight" : "Also today"}</h2>{rows(today, "today", SHOWN)}</section>}
        {weekend.length > 0 && (
          <section>
            <h2>This weekend</h2>
            <div className="event-rail">{weekend.slice(0, SHOWN).map((event) => <EventPoster key={event.externalId} {...cardProps(event)} />)}</div>
            {weekend.length > SHOWN && rows(weekend.slice(SHOWN), "weekend", 0)}
          </section>
        )}
        {later.map(({ day, events: list }) => <section key={day}><h2>{dayHeading(day, now)}</h2>{rows(list, day, SHOWN, true)}</section>)}
        {running.length > 0 && <section><h2>Open for a while</h2>{rows(running, "running", 4)}</section>}
        {dates.length > 0 && (
          <section><h2>Dates to know</h2><ul className="event-dates">{dates.map((event) => <li key={event.externalId}><a href={event.url} target="_blank" rel="noreferrer"><strong>{titleOf(event).replace(/^(?:spring|summer|fall)(?: 20\d\d)?\s+(?:university closings:\s*)?/i, "")}</strong><small>{whenText(event, now).replace(" · All day", "")}</small></a></li>)}</ul></section>
        )}
        {more > 0 && <button type="button" className="lifeos-action events-all" onClick={() => setAll(true)}>See {more} more</button>}
        {hidden.length > 0 && !searching && events !== null && <button type="button" className="event-more" onClick={() => saveHidden([])}>Show {hidden.length} hidden</button>}
        {nothing && (
          <div className="lifeos-empty"><strong>{searching ? "Nothing matches that." : "Nothing here right now."}</strong>
            {(searching || filter !== "all") && <button type="button" className="lifeos-action" onClick={() => { setQuery(null); setFilter("all"); }}>Show everything</button>}</div>
        )}
      </div>
      {openEvent && <EventSheet event={openEvent} me={me} going={goingTo(openEvent)} onToggle={() => toggle(openEvent, me !== null && goingTo(openEvent).includes(me))}
        onHide={goingTo(openEvent).length ? undefined : () => hide(openEvent)} onClose={() => setOpenEvent(null)} />}
      {menu}
    </div>
  );
}
