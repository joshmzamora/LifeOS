"use client";

import { isSameLocalDay } from "@/lib/dates/calendar";
import { hoursLabel } from "@/lib/planning/week-view-presentation";
import type { WeekWorkloadSummary } from "@/lib/planning/week-mode";
import { weekWorkloadStyles as styles } from "@/components/lifeos-style-classes";

interface WeekWorkloadViewProps {
  workload: WeekWorkloadSummary;
  days: Date[];
  now: Date;
  dailyCapacityMinutes: number;
  onSelectDate(date: Date): void;
}

export function WeekWorkloadView({
  workload,
  days,
  now,
  dailyCapacityMinutes,
  onSelectDate,
}: WeekWorkloadViewProps) {
  return (
    <section className={styles.workload} aria-label="Weekly workload">
      <div className={styles.summaryGrid}>
        <article><span>Fixed time</span><strong>{hoursLabel(workload.totalFixedMinutes)}</strong><small>classes and commitments</small></article>
        <article><span>Planned work</span><strong>{hoursLabel(workload.totalPlannedMinutes)}</strong><small>scheduled task sessions</small></article>
        <article data-alert={workload.openDeadlines > 0}><span>Deadlines</span><strong>{workload.openDeadlines}</strong><small>open this week</small></article>
        <article data-alert={workload.overloadedDays > 0}><span>Pressure</span><strong>{workload.overloadedDays > 0 ? `${workload.overloadedDays} overloaded` : workload.heavyDays > 0 ? `${workload.heavyDays} heavy` : "Balanced"}</strong><small>days needing attention</small></article>
      </div>

      <div className={styles.dayLoads}>
        {days.map((day, index) => {
          const load = workload.days[index];
          const busyMinutes = (load?.fixedMinutes ?? 0) + (load?.plannedMinutes ?? 0);
          const percent = Math.min(100, Math.round((busyMinutes / Math.max(1, dailyCapacityMinutes)) * 100));
          return (
            <button type="button" className={styles.dayLoad} data-load={load?.load ?? "light"} data-today={isSameLocalDay(day, now)} key={day.toISOString()} onClick={() => onSelectDate(day)}>
              <div className={styles.dayTop}><div><span>{day.toLocaleDateString("en", { weekday: "short" })}</span><strong>{day.toLocaleDateString("en", { month: "short", day: "numeric" })}</strong></div><em>{load?.load ?? "light"}</em></div>
              <div className={styles.loadBar} aria-hidden="true"><span style={{ width: `${percent}%` }} /></div>
              <div className={styles.metrics}>
                <span><strong>{hoursLabel(load?.fixedMinutes ?? 0)}</strong> fixed</span>
                <span><strong>{hoursLabel(load?.plannedMinutes ?? 0)}</strong> work</span>
                <span><strong>{load?.dueTasks ?? 0}</strong> due</span>
                <span><strong>{Math.max(0, Math.round((dailyCapacityMinutes - busyMinutes) / 60))}h</strong> capacity</span>
              </div>
            </button>
          );
        })}
      </div>

      <p className={styles.note}>Workload is a planning signal, not a score. Fixed commitments, planned work, and nearby deadlines raise pressure so LifeOS can move flexible work before a day becomes unrealistic.</p>
    </section>
  );
}
