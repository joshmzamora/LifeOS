import type { DailyBriefing } from "@/lib/notifications/notification-coordinator";
import { AlertTriangle, CalendarDays, CheckCircle2, Clock3, RefreshCw } from "lucide-react";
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
  if (item.estimateMissing) return `${item.title} (estimate needed)`;
  return `${item.title} (${minutesLabel(item.remainingMinutes)} at risk)`;
}

export function DailyBriefingCard({ briefing, isToday, onReviewReplan }: DailyBriefingCardProps) {
  const nextCommitmentTime = commitmentTime(briefing);
  const heading = isToday
    ? briefing.period === "evening" ? "Today’s progress" : "Today at a glance"
    : "Day outlook";

  return (
    <section className={styles.briefing} data-attention={briefing.replanAdvisable} aria-labelledby="daily-briefing-title">
      <div className={styles.heading}>
        <div>
          <span className={styles.kicker}><CalendarDays aria-hidden="true" size={13} /> Daily briefing</span>
          <h2 id="daily-briefing-title">{heading}</h2>
        </div>
        <span className={styles.planState}>
          {briefing.replanAdvisable
            ? <><AlertTriangle aria-hidden="true" size={13} /> Plan needs attention</>
            : <><CheckCircle2 aria-hidden="true" size={13} /> Plan looks steady</>}
        </span>
      </div>

      <dl className={styles.metrics}>
        <div><dt>Work sessions</dt><dd>{briefing.plannedSessions}</dd></div>
        <div><dt>Planned effort</dt><dd>{minutesLabel(briefing.plannedMinutes)}</dd></div>
        <div><dt>Completed</dt><dd>{minutesLabel(briefing.completedMinutes)}</dd></div>
        <div><dt>Fixed commitments</dt><dd>{briefing.fixedCommitments}</dd></div>
      </dl>

      <div className={styles.outlook}>
        {briefing.reasons.length > 0 && (
          <p data-warning="true">
            <AlertTriangle aria-hidden="true" size={14} />
            <span>Why LifeOS flagged this: {briefing.reasons.join(" · ")}</span>
          </p>
        )}
        {briefing.nextFixedCommitment && nextCommitmentTime && (
          <p><Clock3 aria-hidden="true" size={14} /><span>Next fixed: <strong>{briefing.nextFixedCommitment.title}</strong> at {nextCommitmentTime}</span></p>
        )}
        {briefing.deadlinesAtRisk.length > 0 && (
          <p data-warning="true"><AlertTriangle aria-hidden="true" size={14} /><span>Deadline risk: {briefing.deadlinesAtRisk.map(deadlineRiskLabel).join(", ")}</span></p>
        )}
        {briefing.carriedForward.length > 0 && (
          <p><RefreshCw aria-hidden="true" size={14} /><span>Carried forward: {briefing.carriedForward.map((item) => `${item.title} (${minutesLabel(item.remainingMinutes)})`).join(", ")}</span></p>
        )}
        {briefing.remainingUnscheduledMinutes > 0 && briefing.deadlinesAtRisk.length === 0 && (
          <p><Clock3 aria-hidden="true" size={14} /><span>{minutesLabel(briefing.remainingUnscheduledMinutes)} of open task effort still needs a place.</span></p>
        )}
        {!briefing.replanAdvisable && !briefing.nextFixedCommitment && briefing.deadlinesAtRisk.length === 0 && briefing.carriedForward.length === 0 && briefing.remainingUnscheduledMinutes === 0 && (
          <p><CheckCircle2 aria-hidden="true" size={14} /><span>No deadline, carry-forward, or scheduling alerts.</span></p>
        )}
      </div>

      {briefing.replanAdvisable && onReviewReplan && (
        <div className={styles.reviewRow}>
          <small>Nothing moves until you review and apply a deterministic replan.</small>
          <button type="button" onClick={onReviewReplan}><RefreshCw aria-hidden="true" size={13} /> Preview replan</button>
        </div>
      )}
    </section>
  );
}
