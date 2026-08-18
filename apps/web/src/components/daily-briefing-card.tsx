"use client";

import type { DailyBriefing } from "@/lib/notifications/notification-coordinator";
import { AlertTriangle, CheckCircle2, ChevronDown, Clock3, RefreshCw } from "lucide-react";
import { useState } from "react";
import styles from "./daily-briefing-card.module.css";

interface DailyBriefingCardProps {
  briefing: DailyBriefing;
  isToday: boolean;
  onReviewReplan?(): void;
}

function minutesLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder > 0 ? `${hours} hr ${remainder} min` : `${hours} hr`;
}

function commitmentTime(briefing: DailyBriefing): string | undefined {
  if (!briefing.nextFixedCommitment) return undefined;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: briefing.timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(briefing.nextFixedCommitment.start));
}

function deadlineRiskLabel(item: DailyBriefing["deadlinesAtRisk"][number]): string {
  if (item.estimateMissing) return `${item.title} needs an estimate`;
  return `${item.title} · ${minutesLabel(item.remainingMinutes)} at risk`;
}

export function DailyBriefingCard({ briefing, isToday, onReviewReplan }: DailyBriefingCardProps) {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const nextCommitmentTime = commitmentTime(briefing);
  const metrics = [
    briefing.plannedSessions > 0
      ? `${briefing.plannedSessions} work session${briefing.plannedSessions === 1 ? "" : "s"}`
      : null,
    briefing.plannedMinutes > 0 ? `${minutesLabel(briefing.plannedMinutes)} planned` : null,
    briefing.completedMinutes > 0 ? `${minutesLabel(briefing.completedMinutes)} done` : null,
    briefing.fixedCommitments > 0
      ? `${briefing.fixedCommitments} fixed commitment${briefing.fixedCommitments === 1 ? "" : "s"}`
      : null,
  ].filter((value): value is string => Boolean(value));
  const hasConcreteRisk = briefing.deadlinesAtRisk.length > 0
    || briefing.carriedForward.length > 0
    || briefing.remainingUnscheduledMinutes > 0;
  const heading = briefing.replanAdvisable
    ? "Needs a quick review"
    : isToday && briefing.period === "evening"
      ? "Today’s progress"
      : isToday
        ? "On track"
        : "Day outlook";
  const mobileSummaryBits = [
    briefing.plannedMinutes > 0 ? `${minutesLabel(briefing.plannedMinutes)} planned` : null,
    briefing.deadlinesAtRisk.length > 0
      ? `${briefing.deadlinesAtRisk.length} deadline${briefing.deadlinesAtRisk.length === 1 ? "" : "s"}`
      : briefing.replanAdvisable
        ? "review needed"
        : briefing.fixedCommitments > 0
          ? `${briefing.fixedCommitments} fixed`
          : null,
  ].filter((value): value is string => Boolean(value));
  const mobileSummary = mobileSummaryBits.length > 0 ? mobileSummaryBits.join(" · ") : "All clear";

  return (
    <section
      className={styles.briefing}
      data-attention={briefing.replanAdvisable}
      data-mobile-expanded={mobileExpanded}
      aria-labelledby="daily-briefing-title"
    >
      <button
        type="button"
        className={styles.mobileToggle}
        aria-expanded={mobileExpanded}
        onClick={() => setMobileExpanded((current) => !current)}
      >
        <span>
          <small>Day summary</small>
          <strong>{mobileSummary}</strong>
        </span>
        <ChevronDown aria-hidden="true" size={16} />
      </button>

      <div className={styles.heading}>
        <div>
          <span className={styles.kicker}>Day summary</span>
          <h2 id="daily-briefing-title">{heading}</h2>
        </div>
        <span className={styles.planState}>
          {briefing.replanAdvisable
            ? <><AlertTriangle aria-hidden="true" size={12} /> Review</>
            : <><CheckCircle2 aria-hidden="true" size={12} /> Steady</>}
        </span>
      </div>

      <div className={styles.metrics} aria-label="Day totals">
        {(metrics.length > 0 ? metrics : ["No scheduled blocks yet"]).map((metric) => (
          <span key={metric}>{metric}</span>
        ))}
      </div>

      <div className={styles.outlook}>
        {briefing.deadlinesAtRisk.length > 0 && (
          <p data-warning="true">
            <AlertTriangle aria-hidden="true" size={13} />
            <span>{briefing.deadlinesAtRisk.map(deadlineRiskLabel).join(" · ")}</span>
          </p>
        )}
        {briefing.carriedForward.length > 0 && (
          <p data-warning="true">
            <RefreshCw aria-hidden="true" size={13} />
            <span>Carried forward: {briefing.carriedForward.map((item) => `${item.title} · ${minutesLabel(item.remainingMinutes)}`).join(", ")}</span>
          </p>
        )}
        {briefing.remainingUnscheduledMinutes > 0 && briefing.deadlinesAtRisk.length === 0 && (
          <p><Clock3 aria-hidden="true" size={13} /><span>{minutesLabel(briefing.remainingUnscheduledMinutes)} still needs a place.</span></p>
        )}
        {briefing.replanAdvisable && !hasConcreteRisk && briefing.reasons.length > 0 && (
          <p data-warning="true"><AlertTriangle aria-hidden="true" size={13} /><span>{briefing.reasons.join(" · ")}</span></p>
        )}
        {briefing.nextFixedCommitment && nextCommitmentTime && (
          <p><Clock3 aria-hidden="true" size={13} /><span>Next fixed: <strong>{briefing.nextFixedCommitment.title}</strong> at {nextCommitmentTime}</span></p>
        )}
        {!briefing.replanAdvisable && !briefing.nextFixedCommitment && !hasConcreteRisk && (
          <p><CheckCircle2 aria-hidden="true" size={13} /><span>No scheduling alerts.</span></p>
        )}
      </div>

      {briefing.replanAdvisable && onReviewReplan && (
        <div className={styles.reviewRow}>
          <button type="button" onClick={onReviewReplan}><RefreshCw aria-hidden="true" size={13} /> Preview replan</button>
        </div>
      )}
    </section>
  );
}
