"use client";

import { PodMark } from "@/components/pod-mark";
import { Check, X } from "lucide-react";
import {
  DEFAULT_TRACKERS,
  dueLabel,
  formatTrackerNumber as formatNumber,
  hasTrackerLog,
  lastDoneLabel,
  recurringDueState,
  targetProgress,
  trackerNeedsAttention as isAttention,
  trackerValue,
  type Tracker,
} from "@/lib/trackers/tracker-model";
import { TrackerControl } from "@/components/tracker-dashboard-controls";

interface TrackerSetupViewProps {
  ready: boolean;
  embedded: boolean;
  compact: boolean;
  starterIds: string[];
  onToggleStarter(id: string): void;
  onFinishSetup(ids: string[]): void;
}

export function TrackerSetupView({
  ready,
  embedded,
  compact,
  starterIds,
  onToggleStarter,
  onFinishSetup,
}: TrackerSetupViewProps) {
  const Root = embedded ? "section" : "main";
  return (
    <Root className={`tracker-app${embedded ? " tracker-app--embedded" : ""}${compact ? " tracker-app--compact" : ""}`} aria-label={embedded ? "Track setup" : undefined}>
      {!embedded && <header className="tracker-topbar"><div className="tracker-brand"><span className="tracker-brand-mark" aria-hidden="true"><PodMark /></span><span>Pod</span><span className="tracker-page-name">Trackers</span></div></header>}
      <div className="tracker-page">
        {!ready ? (
          <section className="tracker-setup tracker-setup-loading" aria-label="Loading trackers"><span /><span /><span /></section>
        ) : (
          <section className="tracker-setup" aria-labelledby="tracker-setup-title">
            <div className="tracker-setup-copy">
              <span>Start small</span>
              <h1 id="tracker-setup-title">What is worth tracking?</h1>
              <p>Pick a few signals that genuinely help. You can add, remove, or change them whenever your routine changes.</p>
            </div>
            <div className="tracker-template-grid" role="group" aria-label="Tracker templates">
              {DEFAULT_TRACKERS.map((tracker) => {
                const selected = starterIds.includes(tracker.id);
                return (
                  <button type="button" key={tracker.id} data-selected={selected} aria-pressed={selected} onClick={() => onToggleStarter(tracker.id)}>
                    <span className="tracker-template-check"><Check size={14} aria-hidden="true" /></span>
                    <strong>{tracker.name}</strong>
                    <small>{tracker.category}</small>
                  </button>
                );
              })}
            </div>
            <div className="tracker-setup-actions">
              <button type="button" className="tracker-start-empty" onClick={() => onFinishSetup([])}>Start empty</button>
              <button type="button" className="tracker-start-selected" onClick={() => onFinishSetup(starterIds)} disabled={starterIds.length === 0}>Start with {starterIds.length}</button>
            </div>
            <p className="tracker-setup-note">Recurring chores will not be marked overdue until you record their first baseline.</p>
          </section>
        )}
      </div>
    </Root>
  );
}

interface TrackerGroupsProps {
  grouped: Array<[string, Tracker[]]>;
  today: string;
  recentDays: Array<{ key: string; label: string }>;
  compact: boolean;
  onSetTodayValue(id: string, value: number): void;
  onMarkDone(id: string): void;
  onRemove(tracker: Tracker): void;
}

export function TrackerGroups({
  grouped,
  today,
  recentDays,
  compact,
  onSetTodayValue,
  onMarkDone,
  onRemove,
}: TrackerGroupsProps) {
  return (
    <div className="tracker-groups">
      {grouped.map(([group, trackers]) => (
        <section className="tracker-group" key={group}>
          <div className="tracker-group-heading"><h2>{group}</h2><span>{trackers.length}</span></div>
          <div className="tracker-list">
            {trackers.map((tracker) => {
              const value = trackerValue(tracker, today);
              const due = tracker.type === "lastDone"
                ? recurringDueState(tracker, new Date(`${today}T12:00:00`))
                : null;
              const targetMet = tracker.type === "done"
                ? value >= 1
                : tracker.goal !== undefined && value >= tracker.goal;
              return (
                <article
                  className="tracker-row"
                  key={tracker.id}
                  data-attention={isAttention(tracker, today) || undefined}
                  data-complete={targetMet}
                  data-quick-log={(compact && tracker.type === "done") || undefined}
                  onClick={(event) => {
                    if (!compact || tracker.type !== "done") return;
                    if ((event.target as HTMLElement).closest("button, input, select, textarea, a")) return;
                    onSetTodayValue(tracker.id, value >= 1 ? 0 : 1);
                  }}
                >
                  <div className="tracker-row-copy">
                    <div className="tracker-row-title">
                      <h3>{tracker.name}</h3>
                      <button className="tracker-remove" type="button" aria-label={`Remove ${tracker.name}`} onClick={() => onRemove(tracker)}><X size={13} aria-hidden="true" /></button>
                    </div>
                    {tracker.type === "done" && <p>{value >= 1 ? "Done today" : "Not done yet"}</p>}
                    {(tracker.type === "number" || tracker.type === "time") && <p>{tracker.goal !== undefined ? `${formatNumber(value)} / ${formatNumber(tracker.goal)} ${tracker.unit ?? ""}` : hasTrackerLog(tracker, today) ? `${formatNumber(value)} ${tracker.unit ?? ""}` : "Not logged"}</p>}
                    {tracker.type === "lastDone" && <p>{lastDoneLabel(tracker)} <span data-due={due?.kind}>· {dueLabel(tracker)}</span></p>}
                  </div>
                  <div className="tracker-week" aria-label={`${tracker.name} seven day history`}>
                    {recentDays.map((day) => (
                      <span key={day.key} data-complete={targetProgress(tracker, day.key) >= 1} title={`${day.label} ${targetProgress(tracker, day.key) >= 1 ? "complete" : "not complete"}`}>
                        {day.label}
                      </span>
                    ))}
                  </div>
                  <div className="tracker-control">
                    <TrackerControl tracker={tracker} value={value} onValue={(next) => onSetTodayValue(tracker.id, next)} onDone={() => onMarkDone(tracker.id)} />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
      {grouped.length === 0 && <div className="tracker-empty"><strong>Nothing needs attention.</strong><p>You&apos;re caught up.</p></div>}
    </div>
  );
}
