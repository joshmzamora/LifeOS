"use client";

/**
 * Shared suite board: the rotation instances, XP leaderboard, badges and
 * weekly quests for the Josh/Joel/Arav household. Rendering only — all
 * derivation lives in lib/suite/gamification.ts and all sync in
 * lib/hooks/use-shared-suite.ts. Completing a chore credits the actor
 * (the current profile) even when the chore was assigned to someone
 * else, and the row says whose chore it was.
 */
import { Check, Flame, Trophy, Undo2, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSharedSuite } from "@/lib/hooks/use-shared-suite";
import {
  MONTHLY_TEMPLATES,
  SUITE_PEOPLE,
  WEEKLY_TEMPLATES,
  dueLabelFor,
  isSuitePersonId,
  mondayKeyOf,
  monthKeyOf,
  personLabel,
  type SuiteInstance,
  type SuitePersonId,
} from "@/lib/suite/suite-model";
import {
  evaluateBadges,
  leaderboard,
  levelForXp,
  questEventId,
  weeklyQuestProgress,
  xpTotals,
} from "@/lib/suite/gamification";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";

const WEEKLY_ORDER = new Map(WEEKLY_TEMPLATES.map((template, index) => [template.id, index]));
const MONTHLY_ORDER = new Map(MONTHLY_TEMPLATES.map((template, index) => [template.id, index]));

