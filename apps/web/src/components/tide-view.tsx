"use client";

/**
 * Tide's place: one screen of water that never scrolls. Tide lives in it, the controls float on it, and
 * what the suite did this week shows in what is there. See docs/ORCA.md.
 */
import { Award, Check, ChevronLeft, CircleDot, Dumbbell, Ellipsis, Fish, Heart, LockKeyhole, Pencil, Share, SlidersHorizontal, Sparkles, Trophy, Volume2, Waves, X, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import type { OrcaAct } from "@/components/orca-scene";
import { WorldThingIcon } from "@/components/tide-world";
import { TideWater, useStillOcean, type TideWaterHandle } from "@/components/tide-water";
import { playHaptic } from "@/lib/haptics";
import { countUse } from "@/lib/stats/count";
import { parsePetName } from "@/lib/storage/shared-suite";
import { leaderboard, questEventId } from "@/lib/suite/gamification";
import { FISH_GOAL, HOOP_GOAL, TIDE_WORLD, momentLine, newsLine, orcaState, recentMomentIds, tideHour, trickForWorkout, unseenMoments, type OrcaMoment, type OrcaState, type WorldThing, type WorldThingId } from "@/lib/suite/orca";
import { readVisit, rememberCelebrated, rememberVisit } from "@/lib/suite/orca-memory";
import { mondayKeyOf, personLabel } from "@/lib/suite/suite-model";
import { makePostcard, sharePostcard } from "@/lib/suite/tide-postcard";
import { canSeeInRoom, tideRoomModel } from "@/lib/suite/tide-room";
import { askForMotion, canTilt, followTilt, onTideTiltChange, setTideTilt, tideTiltOn } from "@/lib/suite/tide-tilt";
import { onTideSoundChange, openTideVoice, playTide, setTideSound, tideSoundOn } from "@/lib/suite/tide-voice";
import { useTide } from "@/lib/suite/use-tide";

const PANELS = ["Week", "Tricks", "World", "Badges", "Crew"] as const;
/** Extras has its own button: how the ocean sounds and moves, and what is rarely needed. */
type Panel = typeof PANELS[number] | "Extras";
type Act = Exclude<OrcaAct, "swim" | null>;

function Goal({ label, value, goal, icon: Icon }: { label: string; value: number; goal: number; icon: typeof Fish }) {
  return (
    <div className="tide-goal" data-met={value >= goal || undefined} role="img" aria-label={`${label}: ${value} of ${goal} this week`}>
      <Icon size={16} aria-hidden="true" />
      <span className="tide-dots">{Array.from({ length: goal }, (_, index) => <i key={index} data-filled={index < value || undefined} />)}</span>
      <b>{value >= goal ? <Check size={16} strokeWidth={3} aria-hidden="true" /> : `${value}/${goal}`}</b>
    </div>
  );
}

function ExtraRow({ icon: Icon, label, note, children }: { icon: LucideIcon; label: string; note?: string; children?: ReactNode }) {
  return <><Icon size={20} aria-hidden="true" /><span><strong>{label}</strong>{note && <small>{note}</small>}</span>{children}</>;
}

/** iPhone opens its AR viewer only for a link that begins with a picture, so the icon (Lucide's box) is one. */
const ROOM_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/></svg>')}`;

/** Something to say when nothing happened. */
function smallTalk(state: OrcaState, asleep: boolean, still: boolean): string {
  if (asleep) return `Shh. ${state.name} is asleep.`;
  if (state.mood === "thrilled") return state.moodLine;
  return still ? `Tap ${state.name} to say hi.` : `Swim with ${state.name}: drag anywhere.`;
}

interface Said { text: string; key: number; /** Taken back when this is undone. */ moment?: string; /** This week’s counts when it was said. */ fish: number; hoops: number }
/** How long an answer to a tap stays. News stays until something else is said. */
const CHAT_MS = 8_000;
const GREET_MS = 1_300;

export function TideView({ onBack }: { onBack?: () => void }) {
  const { suite, now, viewer, state, quests, badges, level, milestones } = useTide();
  const { daytime, asleep } = tideHour(now);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(state.name);
  const [woken, setWoken] = useState(false);
  const still = useStillOcean();
  const [said, setSaid] = useState<Said | null>(null);
  const [playing, setPlaying] = useState<{ act: OrcaAct; count: number }>({ act: null, count: 0 });
  const [fresh, setFresh] = useState<WorldThingId | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const water = useRef<TideWaterHandle>(null);
  const stage = useRef<HTMLButtonElement>(null);
  const head = useRef<HTMLElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const extras = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef<Panel | null>(null);
  useLayoutEffect(() => {
    if (panel && !wasOpen.current) close.current?.focus({ preventScroll: true });
    if (!panel && wasOpen.current) (wasOpen.current === "Extras" ? extras : more).current?.focus({ preventScroll: true });
    wasOpen.current = panel;
  }, [panel]);
  const sound = useSyncExternalStore(onTideSoundChange, tideSoundOn, () => false);
  // Leaving the tab runs the cleanup too, so nothing is heard anywhere else.
  useEffect(openTideVoice, []);
  const tilting = useSyncExternalStore(onTideTiltChange, tideTiltOn, () => false);
  const tiltable = useSyncExternalStore(onTideTiltChange, canTilt, () => false) && !still;
  const roomy = useSyncExternalStore(onTideTiltChange, canSeeInRoom, () => false);
  const [refused, setRefused] = useState(false);
  useEffect(() => tilting && tiltable ? followTilt((level) => water.current?.tilt(level), () => water.current?.shake()) : undefined, [tilting, tiltable]);
  async function tilt(on: boolean) {
    playHaptic("selection");
    const allowed = !on || await askForMotion();
    setRefused(!allowed);
    setTideTilt(on && allowed);
  }
  const wasRenaming = useRef(false);
  useLayoutEffect(() => {
    if (!renaming && wasRenaming.current) extras.current?.focus({ preventScroll: true });
    wasRenaming.current = renaming;
  }, [renaming]);
  const nextTrick = useRef(0);
  const [covered, setCovered] = useState({ top: 120, bottom: 230 });
  /** A phone on its side: the controls sit beside each other and the water behind both. */
  const [sideways, setSideways] = useState(false);
  const world = useMemo(() => state.world.map(({ id }) => id), [state.world]);
  const learned = state.tricks.filter((trick) => trick.learned);
  const claimable = quests.find((quest) => quest.complete && !quest.claimed);
  const board = useMemo(() => leaderboard(suite.snapshot, "all", now), [suite.snapshot, now]);

  // Tide swims in the open water between the controls.
  useLayoutEffect(() => {
    const measure = () => {
      const box = stage.current?.getBoundingClientRect(), above = head.current?.getBoundingClientRect(), below = foot.current?.getBoundingClientRect();
      if (!box?.height || !above || !below) return;
      const short = box.height < 480 && box.width > box.height * 1.3;
      setSideways(short);
      setCovered((previous) => {
        const next = short ? { top: 0, bottom: 70 } : { top: Math.round(above.bottom - box.top), bottom: Math.round(box.bottom - below.top) };
        return next.top === previous.top && next.bottom === previous.bottom ? previous : next;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [stage.current, head.current, foot.current]) if (element) observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const count = useRef(0);
  const quiet = useRef(0);
  function say(text: string, news?: OrcaMoment) {
    window.clearTimeout(quiet.current);
    setSaid({ text, key: ++count.current, moment: news?.id, fish: state.fish, hoops: state.hoops });
    if (!news) quiet.current = window.setTimeout(() => setSaid(null), CHAT_MS);
  }
  function play(act: Act, text: string, news?: OrcaMoment) {
    water.current?.play(act);
    setPlaying((previous) => ({ act, count: previous.count + 1 }));
    if (!news) setWoken(true);
    say(text, news);
  }
  // News names a count, so it goes once something in it was undone.
  const line = said && (!said.moment || (state.fish >= said.fish && state.hoops >= said.hoops && state.moments.some(({ id }) => id === said.moment))) ? said : { text: smallTalk(state, asleep && !woken, still), key: 0 };

  /** A roommate's news gets the animation of the latest thing in it. At night Tide sleeps on. */
  function tell(moments: OrcaMoment[], text: string) {
    const latest = moments.find(({ kind }) => kind !== "quest") ?? moments[0];
    if (asleep) { say(text, latest); return; }
    play(latest.kind === "quest" ? "splash" : latest.kind === "fed" ? "fish" : trickForWorkout(state.lifetimeHoops), text, latest);
  }
  function remember() {
    for (const { id } of state.moments) known.current.add(id);
    rememberVisit(state);
    rememberCelebrated(state, milestones);
  }

  /** What a weekly goal has added since the last visit was remembered. */
  function addedSince(visit: ReturnType<typeof readVisit>) {
    return visit ? state.world.filter(({ goals }) => goals > visit.goals).at(-1) : undefined;
  }
  function showOff(added: WorldThing) {
    setFresh(added.id);
    play("spin", `New: ${added.label.toLowerCase()}. ${added.line}`, state.moments[0]);
    playHaptic("celebration");
  }

  // Greets whoever opens the screen with what happened since their last visit, every time it is opened.
  // It waits a moment, so what the server has to add is part of it.
  const lastPet = useRef(-Infinity);
  const greeted = useRef(false);
  const known = useRef(new Set<string>());
  function greet() {
    greeted.current = true;
    const visit = readVisit();
    const fresh = visit ? unseenMoments(state.moments, visit.at, visit.moments) : [];
    const added = addedSince(visit);
    const news = newsLine(state, viewer, fresh);
    const yours = fresh.find(({ actor, kind }) => actor === viewer && kind !== "quest");
    remember();
    if (added) showOff(added);
    else if (news) tell(fresh.filter(({ actor }) => actor !== viewer), news);
    // Only you were here: what you did still gets its fish or its trick.
    else if (yours && !asleep) tell([yours], momentLine(yours, state, viewer));
    else if (viewer && !asleep && !count.current) say(`${state.name} spotted you, ${personLabel(viewer)}!`);
  }
  /** While it is open, what arrives plays at once. By id, not time: a phone that was offline sends older ones. */
  function react() {
    if (!greeted.current) return;
    const arrived = state.moments.filter(({ id }) => !known.current.has(id));
    if (!arrived.length) return;
    const added = addedSince(readVisit());
    remember();
    if (added) { showOff(added); return; }
    tell(arrived, arrived.length > 1 ? newsLine(state, viewer, arrived) ?? momentLine(arrived[0], state, viewer) : momentLine(arrived[0], state, viewer));
    playHaptic("confirm");
  }
  const latest = useRef({ greet, react });
  useLayoutEffect(() => { latest.current = { greet, react }; });
  useEffect(() => {
    if (!suite.ready) return;
    const timer = window.setTimeout(() => latest.current.greet(), GREET_MS);
    return () => { window.clearTimeout(timer); window.clearTimeout(quiet.current); greeted.current = false; count.current = 0; lastPet.current = -Infinity; setSaid(null); setFresh(null); };
  }, [suite.ready]);
  const recent = recentMomentIds(state.moments).join();
  useEffect(() => { latest.current.react(); }, [recent]);

  useEffect(() => {
    if (!playing.act) return;
    const timer = window.setTimeout(() => setPlaying((previous) => ({ ...previous, act: null })), 1_700);
    return () => window.clearTimeout(timer);
  }, [playing.act, playing.count]);
  // Woken by a visitor, Tide stays up a little while.
  useEffect(() => {
    if (!woken) return;
    const timer = window.setTimeout(() => setWoken(false), 20_000);
    return () => window.clearTimeout(timer);
  }, [woken, playing.count]);

  function pointAt(event: PointerEvent<HTMLButtonElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
  /** The edge belongs to swiping back. */
  const fromEdge = (x: number) => onBack !== undefined && x < 24;
  function pet(spot: "head" | "belly" | null = null) {
    const again = Date.now() - lastPet.current < 1400;
    lastPet.current = Date.now();
    countUse("tide-pet");
    playHaptic("tap");
    playTide(again || spot === "belly" ? "whistle" : "clicks");
    if (asleep && !woken) play("pet", `${state.name} woke up for you.`);
    else if (again) play("ball", `${state.name} wants to play!`);
    else if (spot === "belly") play("pet", "That tickles!");
    else play("pet", spot === "head" ? `${state.name} leans into your hand.` : `${state.name} loves that.`);
  }
  function claim() {
    if (!viewer || !claimable) return;
    playHaptic("celebration");
    // The button goes away with the reward.
    more.current?.focus({ preventScroll: true });
    suite.postXp({ id: questEventId(mondayKeyOf(now), claimable.id, viewer), actor: viewer, kind: "quest", refId: claimable.id, xp: claimable.rewardXp });
  }
  function saveName() {
    const name = parsePetName(draft);
    if (!name) return;
    if (name !== state.name) suite.renamePet(name);
    setRenaming(false);
  }
  const makingPostcard = useRef(false);
  async function postcard() {
    if (makingPostcard.current) return;
    makingPostcard.current = true;
    playHaptic("selection");
    try {
      // Weeks turn over on Sunday evening here. An empty new one sends the week that just ended.
      const week = state.fish + state.hoops > 0 ? now : new Date(now.getTime() - 2 * 86_400_000);
      const file = await makePostcard(orcaState(suite.snapshot, week), week, (context, width, height) => water.current?.paint(context, width, height) ?? false);
      makingPostcard.current = false;
      if (file) await sharePostcard(file);
    } catch (error) {
      // The share sheet is already open.
      if (!(error instanceof DOMException && error.name === "InvalidStateError")) say("The postcard didn’t work. Try again?");
    } finally { makingPostcard.current = false; }
  }
  function open(next: Panel) {
    if (next === "Extras" && panel !== "Extras") countUse("extras");
    playHaptic("selection");
    setChosen(null);
    setPanel((current) => current === next ? null : next);
  }

  const goalsLeft = state.nextThing ? state.nextThing.goals - state.goalsMet : 0;
  const badge = badges.find(({ id }) => id === chosen);
  const thing = state.world.find(({ id }) => id === chosen);

  const toys = (
    <div className="tide-toys" role="group" aria-label={`Play with ${state.name}`}>
      <button type="button" onClick={() => pet()}><Heart size={22} aria-hidden="true" />Pet</button>
      <button type="button" onClick={() => { playHaptic("tap"); play("ball", "Good catch."); }}><CircleDot size={22} aria-hidden="true" />Ball</button>
      <button type="button" onClick={() => { playHaptic("tap"); const trick = learned[nextTrick.current++ % learned.length]; play(trick.id, `${trick.label}!`); }}><Sparkles size={22} aria-hidden="true" />Trick</button>
      <button type="button" ref={more} onClick={() => open("Week")}><Ellipsis size={22} aria-hidden="true" />More</button>
    </div>
  );

  return (
    <div className="tide-view" data-daytime={daytime} data-panel={panel ?? undefined} data-sideways={sideways || undefined}>
      <TideWater ref={water} daytime={daytime} asleep={asleep && !woken} scale={state.stage.scale} act={playing.act} replay={playing.count} world={world} fresh={fresh} onSound={playTide} {...covered} />
      <button type="button" ref={stage} className="tide-stage" aria-label={`Pet ${state.name}. Drag to swim together.`}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || fromEdge(event.clientX)) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, moved: false };
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start || !event.isPrimary) return;
          if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8) return;
          if (!start.moved) { start.moved = true; if (!still) { setWoken(true); say(`${state.name} is following you.`); } }
          water.current?.follow(pointAt(event));
        }}
        onPointerCancel={() => { drag.current = null; water.current?.follow(null); }}
        onPointerUp={() => water.current?.follow(null)}
        onClick={(event) => {
          if (event.detail === 0) pet();
          else if (!drag.current?.moved) {
            const box = event.currentTarget.getBoundingClientRect();
            pet(water.current?.touchAt(event.clientX - box.left, event.clientY - box.top));
          }
          drag.current = null;
        }} />

      <header className="tide-head" ref={head}>
        <div className="tide-name">
          {onBack && <button type="button" className="tide-round" onClick={onBack} aria-label="Back"><ChevronLeft size={20} aria-hidden="true" /></button>}
          {renaming ? (
            <form onSubmit={(event) => { event.preventDefault(); saveName(); }} onKeyDown={(event) => { if (event.key === "Escape") setRenaming(false); }}>
              <input className="lifeos-field" aria-label="Orca name" value={draft} maxLength={24} autoFocus onChange={(event) => setDraft(event.target.value)} />
              {parsePetName(draft) ? <button type="submit" className="lifeos-action" data-primary>Save</button>
                : <button type="button" className="lifeos-action" onClick={() => setRenaming(false)}>Cancel</button>}
            </form>
          ) : (
            <div>
              <h1 data-long={state.name.length > 18 ? "very" : state.name.length > 12 || undefined}>{state.name}</h1>
              <p>{state.stage.label} · {state.totalXp.toLocaleString("en-US")} XP</p>
            </div>
          )}
          {!renaming && <button type="button" className="tide-round" data-today={(now.getUTCDay() === 0 && state.fish + state.hoops > 0) || undefined} onClick={() => void postcard()} aria-label="Send a postcard of the week"><Share size={18} aria-hidden="true" /></button>}
          {!renaming && <button type="button" ref={extras} className="tide-round" aria-expanded={panel === "Extras"} onClick={() => open("Extras")} aria-label="Extras"><SlidersHorizontal size={18} aria-hidden="true" /></button>}
        </div>
        <div className="tide-goals">
          <Goal label="Chores" value={state.fish} goal={FISH_GOAL} icon={Fish} />
          <Goal label="Workouts" value={state.hoops} goal={HOOP_GOAL} icon={Dumbbell} />
        </div>
      </header>

      <div onKeyDown={(event) => { if (panel && event.key === "Escape") setPanel(null); }} className="tide-foot" ref={foot}>
        {panel === null ? <>
          <p className="tide-line" role="status"><span key={line.key}>{line.text}</span></p>
          {claimable && <button type="button" className="tide-claim" onClick={claim}><Trophy size={17} aria-hidden="true" />{claimable.title}: claim {claimable.rewardXp} XP</button>}
          {toys}
        </> : (
          <section className="tide-panel" key={panel} aria-label={panel}>
            <button type="button" ref={close} className="tide-panel_close" onClick={() => setPanel(null)} aria-label={`Close ${panel}`}><X size={17} aria-hidden="true" /></button>
            {panel === "Extras" && <>
              <h2>Extras</h2>
              <ul className="tide-extras">
                <li><label><ExtraRow icon={Volume2} label="Sounds" note="Soft clicks and a quiet sea"><input type="checkbox" role="switch" checked={sound} onChange={(event) => { playHaptic("selection"); setTideSound(event.target.checked); if (event.target.checked) playTide("clicks"); }} /></ExtraRow></label></li>
                {tiltable && <li><label><ExtraRow icon={Waves} label="Tilt the water" note={refused ? "Your phone didn’t allow motion" : "Tip your phone, or shake it"}><input type="checkbox" role="switch" checked={tilting} onChange={(event) => void tilt(event.target.checked)} /></ExtraRow></label></li>}
                {roomy && <li><a rel="ar" href={tideRoomModel(state.stage.id)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={ROOM_ICON} alt="" width={20} height={20} /><span><strong>{state.name} in your room</strong><small>Point your phone at the floor</small></span>
                </a></li>}
                <li><button type="button" onClick={() => { setPanel(null); setDraft(state.name); setRenaming(true); }}><ExtraRow icon={Pencil} label={`Rename ${state.name}`} /></button></li>
              </ul>
            </>}
            {panel === "Week" && <>
              <h2>{viewer ? `Level ${level.level}` : "This week"}<small>{viewer && `${level.xpToNext} XP to ${level.level + 1}`}</small></h2>
              <ul className="tide-quests" aria-label="Your quests">
                {quests.map((quest) => (
                  <li key={quest.id} data-done={quest.claimed || undefined}>
                    <span><strong>{quest.title}</strong><small>{quest.claimed ? "Claimed" : quest.description}</small></span>
                    {quest.claimed ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : quest.complete ? <button type="button" className="tide-claim" onClick={() => {
                      playHaptic("celebration");
                      close.current?.focus({ preventScroll: true });
                      suite.postXp({ id: questEventId(mondayKeyOf(now), quest.id, viewer!), actor: viewer!, kind: "quest", refId: quest.id, xp: quest.rewardXp });
                    }}>Claim {quest.rewardXp} XP</button> : <b>{quest.progress}/{quest.goal}</b>}
                  </li>
                ))}
                {!viewer && <li><span><strong>Chores feed {state.name}. Workouts teach tricks.</strong></span></li>}
              </ul>
            </>}
            {panel === "Tricks" && <>
              <h2>Tricks<small>{state.nextStage ? `${(state.nextStage.minXp - state.totalXp).toLocaleString("en-US")} XP to ${state.nextStage.label.toLowerCase()}` : "Fully grown"}</small></h2>
              <div className="tide-grid">
                {state.tricks.map((trick) => (
                  <button type="button" key={trick.id} disabled={!trick.learned} aria-label={trick.learned ? `Play ${trick.label}` : `${trick.label} unlocks after ${trick.hoops - state.lifetimeHoops} more workouts`}
                    onClick={() => { playHaptic("tap"); play(trick.id, `${trick.label}!`); }}>
                    {trick.learned ? <Sparkles size={17} aria-hidden="true" /> : <LockKeyhole size={15} aria-hidden="true" />}
                    {trick.learned ? trick.label : `${trick.hoops - state.lifetimeHoops} to go`}
                  </button>
                ))}
              </div>
            </>}
            {panel === "World" && <>
              <h2>{thing ? thing.label : `${state.world.length} of ${TIDE_WORLD.length} found`}<small role="status">{thing ? thing.line : state.nextThing ? `Meet ${goalsLeft} more weekly ${goalsLeft === 1 ? "goal" : "goals"} for the next one` : "It’s all here"}</small></h2>
              <div className="tide-grid" data-dense="">
                {TIDE_WORLD.map(({ id, label }) => {
                  const here = world.includes(id);
                  return <button type="button" key={id} disabled={!here} aria-pressed={chosen === id} aria-label={here ? label : "Still a surprise"} onClick={() => { playHaptic("selection"); setChosen(id); }}>{here ? <WorldThingIcon id={id} /> : "?"}</button>;
                })}
              </div>
            </>}
            {panel === "Badges" && <>
              <h2>{badge ? badge.label : `${badges.filter(({ unlocked }) => unlocked).length} of ${badges.length} earned`}<small role="status">{badge ? badge.description : "Tap one to see what it’s for"}</small></h2>
              <div className="tide-grid" data-dense="" data-many="">
                {badges.map(({ id, label, unlocked }) => <button type="button" key={id} aria-pressed={chosen === id} data-locked={!unlocked || undefined} aria-label={`${label}${unlocked ? ", earned" : ""}`} onClick={() => { playHaptic("selection"); setChosen(id); }}><Award size={22} aria-hidden="true" /></button>)}
              </div>
            </>}
            {panel === "Crew" && <>
              <h2>Crew<small>All time, and this week</small></h2>
              <ol className="tide-crew">
                {board.map((row) => {
                  const week = state.helpers.find(({ actor }) => actor === row.actor)!;
                  return (
                    <li key={row.actor} data-you={row.actor === viewer || undefined}>
                      <i aria-hidden="true">{personLabel(row.actor).charAt(0)}</i>
                      <span><strong>{row.actor === viewer ? "You" : personLabel(row.actor)}</strong><small role="img" aria-label={`${week.fish} ${week.fish === 1 ? "chore" : "chores"}, ${week.hoops} ${week.hoops === 1 ? "workout" : "workouts"} this week`}><Fish size={14} aria-hidden="true" />{week.fish}<Dumbbell size={14} aria-hidden="true" />{week.hoops}</small></span>
                      <b>{row.total.toLocaleString("en-US")} XP<small>Level {row.level}</small></b>
                    </li>
                  );
                })}
              </ol>
            </>}
          </section>
        )}
        {/* What was just switched on can be tried at once. */}
        {panel === "Extras" && !sideways && toys}
        {panel && panel !== "Extras" && <nav className="tide-tabs" aria-label={`More about ${state.name}`}>
          {PANELS.filter((name) => viewer || name !== "Badges").map((name) => <button type="button" key={name} aria-pressed={panel === name} onClick={() => open(name)}>{name}</button>)}
        </nav>}
      </div>
    </div>
  );
}
