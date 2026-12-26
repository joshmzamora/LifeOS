"use client";

/**
 * Shared suite chores: this week's rotation, yours first, then the month.
 * Rendering only. Derivation lives in lib/suite/suite-model.ts, sync in
 * lib/hooks/use-shared-suite.ts. Completing a chore credits whoever taps
 * it and feeds the orca; the orca bar celebrates (components/orca-bar.tsx).
 * XP, quests, badges and the leaderboard live in the orca sheet.
 */
import { ActivityQuest } from "./orca-bar";
import { TouchClick } from "./touch-click";
import { Check } from "lucide-react";
import { useMemo, useState } from "react";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import {
  MONTHLY_TEMPLATES,
  SUITE_PEOPLE,
  WEEKLY_TEMPLATES,
  isSuitePersonId,
  mondayKeyOf,
  monthKeyOf,
  personLabel,
  type SuiteInstance,
  type SuitePersonId,
} from "@/lib/suite/suite-model";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";

const WEEKLY_ORDER = new Map(WEEKLY_TEMPLATES.map((template, index) => [template.id, index]));
const MONTHLY_ORDER = new Map(MONTHLY_TEMPLATES.map((template, index) => [template.id, index]));

export function SuiteChoresBoard({ profileId }: { profileId?: string } = {}) {
  const [actor] = useState<SuitePersonId>(() => {
    if (isSuitePersonId(profileId)) return profileId;
    const active = browserActiveProfileId();
    return isSuitePersonId(active) ? active : "josh";
  });
  const [mineOnly, setMineOnly] = useState(false);
  const suite = useSuite();
  const { snapshot, status, issue, ready, now } = suite;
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

  function complete(instance: SuiteInstance) {
    suite.completeInstance(instance.id, actor);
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
        <button type="button" className="suite-instance-check" aria-pressed={done}
          aria-label={done ? `Undo ${instance.title}` : `Complete ${instance.title} as ${personLabel(actor)}`}
          onClick={() => done ? suite.uncompleteInstance(instance.id, actor) : complete(instance)}>
          <Check size={14} strokeWidth={3} aria-hidden="true" /><TouchClick />
        </button>
        <div className="suite-instance-copy">
          <strong>{instance.title}</strong>
          <small>{doneLabel ?? `+${instance.xp} XP`}</small>
        </div>
        {!done && (
          <select className="suite-instance-assignee" aria-label={`Reassign ${instance.title}`} value={instance.assignee}
            data-mine={instance.assignee === actor || undefined}
            onChange={(event) => suite.reassignInstance(instance.id, event.currentTarget.value as SuitePersonId)}>
            {SUITE_PEOPLE.map((person) => (
              <option key={person} value={person}>{personLabel(person)}</option>
            ))}
          </select>
        )}
      </li>
    );
  }

  const yourWeek = weekly.filter((instance) => instance.assignee === actor);
  const month = mineOnly ? monthly.filter(item => item.assignee === actor) : monthly;
  const roommates = weekly.filter((instance) => instance.assignee !== actor);
  function count(items: SuiteInstance[]) {
    const done = items.filter((item) => item.completedBy).length;
    return <span className="suite-count" data-complete={done === items.length && done > 0 || undefined}>{done}/{items.length} done</span>;
  }
  const loading = !ready && snapshot.instances.length === 0;

  return (
    <section className="suite-board" aria-label="Suite chores and XP">
      {loading && issue === "load" ? (
        <div className="simple-notice lifeos-retry" role="status"><span>{status}</span><button type="button" className="lifeos-action" onClick={() => void suite.retry()}>Try again</button></div>
      ) : loading ? (
        <div className="suite-skeleton" role="status" aria-label="Loading suite chores">
          <span /><span /><span /><span />
        </div>
      ) : (
        <>
          <div className="suite-tools">
            <ActivityQuest kind="chores" actor={actor} />
            <div className="lifeos-segmented" role="group" aria-label="Filter suite chores">
              <button type="button" aria-pressed={!mineOnly} onClick={() => setMineOnly(false)}>Whole suite</button>
              <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly(true)}>Just mine</button>
            </div>
          </div>
          <div className="suite-week">
            <section className="suite-section suite-personal" aria-label="Yours this week">
              <div className="suite-section-title"><h3>Yours this week</h3>{yourWeek.length > 0 && count(yourWeek)}</div>
              {yourWeek.length ? <ul className="suite-instances">{yourWeek.map(renderInstance)}</ul>
                : <p>No chores assigned to you this week.</p>}
            </section>
            {!mineOnly && roommates.length > 0 && (
              <section className="suite-section" aria-label="Roommates this week">
                <div className="suite-section-title"><h3>Roommates</h3>{count(roommates)}</div>
                <ul className="suite-instances">{roommates.map(renderInstance)}</ul>
              </section>
            )}
          </div>
          <div className="suite-section">
            <div className="suite-section-title"><h3>{mineOnly ? "Yours this month" : "Suite this month"}</h3>{month.length > 0 && count(month)}</div>
            {month.length ? <ul className="suite-instances">{month.map(renderInstance)}</ul> : <p>No chores assigned this month.</p>}
          </div>
          {issue === "storage" && <button type="button" className="lifeos-action" onClick={() => void suite.retry()}>Retry</button>}
          <small className="suite-sync" role="status" data-saved={status === "All changes saved" || undefined}>{status}</small>
        </>
      )}
    </section>
  );
}
