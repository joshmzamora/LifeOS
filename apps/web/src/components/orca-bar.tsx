"use client";

/**
 * The orca strip at the top of every tab. It reads the shared suite, so a
 * chore or workout by anyone animates the orca on every phone. Each device
 * remembers the moments it has shown, so a celebration plays once, even when
 * a roommate's phone syncs an earlier one late.
 */
import { ChevronRight, Dumbbell, EyeOff, Fish, Sparkles, Trophy } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { OrcaScene, type OrcaAct } from "@/components/orca-scene";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import { playHaptic } from "@/lib/haptics";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { evaluateBadges, levelForXp, questEventId, weeklyQuestProgress, xpTotals } from "@/lib/suite/gamification";
import { FISH_GOAL, HOOP_GOAL, ORCA_STAGES, momentLine, orcaState, recentMomentIds, trickForWorkout, unseenMoments } from "@/lib/suite/orca";
import { useHoldMenu } from "@/components/hold-menu";
import { OPEN_TIDE_EVENT } from "@/components/navigation";
import { isSuitePersonId, mondayKeyOf, type SuitePersonId } from "@/lib/suite/suite-model";

const OrcaSheet = dynamic(() => import("@/components/orca-sheet").then((module) => module.OrcaSheet));

/** Matches --t-show in lifeos.css plus a little settle time. */
const ACT_MS = 1700;
const TOAST_MS = 3200;
const SEEN_KEY = "lifeos.orca.seen.v1";
const SHOWN_KEY = "lifeos.orca.shown.v1";
const MILESTONE_KEY = "lifeos.orca.milestones.v1";

interface Milestones { stage: string; level: number; badges: string[] }

function read<T>(key: string): T | null {
  try { return JSON.parse(profileLocalStorage().getItem(key) ?? "null") as T | null; } catch { return null; }
}
function write(key: string, value: unknown): void {
  try { profileLocalStorage().setItem(key, JSON.stringify(value)); } catch { /* Celebrations are optional. */ }
}

/** The full-screen Gym log covers the strip; wait until it closes to celebrate. */
const covered = () => Boolean(document.querySelector(".gym-surface_shell")?.getClientRects().length);

function WeeklyMeter({ value, goal, kind }: { value: number; goal: number; kind: "Chores" | "Gym" }) {
  const Icon = kind === "Chores" ? Sparkles : Dumbbell;
  return (
    <span data-full={value >= goal || undefined}>
      <Icon size={14} />{kind}
      <span className="orca-steps">
        {Array.from({ length: goal }, (_, i) => <i key={i} data-filled={i < value || undefined} />)}
      </span>
      <b>{value}/{goal}</b>
    </span>
  );
}

