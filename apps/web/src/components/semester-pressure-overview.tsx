"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { AlertTriangle, CalendarRange, Clock3, Flag } from "lucide-react";
import { useEffect, useState } from "react";
import {
  ACADEMIC_WORKSPACE_CHANGED_EVENT,
  loadAcademicWorkspace,
  type AcademicWorkspace,
} from "@/lib/academics/academic-workspace";
import { createSemesterPressureSummary } from "@/lib/academics/semester-pressure";
import styles from "./semester-pressure-overview.module.css";

function initialWorkspace(): AcademicWorkspace {
  if (typeof window === "undefined") return { version: 1, courses: [], work: [] };
  return loadAcademicWorkspace(profileLocalStorage());
}

function hours(minutes: number): string {
  const value = minutes / 60;
  return `${value.toFixed(value % 1 === 0 ? 0 : 1)}h`;
}

function weekLabel(start: string, index: number): string {
  const date = new Date(start);
  return `${index === 0 ? "This week" : `Week ${index + 1}`} · ${date.toLocaleDateString("en", { month: "short", day: "numeric" })}`;
}

export function SemesterPressureOverview() {
  const [workspace, setWorkspace] = useState<AcademicWorkspace>(initialWorkspace);

  useEffect(() => {
    const refresh = () => setWorkspace(loadAcademicWorkspace(profileLocalStorage()));
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<AcademicWorkspace>).detail;
      setWorkspace(detail ?? loadAcademicWorkspace(profileLocalStorage()));
    };
    window.addEventListener(ACADEMIC_WORKSPACE_CHANGED_EVENT, changed);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(ACADEMIC_WORKSPACE_CHANGED_EVENT, changed);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  if (workspace.courses.length === 0) return null;
  const summary = createSemesterPressureSummary(workspace.courses, workspace.work);

  return (
    <section className={styles.root} aria-labelledby="semester-pressure-title">
      <header className={styles.header}>
        <div>
          <p>Semester horizon</p>
          <h2 id="semester-pressure-title">What is coming</h2>
          <span>Four weeks of academic pressure from the deadlines and effort estimates already in LifeOS.</span>
        </div>
        <CalendarRange aria-hidden="true" size={22} />
      </header>

      {summary.startNow && summary.startNowReason && (
        <div className={styles.startNow} role="status">
          <AlertTriangle aria-hidden="true" size={17} />
          <div>
            <strong>Start earlier</strong>
            <span>{summary.startNowReason}</span>
          </div>
        </div>
      )}

      <div className={styles.summary}>
        <div><strong>{summary.openItems}</strong><span>open</span></div>
        <div><strong>{hours(summary.totalMinutes)}</strong><span>estimated</span></div>
        <div><strong>{summary.majorItems}</strong><span>exams + projects</span></div>
        <div><strong>{summary.busiestWeekIndex === null ? "—" : `W${summary.busiestWeekIndex + 1}`}</strong><span>busiest week</span></div>
      </div>

      <div className={styles.weeks}>
        {summary.weeks.map((week) => (
          <article className={styles.week} data-pressure={week.pressure} key={week.start}>
            <div className={styles.weekTop}>
              <div>
                <strong>{weekLabel(week.start, week.index)}</strong>
                <span>{week.pressure}</span>
              </div>
              <b>{hours(week.totalMinutes)}</b>
            </div>
            <div className={styles.meter} aria-hidden="true">
              <i style={{ "--load": Math.min(1, week.totalMinutes / 900) } as React.CSSProperties} />
            </div>
            {week.items.length === 0 ? (
              <p className={styles.empty}>No known academic deadlines.</p>
            ) : (
              <div className={styles.items}>
                {week.items.slice(0, 4).map((item) => (
                  <div className={styles.item} key={item.id}>
                    <span className={styles.kind} data-major={item.kind === "exam" || item.kind === "project"}>
                      {item.kind === "exam" || item.kind === "project" ? <Flag aria-hidden="true" size={12} /> : <Clock3 aria-hidden="true" size={12} />}
                      {item.kind}
                    </span>
                    <div>
                      <strong>{item.courseCode} · {item.title}</strong>
                      <span>{hours(item.estimatedMinutes)} · {new Date(item.due).toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" })}</span>
                    </div>
                  </div>
                ))}
                {week.items.length > 4 && <small>+{week.items.length - 4} more</small>}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
