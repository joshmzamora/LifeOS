"use client";

/**
 * Tide's place: one screen of water that never scrolls. Tide lives in it, the controls float on it, and
 * what the suite did this week shows in what is there. See docs/ORCA.md.
 */
import { Award, Check, ChevronLeft, CircleDot, Dumbbell, Fish, Heart, LockKeyhole, Pencil, Share, Sparkles, Trophy, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { OrcaAct } from "@/components/orca-scene";
import { WorldThingIcon } from "@/components/tide-world";
import { TideWater, type TideWaterHandle } from "@/components/tide-water";
import { playHaptic } from "@/lib/haptics";
import { parsePetName } from "@/lib/storage/shared-suite";
import { leaderboard, questEventId } from "@/lib/suite/gamification";
import { FISH_GOAL, HOOP_GOAL, TIDE_WORLD, momentLine, sinceLastVisit, tideHour, trickForWorkout, type OrcaState, type WorldThingId } from "@/lib/suite/orca";
import { readVisit, rememberCelebrated, rememberVisit } from "@/lib/suite/orca-memory";
import { mondayKeyOf, personLabel } from "@/lib/suite/suite-model";
import { makePostcard, sharePostcard } from "@/lib/suite/tide-postcard";
import { useTide } from "@/lib/suite/use-tide";

const PANELS = ["Week", "Tricks", "World", "Badges", "Crew"] as const;
type Panel = typeof PANELS[number];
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

/** Something to say when nothing happened. */
function smallTalk(state: OrcaState, asleep: boolean): string {
  if (asleep) return `Shh. ${state.name} is asleep.`;
  if (state.nextThing && state.mood === "thrilled") return state.moodLine;
  return `Swim with ${state.name}: drag anywhere.`;
}

export function TideView({ onBack }: { onBack?: () => void }) {
  const { suite, now, viewer, state, quests, badges, level, milestones } = useTide();
  const { daytime, asleep } = tideHour(now);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(state.name);
  const [woken, setWoken] = useState(false);
  const [line, setLine] = useState<{ text: string; key: number }>({ text: smallTalk(state, asleep), key: 0 });
  const [playing, setPlaying] = useState<{ act: OrcaAct; count: number }>({ act: null, count: 0 });
  const [fresh, setFresh] = useState<WorldThingId | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const water = useRef<TideWaterHandle>(null);
  const stage = useRef<HTMLButtonElement>(null);
  const head = useRef<HTMLElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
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

  function say(text: string) { setLine((previous) => ({ text, key: previous.key + 1 })); }
  function play(act: Act, text: string) {
    water.current?.play(act);
    setPlaying((previous) => ({ act, count: previous.count + 1 }));
    setWoken(true);
    say(text);
  }

  // Greets whoever opens the screen with what happened since their last visit, once.
  const greeted = useRef(false);
  const newest = state.moments[0]?.id;
  const known = useRef(new Set<string>());
  useEffect(() => {
    if (!suite.ready) return;
    const first = !greeted.current;
    // By id, not time: a phone that was offline sends older ones. An undone one brings back one already known.
    const arrived = !first && newest !== undefined && !known.current.has(newest);
    for (const { id } of state.moments) known.current.add(id);
    if (!first && !arrived) return;
    greeted.current = true;
    const visit = readVisit();
    const added = visit ? state.world.filter(({ goals }) => goals > visit.goals).at(-1) : undefined;
    const news = visit && first ? sinceLastVisit(state, viewer, visit.at) : null;
    const latest = state.moments[0];
    const timer = window.setTimeout(() => {
      rememberVisit({ at: [new Date().toISOString(), latest?.at ?? ""].sort().at(-1)!, goals: state.goalsMet });
      rememberCelebrated(state, milestones);
      if (added) { setFresh(added.id); play("spin", `New: ${added.label.toLowerCase()}. ${added.line}`); playHaptic("celebration"); }
      else if (arrived && latest.kind === "quest") play("splash", momentLine(latest, state, viewer));
      else if (arrived) { play(latest.kind === "fed" ? "fish" : trickForWorkout(state.lifetimeHoops), momentLine(latest, state, viewer)); playHaptic("confirm"); }
      else if (news && !asleep) play(state.moments.find(({ actor, kind }) => actor !== viewer && kind !== "quest")?.kind === "trained" ? trickForWorkout(state.lifetimeHoops) : "fish", news);
      else if (news) say(news);
    }, first ? 1_300 : 0);
    return () => window.clearTimeout(timer);
    // A new moment, or the screen opening, is what this reacts to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suite.ready, newest]);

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
  const pet = () => { playHaptic("tap"); play("pet", asleep && !woken ? `${state.name} woke up for you.` : `${state.name} loves that.`); };
  function claim() {
    if (!viewer || !claimable) return;
    playHaptic("celebration");
    suite.postXp({ id: questEventId(mondayKeyOf(now), claimable.id, viewer), actor: viewer, kind: "quest", refId: claimable.id, xp: claimable.rewardXp });
  }
  function saveName() {
    const name = parsePetName(draft);
    if (!name) return;
    if (name !== state.name) suite.renamePet(name);
    setRenaming(false);
  }
  async function postcard() {
    playHaptic("selection");
    try {
      const file = await makePostcard(state, now, (context, width, height) => water.current?.paint(context, width, height) ?? false);
      if (file) await sharePostcard(file);
    } catch { say("The postcard didn’t work. Try again?"); }
  }
  function open(next: Panel) { playHaptic("selection"); setChosen(null); setPanel((current) => current === next ? null : next); }

  const goalsLeft = state.nextThing ? state.nextThing.goals - state.goalsMet : 0;
  const badge = badges.find(({ id }) => id === chosen);
  const thing = state.world.find(({ id }) => id === chosen);

  return (
    <div className="tide-view" data-daytime={daytime} data-panel={panel ?? undefined} data-sideways={sideways || undefined}>
      <TideWater ref={water} daytime={daytime} asleep={asleep && !woken} scale={state.stage.scale} act={playing.act} replay={playing.count} world={world} fresh={fresh} {...covered} />
      <button type="button" ref={stage} className="tide-stage" aria-label={`Pet ${state.name}. Drag to swim together.`}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, moved: false };
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start || !event.isPrimary) return;
          if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8) return;
          if (!start.moved) { start.moved = true; setWoken(true); say(`${state.name} is following you.`); }
          water.current?.follow(pointAt(event));
        }}
        onPointerCancel={() => { drag.current = null; water.current?.follow(null); }}
        onPointerUp={() => water.current?.follow(null)}
        onClick={(event) => { if (event.detail === 0 || !drag.current?.moved) pet(); drag.current = null; }} />

      <header className="tide-head" ref={head}>
        <div className="tide-name">
          {onBack && <button type="button" className="tide-round" onClick={onBack} aria-label="Back"><ChevronLeft size={20} aria-hidden="true" /></button>}
          {renaming ? (
            <form onSubmit={(event) => { event.preventDefault(); saveName(); }}>
              <input className="lifeos-field" aria-label="Orca name" value={draft} maxLength={24} autoFocus onChange={(event) => setDraft(event.target.value)} />
              <button type="submit" className="lifeos-action" data-primary disabled={!parsePetName(draft)}>Save</button>
            </form>
          ) : (
            <div>
              <h1>{state.name}<button type="button" aria-label={`Rename ${state.name}`} onClick={() => { setDraft(state.name); setRenaming(true); }}><Pencil size={15} aria-hidden="true" /></button></h1>
              <p>{state.stage.label} · {state.totalXp.toLocaleString("en-US")} XP</p>
            </div>
          )}
          {!renaming && <button type="button" className="tide-round" data-today={now.getDay() === 0 || undefined} onClick={() => void postcard()} aria-label="Send a postcard of the week"><Share size={18} aria-hidden="true" /></button>}
        </div>
        <div className="tide-goals">
          <Goal label="Chores" value={state.fish} goal={FISH_GOAL} icon={Fish} />
          <Goal label="Workouts" value={state.hoops} goal={HOOP_GOAL} icon={Dumbbell} />
        </div>
      </header>

      <div className="tide-foot" ref={foot}>
        {panel === null ? <>
          <p className="tide-line" role="status"><span key={line.key}>{line.text}</span></p>
          {claimable && <button type="button" className="tide-claim" onClick={claim}><Trophy size={17} aria-hidden="true" />{claimable.title}: claim {claimable.rewardXp} XP</button>}
          <div className="tide-toys" role="group" aria-label={`Play with ${state.name}`}>
            <button type="button" onClick={pet}><Heart size={22} aria-hidden="true" />Pet</button>
            <button type="button" onClick={() => { playHaptic("tap"); play("ball", "Good catch."); }}><CircleDot size={22} aria-hidden="true" />Ball</button>
            <button type="button" onClick={() => { playHaptic("tap"); const trick = learned[nextTrick.current++ % learned.length]; play(trick.id, `${trick.label}!`); }}><Sparkles size={22} aria-hidden="true" />Trick</button>
          </div>
        </> : (
          <section className="tide-panel" key={panel} aria-label={panel}>
            <button type="button" className="tide-panel_close" onClick={() => setPanel(null)} aria-label={`Close ${panel}`}><X size={17} aria-hidden="true" /></button>
            {panel === "Week" && <>
              <h2>{viewer ? `Level ${level.level}` : "This week"}<small>{viewer && `${level.xpToNext} XP to ${level.level + 1}`}</small></h2>
              <ul className="tide-quests" aria-label="Your quests">
                {quests.map((quest) => (
                  <li key={quest.id} data-done={quest.claimed || undefined}>
                    <span><strong>{quest.title}</strong><small>{quest.claimed ? "Claimed" : quest.description}</small></span>
                    {quest.claimed ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : quest.complete ? <button type="button" className="tide-claim" onClick={() => {
                      playHaptic("celebration");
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
                      <span><strong>{row.actor === viewer ? "You" : personLabel(row.actor)}</strong><small>{week.fish} {week.fish === 1 ? "chore" : "chores"}, {week.hoops} {week.hoops === 1 ? "workout" : "workouts"}</small></span>
                      <b>{row.total.toLocaleString("en-US")} XP<small>Level {row.level}</small></b>
                    </li>
                  );
                })}
              </ol>
            </>}
          </section>
        )}
        <nav className="tide-tabs" aria-label={`More about ${state.name}`}>
          {PANELS.filter((name) => viewer || name !== "Badges").map((name) => <button type="button" key={name} aria-pressed={panel === name} onClick={() => open(name)}>{name}</button>)}
        </nav>
      </div>
    </div>
  );
}