/** Show the same quest and deterministic claim as the orca sheet at the point of action. */
export function ActivityQuest({ kind, actor }: { kind: "gym" | "chores"; actor?: SuitePersonId }) {
  const { snapshot, ready, now, postXp } = useSuite();
  const [profile] = useState(browserActiveProfileId);
  const viewer = actor ?? profile;
  const gym = kind === "gym";
  const quest = useMemo(() => {
    if (!isSuitePersonId(viewer)) return null;
    const available = weeklyQuestProgress(snapshot, viewer, now)
      .filter(q => (q.id === "westside-2") === gym);
    return available.find(q => q.complete && !q.claimed) ?? available.find(q => !q.claimed) ?? available[0];
  }, [gym, snapshot, viewer, now]);
  const state = useMemo(() => orcaState(snapshot, now), [snapshot, now]);
  if (!ready || !quest || !isSuitePersonId(viewer)) return null;
  const next = state.tricks.find(trick => !trick.learned);
  const left = next ? next.hoops - state.lifetimeHoops : 0;
  const detail = gym
    ? next ? `${left} suite workout${left === 1 ? "" : "s"} to unlock ${next.label}` : `${state.name} knows every trick`
    : quest.id === "trash-trio" ? quest.complete ? "Trash run complete" : quest.description
    : quest.complete ? "Your weekly list is clear" : `Each chore feeds ${state.name} a fish`;
  const Icon = quest.complete ? Trophy : gym ? Dumbbell : Fish;
  const claim = () => postXp({
    id: questEventId(mondayKeyOf(now), quest.id, viewer), actor: viewer, kind: "quest", refId: quest.id, xp: quest.rewardXp,
  });
  return (
    <section className="activity-quest" data-kind={kind} data-won={quest.complete || undefined} aria-label="Your weekly quest">
      <div className="activity-medal" aria-hidden>
        <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" /><circle cx="24" cy="24" r="21" pathLength="100" strokeDasharray={`${100 * quest.progress / quest.goal} 100`} /></svg>
        <Icon size={21} />
      </div>
      <div aria-live="polite">
        <strong>{gym ? "Weekly workouts" : quest.title} · {quest.progress}/{quest.goal}</strong>
        <small>{detail}</small>
      </div>
      {quest.complete && !quest.claimed
        ? <button type="button" onClick={claim}>Claim +{quest.rewardXp} XP</button>
        : <span>{quest.claimed ? "Claimed" : `+${quest.rewardXp} XP`}</span>}
    </section>
  );
}

