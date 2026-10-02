"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { CalendarPlus, Check, ChevronDown, CirclePlus, GraduationCap, MapPin, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  loadAcademicWorkspace,
  removeCourseWorkItem,
  saveAcademicWorkspace,
  upsertCourseWorkItem,
  type AcademicWorkspace,
} from "@/lib/academics/academic-workspace";
import { summarizeCourseGrade, syllabusToWorkItems, type SyllabusMilestone } from "@/lib/academics/academic-record";
import {
  summarizeCourseLoad,
  type CourseWorkItem,
  type CourseWorkKind,
} from "@/lib/academics/course-model";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { DEFAULT_PREFERENCES, loadPreferences } from "@/lib/preferences/preferences";
import styles from "./academic-overview.module.css";

const WORK_KINDS: CourseWorkKind[] = ["assignment", "exam", "project", "reading", "lab", "study"];
const ACADEMIC_VIEW_REFERENCE_TIME = Date.now();

function initialWorkspace(): AcademicWorkspace {
  if (typeof window === "undefined") return { version: 1, courses: [], work: [] };
  return loadAcademicWorkspace(profileLocalStorage());
}

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = minutes / 60;
  return `${hours.toFixed(hours % 1 === 0 ? 0 : 1)}h`;
}

function formatDeadline(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "No date";
  return date.toLocaleString("en", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function taskPriority(priority: CourseWorkItem["priority"]): "low" | "normal" | "high" {
  if (priority === "low") return "low";
  if (priority === "high" || priority === "critical") return "high";
  return "normal";
}

function gradeLabel(weighted?: number, points?: number): string | null {
  const value = weighted ?? points;
  return value === undefined ? null : `${value.toFixed(value % 1 === 0 ? 0 : 1)}%`;
}

export function AcademicOverview() {
  const [workspace, setWorkspace] = useState<AcademicWorkspace>(initialWorkspace);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [courseId, setCourseId] = useState(() => workspace.courses[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<CourseWorkKind>("assignment");
  const [due, setDue] = useState("");
  const [minutes, setMinutes] = useState("60");
  const [priority, setPriority] = useState<CourseWorkItem["priority"]>("medium");
  const [preferences] = useState(() =>
    typeof window === "undefined" ? DEFAULT_PREFERENCES : loadPreferences(profileLocalStorage()));
  const store = useLifeOSStore();

  const openWork = useMemo(() => [...workspace.work]
    .filter((item) => !item.completed)
    .sort((a, b) => new Date(a.due).getTime() - new Date(b.due).getTime()), [workspace.work]);
  const remainingMinutes = openWork.reduce((sum, item) => sum + Math.max(0, item.estimatedMinutes), 0);
  const urgentMinutes = workspace.courses.reduce(
    (sum, course) => sum + summarizeCourseLoad(course.id, workspace.work).urgentMinutes,
    0,
  );
  const upcomingSyllabus = useMemo(() => [...(workspace.syllabus ?? [])]
    .filter((item) => Date.parse(item.at) >= ACADEMIC_VIEW_REFERENCE_TIME - 12 * 60 * 60 * 1000)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(0, 8), [workspace.syllabus]);

  function persist(next: AcademicWorkspace) {
    const saved = saveAcademicWorkspace(profileLocalStorage(), next);
    setWorkspace(saved);
    return saved;
  }

  async function addWork() {
    const cleanTitle = title.trim();
    const parsedMinutes = Number(minutes);
    if (!courseId || !cleanTitle || !due || !Number.isFinite(parsedMinutes) || parsedMinutes <= 0) {
      setMessage("Choose a course and add a title, deadline, and realistic time estimate.");
      return;
    }

    const course = workspace.courses.find((item) => item.id === courseId);
    if (!course) return;
    const dueDate = new Date(due);
    if (!Number.isFinite(dueDate.getTime())) {
      setMessage("That deadline could not be read.");
      return;
    }

    setPending(true);
    setMessage(null);
    try {
      const proposal = await store.proposeTask({
        title: `${course.code}: ${cleanTitle}`,
        due: dueDate.toISOString(),
        estimatedMinutes: Math.round(parsedMinutes),
        priority: taskPriority(priority),
        schedulingType: "flexible",
        notes: `Academic course: ${course.code} · ${course.institution}\nWork type: ${kind}`,
      }, "capture", dueDate, preferences);
      const applied = await store.applyLifeChangeProposal(proposal.id);
      const lifeosTaskId = applied.entityIds[0];
      const item: CourseWorkItem = {
        id: crypto.randomUUID(),
        courseId,
        title: cleanTitle,
        kind,
        due: dueDate.toISOString(),
        estimatedMinutes: Math.round(parsedMinutes),
        priority,
        completed: false,
        lifeosTaskId,
      };
      persist(upsertCourseWorkItem(workspace, item));
      await store.refresh();
      setTitle("");
      setDue("");
      setMinutes("60");
      setKind("assignment");
      setPriority("medium");
      setAdding(false);
      setMessage("Added to the course and to LifeOS planning.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not add this course work yet.");
    } finally {
      setPending(false);
    }
  }

  async function addSyllabusMilestone(milestone: SyllabusMilestone) {
    const [plannedItem] = syllabusToWorkItems([milestone], milestone.kind === "exam" ? 120 : 60);
    if (!plannedItem || workspace.work.some((item) => item.id === plannedItem.id)) return;
    const course = workspace.courses.find((item) => item.id === milestone.courseId);
    if (!course) return;
    const dueDate = new Date(plannedItem.due);
    if (!Number.isFinite(dueDate.getTime())) return;

    setPending(true);
    setMessage(null);
    try {
      const proposal = await store.proposeTask({
        title: `${course.code}: ${plannedItem.title}`,
        due: dueDate.toISOString(),
        estimatedMinutes: plannedItem.estimatedMinutes,
        priority: taskPriority(plannedItem.priority),
        schedulingType: "flexible",
        notes: `Academic course: ${course.code} · ${course.institution}\nImported from syllabus · ${milestone.kind}`,
      }, "capture", dueDate, preferences);
      const applied = await store.applyLifeChangeProposal(proposal.id);
      persist(upsertCourseWorkItem(workspace, { ...plannedItem, lifeosTaskId: applied.entityIds[0] }));
      await store.refresh();
      setMessage(`${plannedItem.title} is now in LifeOS planning.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not add that syllabus item yet.");
    } finally {
      setPending(false);
    }
  }

  async function toggleWork(item: CourseWorkItem) {
    setPending(true);
    setMessage(null);
    try {
      if (item.lifeosTaskId) await store.toggleTask(item.lifeosTaskId);
      persist(upsertCourseWorkItem(workspace, { ...item, completed: !item.completed }));
      await store.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not update this work item.");
    } finally {
      setPending(false);
    }
  }

  async function deleteWork(item: CourseWorkItem) {
    setPending(true);
    setMessage(null);
    try {
      if (item.lifeosTaskId && store.data.tasks.some((task) => task.id === item.lifeosTaskId)) {
        await store.deleteTask(item.lifeosTaskId);
      }
      persist(removeCourseWorkItem(workspace, item.id));
      await store.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not remove this work item.");
    } finally {
      setPending(false);
    }
  }

  if (workspace.courses.length === 0) return null;

  return (
    <section className={styles.root} aria-labelledby="academic-overview-title">
      <header className={styles.header}>
        <div>
          <p>Academics</p>
          <h2 id="academic-overview-title">Courses & workload</h2>
          <span>Course work added here becomes a normal flexible LifeOS task, so deadlines and estimated effort can affect planning.</span>
        </div>
        <button type="button" className={styles.addButton} onClick={() => setAdding((value) => !value)}>
          {adding ? <X aria-hidden="true" size={16} /> : <CirclePlus aria-hidden="true" size={16} />}
          {adding ? "Close" : "Add work"}
        </button>
      </header>

      <div className={styles.summary}>
        <div><strong>{workspace.courses.length}</strong><span>courses</span></div>
        <div><strong>{openWork.length}</strong><span>open items</span></div>
        <div><strong>{formatMinutes(remainingMinutes)}</strong><span>remaining work</span></div>
        <div data-urgent={urgentMinutes > 0}><strong>{formatMinutes(urgentMinutes)}</strong><span>due within 72h</span></div>
      </div>

      {adding && (
        <div className={styles.form}>
          <label>
            <span>Course</span>
            <div className={styles.selectWrap}>
              <select value={courseId} onChange={(event) => setCourseId(event.target.value)} disabled={pending}>
                {workspace.courses.map((course) => <option value={course.id} key={course.id}>{course.code} · {course.institution}</option>)}
              </select>
              <ChevronDown aria-hidden="true" size={15} />
            </div>
          </label>
          <label className={styles.titleField}>
            <span>What is due?</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Homework 3, exam review, project milestone…" disabled={pending} />
          </label>
          <label>
            <span>Type</span>
            <select value={kind} onChange={(event) => setKind(event.target.value as CourseWorkKind)} disabled={pending}>
              {WORK_KINDS.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label>
            <span>Deadline</span>
            <input type="datetime-local" value={due} onChange={(event) => setDue(event.target.value)} disabled={pending} />
          </label>
          <label>
            <span>Estimated minutes</span>
            <input type="number" min="5" step="5" value={minutes} onChange={(event) => setMinutes(event.target.value)} disabled={pending} />
          </label>
          <label>
            <span>Priority</span>
            <select value={priority} onChange={(event) => setPriority(event.target.value as CourseWorkItem["priority"])} disabled={pending}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </label>
          <button type="button" className={styles.saveButton} onClick={() => void addWork()} disabled={pending}>
            {pending ? "Adding…" : "Add to LifeOS"}
          </button>
        </div>
      )}

      {message && <p className={styles.message}>{message}</p>}

      <div className={styles.courseGrid}>
        {workspace.courses.map((course) => {
          const load = summarizeCourseLoad(course.id, workspace.work);
          const next = load.nextDeadline ? formatDeadline(load.nextDeadline) : "No open deadline";
          const section = (workspace.sections ?? []).find((item) => item.courseId === course.id);
          const grade = summarizeCourseGrade(course.id, workspace.grades ?? []);
          const gradeText = gradeLabel(grade.weightedPercent, grade.pointsPercent);
          return (
            <article className={styles.course} key={course.id}>
              <div className={styles.courseTop}>
                <div>
                  <strong>{course.code}</strong>
                  <span>{course.institution}</span>
                </div>
                <em>{course.asynchronous ? "Async" : `${course.meetings.length} meeting${course.meetings.length === 1 ? "" : "s"}`}</em>
              </div>
              <h3>{course.title}</h3>
              <p>{section?.professor ?? course.professor ?? course.term}</p>
              {(section?.sectionCode || section?.location || gradeText) && (
                <div className={styles.courseMeta}>
                  {section?.sectionCode && <span><GraduationCap aria-hidden="true" size={12} />{section.sectionCode}</span>}
                  {section?.location && <span><MapPin aria-hidden="true" size={12} />{section.location}</span>}
                  {gradeText && <strong>{gradeText}<small>{grade.gradedItems} graded</small></strong>}
                </div>
              )}
              <div className={styles.courseLoad}>
                <span><strong>{formatMinutes(load.remainingMinutes)}</strong> remaining</span>
                <span data-urgent={load.urgentMinutes > 0}><strong>{formatMinutes(load.urgentMinutes)}</strong> urgent</span>
              </div>
              <small>Next: {next}</small>
            </article>
          );
        })}
      </div>

      {upcomingSyllabus.length > 0 && (
        <div className={styles.syllabusList}>
          <div className={styles.workHeading}>
            <h3>Upcoming syllabus</h3>
            <span>{upcomingSyllabus.length} upcoming</span>
          </div>
          {upcomingSyllabus.map((milestone) => {
            const course = workspace.courses.find((item) => item.id === milestone.courseId);
            const workId = `syllabus:${milestone.id}`;
            const inPlan = workspace.work.some((item) => item.id === workId);
            return (
              <div className={styles.syllabusItem} key={milestone.id}>
                <span className={styles.syllabusIcon}><CalendarPlus aria-hidden="true" size={16} /></span>
                <div>
                  <strong>{milestone.title}</strong>
                  <span>{course?.code ?? "Course"} · {milestone.kind} · {formatDeadline(milestone.at)}</span>
                </div>
                {milestone.kind !== "other" && (
                  <button type="button" disabled={pending || inPlan} onClick={() => void addSyllabusMilestone(milestone)}>
                    {inPlan ? "In plan" : "Add to plan"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className={styles.workList}>
        <div className={styles.workHeading}>
          <h3>Academic work</h3>
          <span>{openWork.length} open</span>
        </div>
        {workspace.work.length === 0 ? (
          <p className={styles.empty}>No assignments or exams added yet. Add work when you know the deadline and how much time it deserves.</p>
        ) : [...workspace.work]
          .sort((a, b) => Number(a.completed) - Number(b.completed) || new Date(a.due).getTime() - new Date(b.due).getTime())
          .map((item) => {
            const course = workspace.courses.find((candidate) => candidate.id === item.courseId);
            return (
              <div className={styles.workItem} data-completed={item.completed} key={item.id}>
                <button type="button" className={styles.check} onClick={() => void toggleWork(item)} disabled={pending} aria-label={item.completed ? `Reopen ${item.title}` : `Complete ${item.title}`}>
                  {item.completed && <Check aria-hidden="true" size={14} strokeWidth={3} />}
                </button>
                <div className={styles.workCopy}>
                  <strong>{item.title}</strong>
                  <span>{course?.code ?? "Course"} · {item.kind} · {formatMinutes(item.estimatedMinutes)} · due {formatDeadline(item.due)}</span>
                </div>
                <button type="button" className={styles.delete} onClick={() => void deleteWork(item)} disabled={pending} aria-label={`Delete ${item.title}`}>
                  <Trash2 aria-hidden="true" size={15} />
                </button>
              </div>
            );
          })}
      </div>
    </section>
  );
}
