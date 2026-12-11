"use client";

/**
 * The orca strip at the top of every tab. It reads the shared suite, so a
 * chore or workout by anyone animates the orca on every phone. Each device
 * remembers the newest moment it has shown, so a celebration plays once.
 */
import { Fish, Target } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OrcaScene, type OrcaAct } from "@/components/orca-scene";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import { playHaptic } from "@/lib/haptics";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { evaluateBadges, levelForXp, xpTotals } from "@/lib/suite/gamification";
import { FISH_GOAL, HOOP_GOAL, momentLine, orcaState, trickForWorkout, type OrcaMoment } from "@/lib/suite/orca";
import { isSuitePersonId, type SuitePersonId } from "@/lib/suite/suite-model";

const OrcaSheet = dynamic(() => import("@/components/orca-sheet").then((module) => module.OrcaSheet));

/** Matches --t-show in lifeos.css plus a little settle time. */
const ACT_MS = 1700;
const TOAST_MS = 3200;
const SEEN_KEY = "lifeos.orca.seen.v1";
const MILESTONE_KEY = "lifeos.orca.milestones.v1";

interface Milestones { stage: string; level: number; badges: string[] }

function read<T>(key: string): T | null {
  try { return JSON.parse(profileLocalStorage().getItem(key) ?? "null") as T | null; } catch { return null; }
}
function write(key: string, value: unknown): void {
  try { profileLocalStorage().setItem(key, JSON.stringify(value)); } catch { /* Celebrations are optional. */ }
}

/** The full-screen Gym log covers the strip; wait until it closes to celebrate. */
const covered = () => Boolean(document.querySelector(".gym-surface_shell"));

export function OrcaBar() {
  const suite = useSuite();
  const [viewer] = useState<SuitePersonId | null>(() => {
    const id = browserActiveProfileId();
    return isSuitePersonId(id) ? id : null;
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new snapshot is the moment to re-read the clock.
  const now = useMemo(() => new Date(), [suite.snapshot]);
  const state = useMemo(() => orcaState(suite.snapshot, now), [suite.snapshot, now]);
  const [act, setAct] = useState<OrcaAct>(null);
  const [toast, setToast] = useState<{ key: number; text: string; xp?: number } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const queue = useRef<Array<{ act: OrcaAct; text: string; xp?: number }>>([]);
  const busy = useRef(false);
  const toastKey = useRef(0);

  const play = useCallback(function playNext() {
    if (busy.current || !queue.current.length) return;
    if (covered()) { window.setTimeout(playNext, 800); return; }
    const next = queue.current.shift()!;
    busy.current = true;
    toastKey.current += 1;
    setAct(next.act);
    setToast({ key: toastKey.current, text: next.text, xp: next.xp });
    playHaptic("confirm");
    window.setTimeout(() => setAct(null), ACT_MS);
    window.setTimeout(() => {
      busy.current = false;
      setToast(null);
      playNext();
    }, Math.max(ACT_MS, TOAST_MS));
  }, []);

  // New moments since this device last looked, from anyone in the suite.
  const newest = state.moments[0];
  useEffect(() => {
    if (!suite.ready) return;
    const seen = read<string>(SEEN_KEY);
    write(SEEN_KEY, newest?.at ?? new Date(0).toISOString());
    if (!newest || !seen) return;
    const fresh = state.moments.filter((moment) => moment.at > seen);
    if (!fresh.length) return;
    const latest: OrcaMoment = fresh[0];
    const extra = fresh.length > 1 ? ` · ${fresh.length - 1} more while you were away` : "";
    queue.current.push({
      act: latest.kind === "trained" ? trickForWorkout(state.lifetimeHoops) : latest.kind === "fed" ? "fish" : "splash",
      text: momentLine(latest, state, viewer) + extra,
      xp: latest.actor === viewer ? latest.xp : undefined,
    });
    play();
    // Only a new moment should trigger this, not every recomputed state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.id, suite.ready]);

  // Growth, levels and badges: celebrated once per device.
  const viewerXp = viewer ? xpTotals(suite.snapshot.xpEvents)[viewer].total : 0;
  const level = levelForXp(viewerXp).level;
  const badges = useMemo(() => viewer ? evaluateBadges(suite.snapshot, viewer, now).filter((badge) => badge.unlocked) : [], [suite.snapshot, viewer, now]);
  useEffect(() => {
    if (!suite.ready) return;
    const current: Milestones = { stage: state.stage.id, level, badges: badges.map((badge) => badge.id) };
    const previous = read<Milestones>(MILESTONE_KEY);
    write(MILESTONE_KEY, current);
    if (!previous) return;
    if (previous.stage !== current.stage) queue.current.push({ act: "flip", text: `${state.name} grew into a ${state.stage.label.toLowerCase()}!` });
    if (current.level > previous.level) queue.current.push({ act: "spin", text: `You reached level ${current.level}` });
    const unlocked = badges.find((badge) => !previous.badges.includes(badge.id));
    if (unlocked) queue.current.push({ act: "splash", text: `Badge unlocked: ${unlocked.label}` });
    play();
  }, [suite.ready, state.stage.id, state.stage.label, state.name, level, badges, play]);

  return (
    <>
      <section className="orca-bar" data-mood={state.mood} aria-label={`${state.name}, the suite orca`}>
        <button type="button" className="orca-bar_open"
          aria-label={`${state.name}. ${state.moodLine} ${state.fish} of ${FISH_GOAL} fish and ${state.hoops} of ${HOOP_GOAL} hoops this week. Open details.`}
          onClick={() => { playHaptic("selection"); setSheetOpen(true); }}>
          <OrcaScene act={act} scale={state.stage.scale} />
          <span className="orca-bar_copy">
            <strong>{state.name}</strong>
            <small>{state.moodLine}</small>
          </span>
          <span className="orca-bar_meters" aria-hidden="true">
            <span data-full={state.fish >= FISH_GOAL || undefined}><Fish size={14} />{Math.min(state.fish, FISH_GOAL)}/{FISH_GOAL}</span>
            <span data-full={state.hoops >= HOOP_GOAL || undefined}><Target size={14} />{Math.min(state.hoops, HOOP_GOAL)}/{HOOP_GOAL}</span>
          </span>
        </button>
      </section>
      {toast && (
        <div key={toast.key} className="lifeos-toast" role="status">
          {toast.xp ? <strong>+{toast.xp} XP</strong> : null}<span>{toast.text}</span>
        </div>
      )}
      {sheetOpen && <OrcaSheet state={state} viewer={viewer} onClose={() => setSheetOpen(false)} />}
    </>
  );
}
