"use client";
import { Plus, RotateCcw, Undo2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  hasTrackerLog,
  isDailyTarget,
  recurringDueState,
  targetProgress,
  trackerDayKey as dayKey,
  trackerNeedsAttention as isAttention,
  type Tracker,
  type TrackerType,
} from "@/lib/trackers/tracker-model";
import {
  AddTrackerDialog,
  OutlookCalendarDialog,
} from "@/components/tracker-dashboard-controls";
import { useTrackerOutlook } from "@/lib/trackers/use-tracker-outlook";
import { useTrackerDashboardState } from "@/lib/trackers/use-tracker-dashboard-state";
import { TrackerStudyPanel } from "@/components/tracker-study-panel";
import { TrackerGroups, TrackerSetupView } from "@/components/tracker-dashboard-sections";

interface TrackerDashboardV2Props {
  embedded?: boolean;
  showStudyPanel?: boolean;
  compact?: boolean;
}

export function TrackerDashboardV2({ embedded = false, showStudyPanel = true, compact = false }: TrackerDashboardV2Props = {}) {
  const trackerState = useTrackerDashboardState();
  const {
    state,
    studyState,
    schedule,
    selectedCourseId,
    setSelectedCourseId,
    ready,
    starterIds,
    undo,
    today,
    commitTrackers,
    setTodayValue,
    markDone,
    changeStudy,
    resetToday,
    undoLastChange,
    toggleStarter,
    finishSetup,
  } = trackerState;
  const [filter, setFilter] = useState("Today");
  const [addOpen, setAddOpen] = useState(false);
  const dialogOpener = useRef<HTMLElement | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Life");
  const [type, setType] = useState<TrackerType>("done");
  const [unit, setUnit] = useState("");
  const [goal, setGoal] = useState(1);
  const [intervalDays, setIntervalDays] = useState(7);
  function rememberDialogOpener() {
    dialogOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  function restoreDialogFocus() {
    window.requestAnimationFrame(() => {
      if (dialogOpener.current?.isConnected) dialogOpener.current.focus({ preventScroll: true });
    });
  }
  function openAddTracker() { rememberDialogOpener(); setAddOpen(true); }
  function closeAddTracker() { setAddOpen(false); restoreDialogFocus(); }
  function openOutlookDialog() { rememberDialogOpener(); setOutlookOpen(true); }
  function closeOutlookDialog() { setOutlookOpen(false); restoreDialogFocus(); }

  const trackerOutlook = useTrackerOutlook(ready);
  const {
    outlook,
    calendars: outlookCalendars,
    selectedCalendarIds,
    events: outlookEvents,
    open: outlookOpen,
    loading: outlookLoading,
    error: outlookError,
    setOpen: setOutlookOpen,
    refreshCalendars: loadOutlookCalendars,
    toggleCalendar,
    disconnect: handleDisconnect,
  } = trackerOutlook;

  const categories = useMemo(() => Array.from(new Set(state.trackers.map((tracker) => tracker.category))), [state.trackers]);
  const dueById = useMemo(() => new Map(state.trackers
    .filter((tracker) => tracker.type === "lastDone")
    .map((tracker) => [tracker.id, recurringDueState(tracker, new Date(`${today}T12:00:00`))])), [state.trackers, today]);
  const attentionCount = useMemo(() => state.trackers.filter((tracker) => isAttention(tracker, today)).length, [state.trackers, today]);
  const overdueCount = useMemo(() => [...dueById.values()].filter((due) => due.kind === "overdue").length, [dueById]);
  const dailyTrackers = useMemo(() => state.trackers.filter(isDailyTarget), [state.trackers]);
  const completedDaily = useMemo(() => dailyTrackers.filter((tracker) => targetProgress(tracker, today) >= 1).length, [dailyTrackers, today]);
  const recentDays = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${today}T12:00:00`);
    date.setDate(date.getDate() - (6 - index));
    return {
      key: dayKey(date),
      label: date.toLocaleDateString(undefined, { weekday: "narrow" }),
    };
  }), [today]);
  const studyToday = studyState[today] ?? {};
  const studyTotal = Object.values(studyToday).reduce((sum, value) => sum + value, 0);
  const showStudy = showStudyPanel && (filter === "All" || filter === "School");

  const visible = useMemo(() => {
    if (filter === "Today") return state.trackers.filter((tracker) => tracker.type !== "lastDone" || dueById.get(tracker.id)?.kind !== "not-due" || hasTrackerLog(tracker, today));
    if (filter === "All") return state.trackers;
    if (filter === "Needs attention") return state.trackers.filter((tracker) => isAttention(tracker, today));
    if (filter === "Overdue") return state.trackers.filter((tracker) => tracker.type === "lastDone" && dueById.get(tracker.id)?.kind === "overdue");
    return state.trackers.filter((tracker) => tracker.category === filter);
  }, [dueById, filter, state.trackers, today]);

  const grouped = useMemo(() => {
    const map = new Map<string, Tracker[]>();
    visible.forEach((tracker) => map.set(tracker.category, [...(map.get(tracker.category) ?? []), tracker]));
    return Array.from(map.entries());
  }, [visible]);

  function addTracker() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const baseId = `custom-${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "tracker"}`;
    const existingIds = new Set(state.trackers.map((item) => item.id));
    let trackerId = baseId;
    let suffix = 2;
    while (existingIds.has(trackerId)) {
      trackerId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    const tracker: Tracker = {
      id: trackerId,
      name: trimmed,
      category: category.trim() || "Life",
      type,
      logs: {},
      custom: true,
      createdAt: today,
      ...(type === "number" || type === "time" ? { unit: unit.trim() || (type === "time" ? "hr" : "x"), goal: Math.max(0, goal) } : {}),
      ...(type === "lastDone" ? { intervalDays: Math.max(1, Math.round(intervalDays)) } : {}),
    };
    commitTrackers(`${tracker.name} added`, (current) => ({ ...current, trackers: [...current.trackers, tracker] }));
    setName("");
    setType("done");
    setUnit("");
    setGoal(1);
    setIntervalDays(7);
    closeAddTracker();
  }

  const dateLabel = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date());

  if (!ready || !state.setupComplete) {
    return (
      <TrackerSetupView
        ready={ready}
        embedded={embedded}
        compact={compact}
        starterIds={starterIds}
        onToggleStarter={toggleStarter}
        onFinishSetup={finishSetup}
      />
    );
  }

  const Root = embedded ? "section" : "main";
  return (
    <Root className={`tracker-app${embedded ? " tracker-app--embedded" : ""}${compact ? " tracker-app--compact" : ""}`} aria-label={embedded ? "Track" : undefined}>
      {!embedded && <header className="tracker-topbar">
        <div className="tracker-brand"><span className="tracker-brand-mark" aria-hidden="true">L</span><span>LifeOS</span><span className="tracker-page-name">Trackers</span></div>
        <button className="tracker-add-button" type="button" onClick={openAddTracker}><Plus size={16} aria-hidden="true" /><span>Add tracker</span></button>
      </header>}

      <div className="tracker-page">
        <section className="tracker-heading">
          <div><h1>{compact ? "Daily check-in" : "Track"}</h1><p>{dateLabel} · {completedDaily} of {dailyTrackers.length} daily items complete</p></div>
          <div className="tracker-heading-meta">
            {!compact && overdueCount > 0 && <span className="tracker-overdue-count"><strong>{overdueCount}</strong> overdue</span>}
            <button className="tracker-reset" type="button" aria-label="Reset today" onClick={resetToday}><RotateCcw size={14} aria-hidden="true" /><span>Reset today</span></button>
            {embedded && <button className="tracker-add-button" type="button" aria-label="Add tracker" onClick={openAddTracker}><Plus size={16} aria-hidden="true" /><span>Add tracker</span></button>}
          </div>
        </section>

        <nav className="tracker-filters" aria-label="Tracker filters">
          {(compact ? ["Today", "All", ...categories] : ["Today", "Needs attention", "Overdue", "All", ...categories]).map((item) => (
            <button key={item} type="button" data-active={filter === item} onClick={() => setFilter(item)}>{item}{item === "Needs attention" && attentionCount > 0 && <span>{attentionCount}</span>}{item === "Overdue" && overdueCount > 0 && <span>{overdueCount}</span>}</button>
          ))}
        </nav>

        {showStudy && (
          <TrackerStudyPanel
            outlook={outlook}
            selectedCalendarIds={selectedCalendarIds}
            outlookError={outlookError}
            outlookEvents={outlookEvents}
            schedule={schedule}
            selectedCourseId={selectedCourseId}
            studyToday={studyToday}
            studyTotal={studyTotal}
            weekday={new Date().getDay()}
            onOpenOutlook={openOutlookDialog}
            onSelectedCourseId={setSelectedCourseId}
            onChangeStudy={changeStudy}
          />
        )}

        <TrackerGroups
          grouped={grouped}
          today={today}
          recentDays={recentDays}
          compact={compact}
          onSetTodayValue={setTodayValue}
          onMarkDone={markDone}
          onRemove={(tracker) => commitTrackers(`${tracker.name} removed`, (current) => ({
            ...current,
            trackers: current.trackers.filter((item) => item.id !== tracker.id),
          }))}
        />

      </div>

      {undo && <div className="tracker-undo" role="status"><span>{undo.label}</span><button type="button" onClick={undoLastChange}><Undo2 size={15} aria-hidden="true" /> Undo</button></div>}

      {addOpen && (
        <AddTrackerDialog
          name={name}
          category={category}
          type={type}
          unit={unit}
          goal={goal}
          intervalDays={intervalDays}
          onNameChange={setName}
          onCategoryChange={setCategory}
          onTypeChange={setType}
          onUnitChange={setUnit}
          onGoalChange={setGoal}
          onIntervalDaysChange={setIntervalDays}
          onClose={closeAddTracker}
          onAdd={addTracker}
        />
      )}

      {outlookOpen && (
        <OutlookCalendarDialog
          outlook={outlook}
          calendars={outlookCalendars}
          selectedCalendarIds={selectedCalendarIds}
          loading={outlookLoading}
          error={outlookError}
          onClose={closeOutlookDialog}
          onRefresh={() => void loadOutlookCalendars()}
          onToggleCalendar={toggleCalendar}
          onDisconnect={handleDisconnect}
        />
      )}
    </Root>
  );
}