export function SuiteChoresBoard({ profileId }: { profileId?: string } = {}) {
  const [actor] = useState<SuitePersonId>(() => {
    if (isSuitePersonId(profileId)) return profileId;
    const active = browserActiveProfileId();
    return isSuitePersonId(active) ? active : "josh";
  });
  const suite = useSharedSuite();
  const { snapshot, status, ready } = suite;
  const [range, setRange] = useState<"week" | "all">("week");
  const [xpFloat, setXpFloat] = useState<{ amount: number; key: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const floatTimer = useRef<number | null>(null);
  const floatKey = useRef(0);
  const prevGain = useRef<{ level: number; badges: Set<string> } | null>(null);

  // Snapshot arrival is the refresh trigger for "now" (week boundaries).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => new Date(), [snapshot]);
  const weekKey = mondayKeyOf(now);
  const monthKey = monthKeyOf(now);

  const weekly = useMemo(() => snapshot.instances
    .filter((instance) => instance.cadence === "weekly" && instance.periodKey === weekKey)
    .sort((left, right) => (WEEKLY_ORDER.get(left.templateId) ?? 99) - (WEEKLY_ORDER.get(right.templateId) ?? 99)),
  [snapshot.instances, weekKey]);
  const monthly = useMemo(() => snapshot.instances
    .filter((instance) => instance.cadence === "monthly" && instance.periodKey === monthKey)
    .sort((left, right) => (MONTHLY_ORDER.get(left.templateId) ?? 99) - (MONTHLY_ORDER.get(right.templateId) ?? 99)),
  [snapshot.instances, monthKey]);

  const totals = useMemo(() => xpTotals(snapshot.xpEvents)[actor], [snapshot.xpEvents, actor]);
  const level = levelForXp(totals.total);
  const badges = useMemo(() => evaluateBadges(snapshot, actor, now), [snapshot, actor, now]);
  const quests = useMemo(() => weeklyQuestProgress(snapshot, actor, now), [snapshot, actor, now]);
  const board = useMemo(() => leaderboard(snapshot, range, now), [snapshot, range, now]);
  useEffect(() => {
    const previous = prevGain.current;
    const current = {
      level: level.level,
      badges: new Set(badges.filter((badge) => badge.unlocked).map((badge) => badge.id)),
    };
    if (!previous) {
      prevGain.current = current;
      return;
    }
    const newBadge = badges.find((badge) => badge.unlocked && !previous.badges.has(badge.id));
    if (level.level > previous.level) setToast(`Level ${level.level} reached`);
    else if (newBadge) setToast(`Badge unlocked: ${newBadge.label}`);
    prevGain.current = current;
  }, [badges, level.level]);

  useEffect(() => () => {
    if (floatTimer.current !== null) window.clearTimeout(floatTimer.current);
  }, []);

  function showXp(amount: number) {
    floatKey.current += 1;
    setXpFloat({ amount, key: floatKey.current });
    if (floatTimer.current !== null) window.clearTimeout(floatTimer.current);
    floatTimer.current = window.setTimeout(() => setXpFloat(null), 1500);
  }

  function complete(instance: SuiteInstance) {
    showXp(instance.xp);
    suite.completeInstance(instance.id, actor);
  }

  function claimQuest(questId: string, rewardXp: number) {
    showXp(rewardXp);
    suite.postXp({
      id: questEventId(weekKey, questId, actor),
      actor,
      kind: "quest",
      refId: questId,
      xp: rewardXp,
    });
  }

  function renderInstance(instance: SuiteInstance) {
    const done = instance.completedBy !== null;
    const completedBy = instance.completedBy;
    const doneLabel = !completedBy
      ? null
      : completedBy === instance.assignee
        ? `Done by ${personLabel(completedBy)}`
        : `${personLabel(instance.assignee)}'s · done by ${personLabel(completedBy)}`;
    return (
      <li key={instance.id} className="suite-instance" data-done={done || undefined}>
        <div className="suite-instance-copy">
          <strong>{instance.title}</strong>
          <small>
            {dueLabelFor(instance)} · +{instance.xp} XP
          </small>
          {doneLabel && <small className="suite-instance-done-label"><Check size={13} aria-hidden="true" /> {doneLabel}</small>}
        </div>
        {done ? (
          <button type="button" className="suite-instance-undo" aria-label={`Undo ${instance.title}`}
            onClick={() => suite.uncompleteInstance(instance.id, actor)}>
            <Undo2 size={16} aria-hidden="true" /> Undo
          </button>
        ) : (
          <>
            <label className="suite-instance-reassign">
              <span className="suite-visually-hidden">Reassign {instance.title}</span>
              <select aria-label={`Reassign ${instance.title}`} value={instance.assignee}
                onChange={(event) => suite.reassignInstance(instance.id, event.currentTarget.value as SuitePersonId)}>
                {SUITE_PEOPLE.map((person) => (
                  <option key={person} value={person}>{personLabel(person)}</option>
                ))}
              </select>
            </label>
            <button type="button" className="suite-instance-done" aria-label={`Complete ${instance.title} as ${personLabel(actor)}`}
              onClick={() => complete(instance)}>
              <Check size={16} aria-hidden="true" /> Done
            </button>
          </>
        )}
      </li>
    );
  }

  const yourWeek = weekly.filter((instance) => instance.assignee === actor);
  const loading = !ready && snapshot.instances.length === 0;

  return (
    <section className="suite-board" aria-label="Suite chores and XP">
      {xpFloat && (
        <span key={xpFloat.key} className="suite-xp-float" aria-hidden="true">+{xpFloat.amount} XP</span>
      )}
      {toast && (
        <p className="suite-gain-toast" role="status">
          <span>{toast}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setToast(null)}>×</button>
        </p>
      )}

      {loading ? (
        <div className="suite-skeleton" role="status" aria-label="Loading suite chores">
          <span /><span /><span /><span />
        </div>
      ) : (
        <>
          <section className="suite-section suite-personal" aria-label="Yours this week">
            <div className="suite-section-title"><h3>Yours this week</h3><span role="status">{status}</span></div>
            {yourWeek.length ? <ul className="suite-instances">{yourWeek.map(renderInstance)}</ul>
              : <p>No chores assigned to you this week.</p>}
          </section>
          <div className="suite-section">
            <div className="suite-section-title"><h3>Suite this week</h3><span>{weekly.filter((instance) => instance.completedBy).length}/{weekly.length} done</span></div>
            <ul className="suite-instances">{weekly.map(renderInstance)}</ul>
          </div>

          <div className="suite-section">
            <div className="suite-section-title"><h3>Suite this month</h3><span>{monthly.filter((instance) => instance.completedBy).length}/{monthly.length} done</span></div>
            <ul className="suite-instances">{monthly.map(renderInstance)}</ul>
          </div>
          <div className="lifeos-panel suite-leaderboard">
            <div className="suite-section-title">
              <h3><Trophy size={16} aria-hidden="true" /> Leaderboard</h3>
              <div className="lifeos-segmented suite-range-switch" role="group" aria-label="Leaderboard range">
                <button type="button" data-active={range === "week"} aria-pressed={range === "week"} onClick={() => setRange("week")}>This week</button>
                <button type="button" data-active={range === "all"} aria-pressed={range === "all"} onClick={() => setRange("all")}>All time</button>
              </div>
            </div>
            <ol className="suite-leaderboard-rows">
              {board.map((row, index) => (
                <li key={row.actor} data-current={row.actor === actor || undefined}>
                  <span className="suite-rank">{index + 1}</span>
                  <span className="suite-avatar" aria-hidden="true">{personLabel(row.actor).charAt(0)}</span>
                  <span className="suite-row-copy">
                    <strong>{personLabel(row.actor)}{row.actor === actor && <em className="suite-you-tag">You</em>}</strong>
                    <small>Chores {row.chore} · Gym {row.gym} XP</small>
                  </span>
                  <span className="suite-row-meta">
                    <span className="suite-level-chip">Lv {row.level}</span>
                    <strong>{row.total} XP</strong>
                    <small>
                      <Zap size={12} aria-hidden="true" /> {row.gymStreak}wk gym · <Flame size={12} aria-hidden="true" /> {row.choreStreak}wk chores
                    </small>
                  </span>
                </li>
              ))}
            </ol>
            <div className="suite-progress">
              <div className="suite-progress-copy">
                <strong>{personLabel(actor)}</strong>
                <span>Level {level.level} · {totals.total} XP{level.xpToNext !== null ? ` · ${level.xpToNext} to level ${level.level + 1}` : ""}</span>
              </div>
              <div className="suite-progress-track" role="progressbar" aria-label={`${personLabel(actor)} level progress`}
                aria-valuenow={Math.round(level.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${Math.round(level.progress * 100)}%` }} />
              </div>
            </div>
            <ul className="suite-badges" aria-label={`${personLabel(actor)} badges`}>
              {badges.map((badge) => (
                <li key={badge.id} data-unlocked={badge.unlocked || undefined} title={badge.description}>
                  <Trophy size={12} aria-hidden="true" /> {badge.label}
                </li>
              ))}
            </ul>
          </div>

          <div className="lifeos-panel suite-quests">
            <div className="suite-section-title"><h3>Weekly quests</h3></div>
            <ul>
              {quests.map((quest) => (
                <li key={quest.id}>
                  <span className="suite-row-copy">
                    <strong>{quest.title}</strong>
                    <small>{quest.description} · {quest.progress}/{quest.goal}</small>
                  </span>
                  {quest.claimed ? (
                    <span className="suite-quest-claimed"><Check size={15} aria-hidden="true" /> Claimed +{quest.rewardXp}</span>
                  ) : quest.complete ? (
                    <button type="button" className="suite-quest-claim" onClick={() => claimQuest(quest.id, quest.rewardXp)}>
                      Claim +{quest.rewardXp} XP
                    </button>
                  ) : (
                    <span className="suite-quest-reward">+{quest.rewardXp} XP</span>
                  )}
                </li>
              ))}
            </ul>
          </div>

        </>
      )}
    </section>
  );
}