/** The strip shows only when `visible`; the sheet opens from anywhere (Profiles, the tab bar). */
export function OrcaBar({ visible = true, onHide }: { visible?: boolean; onHide?: () => void }) {
  const { bind, sheet: menu } = useHoldMenu();
  const suite = useSuite();
  const { now } = suite;
  const [viewer] = useState<SuitePersonId | null>(() => {
    const id = browserActiveProfileId();
    return isSuitePersonId(id) ? id : null;
  });
  const state = useMemo(() => orcaState(suite.snapshot, now), [suite.snapshot, now]);
  const [act, setAct] = useState<OrcaAct>(null);
  const [toast, setToast] = useState<{ key: string; text: string; xp?: number } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const quests = useMemo(() => viewer ? weeklyQuestProgress(suite.snapshot, viewer, now) : [], [suite.snapshot, viewer, now]);
  const readyXp = quests.reduce((sum, q) => sum + (q.complete && !q.claimed ? q.rewardXp : 0), 0);
  const level = levelForXp(viewer ? xpTotals(suite.snapshot.xpEvents)[viewer].total : 0);
  const badges = useMemo(() => viewer ? evaluateBadges(suite.snapshot, viewer, now) : [], [suite.snapshot, viewer, now]);
  const recentIds = useMemo(() => recentMomentIds(state.moments), [state.moments]);
  const lastPlayed = useRef<string | null>(null);

  // Fold milestones into the same celebration. A reversal must never
  // announce growth, or replay a workout undone while the log was open.
  useEffect(() => {
    // Without the strip there is nowhere to celebrate, so moments wait until it is back.
    if (!suite.ready || !visible) return;
    const seen = read<string>(SEEN_KEY);
    const previous = read<Milestones>(MILESTONE_KEY);
    const stored = read<string[]>(SHOWN_KEY);
    const shown = Array.isArray(stored) ? stored : null;
    const current = { stage: state.stage.id, level: level.level, badges: badges.filter((b) => b.unlocked).map((b) => b.id) };
    const latest = state.moments[0]?.at ?? new Date(0).toISOString();
    const remember = () => {
      write(MILESTONE_KEY, current);
      // Never move back: a late moment is older than what was already shown.
      if (!seen || latest > seen) write(SEEN_KEY, latest);
      write(SHOWN_KEY, [...new Set([...recentIds, ...shown ?? []])].slice(0, 200));
    };
    const fresh = seen ? unseenMoments(state.moments, seen, shown) : [];
    const newest = fresh[0];
    if (!newest) { remember(); return; }

    const badge = badges.find((b) => b.unlocked && !previous?.badges?.includes(b.id));
    const grew = previous && ORCA_STAGES.findIndex((s) => s.id === previous.stage) < ORCA_STAGES.indexOf(state.stage);
    const extra = fresh.length > 1 ? `${fresh.length - 1} more while you were away`
      : grew ? state.stage.label
      : previous && current.level > previous.level ? `Level ${current.level}`
      : badge && previous ? badge.label : "";
    const mine = newest.actor === viewer;
    // Gym already shows the XP and PR immediately inside its full-screen log.
    const inLog = mine && newest.kind === "trained" && covered();
    let timer: number;
    function celebrate() {
      if (covered()) { timer = window.setTimeout(celebrate, 600); return; }
      remember();
      if (lastPlayed.current === newest.id) return;
      lastPlayed.current = newest.id;
      if (mine && newest.kind === "quest" && sheetOpen) return;
      setAct(newest.kind === "trained" ? trickForWorkout(state.lifetimeHoops) : newest.kind === "fed" ? "fish" : "splash");
      const summary = momentLine(newest, state, viewer);
      setToast({
        key: newest.id,
        text: extra ? `${summary.split(" · ")[0]} · ${extra}` : summary,
        xp: mine && !inLog ? newest.xp : undefined,
      });
      if (!inLog) playHaptic("confirm");
    }
    celebrate();
    return () => window.clearTimeout(timer);
    // Only newly arrived or undone moments should restart the wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentIds.join(), suite.ready, visible]);

  useEffect(() => {
    const open = () => setSheetOpen(true);
    window.addEventListener(OPEN_TIDE_EVENT, open);
    return () => window.removeEventListener(OPEN_TIDE_EVENT, open);
  }, []);

  // An undone moment takes its celebration with it.
  const celebrating = toast && state.moments.some((moment) => moment.id === toast.key) ? toast : null;

  useEffect(() => {
    if (!toast) return;
    const settle = window.setTimeout(() => setAct(null), ACT_MS);
    const dismiss = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => { window.clearTimeout(settle); window.clearTimeout(dismiss); };
  }, [toast]);

  return (
    <>
      {visible && <section className="orca-bar" data-mood={state.mood} aria-label={`${state.name}, the suite orca`}>
        <button type="button" className="orca-bar_open"
          aria-label={`${state.name}. This week the suite completed ${state.fish} chores and ${state.hoops} workouts. ${readyXp ? `${readyXp} XP ready to claim. ` : ""}Open details.`}
          onClick={() => { playHaptic("selection"); setSheetOpen(true); }}
          {...bind(() => ({
            title: state.name,
            actions: [
              { label: `Open ${state.name}`, icon: Fish, onSelect: () => setSheetOpen(true) },
              { label: "Hide this bar", icon: EyeOff, onSelect: () => onHide?.() },
            ],
          }))}>
          <OrcaScene replay={toast?.key} act={celebrating ? act : null} scale={state.stage.scale} />
          <span className="orca-bar_copy">
            <strong>{state.name}</strong>
            <small data-ready={readyXp > 0 || undefined}>{readyXp ? `Claim ${readyXp} XP` : "This week"}</small>
          </span>
          <span className="orca-bar_meters" aria-hidden="true">
            <WeeklyMeter kind="Chores" value={state.fish} goal={FISH_GOAL} />
            <WeeklyMeter kind="Gym" value={state.hoops} goal={HOOP_GOAL} />
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </section>}
      {menu}
      {visible && celebrating && (
        <div key={celebrating.key} className="lifeos-toast" role="status">
          {celebrating.xp ? <strong>+{celebrating.xp} XP</strong> : null}<span>{celebrating.text}</span>
        </div>
      )}
      {sheetOpen && <OrcaSheet state={state} viewer={viewer} quests={quests} level={level} badges={badges} now={now} onClose={() => setSheetOpen(false)} />}
    </>
  );
}
