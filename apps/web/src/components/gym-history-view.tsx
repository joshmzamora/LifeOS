"use client";

import { ChevronDown, History, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import {
  allGymExercises,
  completedSetCount,
  formatGymDate,
  formatWorkoutDuration,
  isCardioWorkoutExercise,
  workoutDurationMinutes,
  workoutVolume,
  type GymState,
  type GymUnit,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import { cardioDurationLabel, cardioMinutesInputValue, cardioSecondsFromMinutes, numberFromInput, setType } from "@/lib/gym/gym-surface-helpers";
import { HoldMenuSheet, useHold, type MenuPoint } from "@/components/hold-menu";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { useLocalDay } from "@/lib/dates/use-local-day";

const VIRTUAL_INITIAL_RECT = { width: 420, height: 640 };
// Collapsed date, title and set summary at the default phone text size.
// The virtualizer measures expanded cards and wrapped names separately.
const estimateGymHistoryRowSize = () => 91;

interface GymHistoryViewProps {
  state: GymState;
  expandedHistoryId: string | null;
  onExpandedHistoryId(id: string | null): void;
  onRepeatWorkout(workout: GymWorkoutLog): void;
  onDeleteHistory(id: string): void;
  onUpdateHistory(workout: GymWorkoutLog): void;
  deletedWorkout: GymWorkoutLog | null;
  onRestoreDeleted(): void;
  onExportGymBackup(): void;
  onImportGymBackup(file: File): Promise<void>;
  finishedWorkoutId: string | null;
  onUndoFinish(): void;
}

// History edits are local to one expanded workout. Keep summaries for every
// other workout out of that input's render path.
const GymHistorySummary = memo(function GymHistorySummary({ workout, unit, expanded, hasDraft, onExpandedHistoryId, onEdit, onHold, currentYear }: {
  workout: GymWorkoutLog;
  unit: GymUnit;
  expanded: boolean;
  hasDraft: boolean;
  onExpandedHistoryId(id: string | null): void;
  onEdit(workout: GymWorkoutLog): void;
  onHold(workout: GymWorkoutLog, at?: MenuPoint): void;
  currentYear: number;
}) {
  const hold = useHold();
  const date = formatGymDate(workout.endedAt, currentYear);
  const sets = completedSetCount(workout);
  return <div className="gym-history-card-top">
    <button type="button" className={styles.historySummary} aria-expanded={expanded} {...hold((at) => onHold(workout, at))} onClick={() => onExpandedHistoryId(expanded ? null : workout.id)}>
      <span><small>{date}{hasDraft ? " · Unsaved edits" : ""}</small><strong>{workout.name}</strong><em>{sets} {sets === 1 ? "set" : "sets"} · {formatWorkoutDuration(workoutDurationMinutes(workout))} · {Math.round(workoutVolume(workout)).toLocaleString()} {unit}</em></span>
      <ChevronDown size={18} data-open={expanded} aria-hidden="true" />
    </button>
    <button type="button" className="gym-history-quick-edit" aria-label={`Edit ${workout.name} on ${date}`}
      onClick={() => onEdit(workout)}><Pencil size={18} aria-hidden="true" /><span>Edit</span></button>
  </div>;
});

function workoutSearchText(workout: GymWorkoutLog, currentYear: number): string {
  return [
    workout.name, workout.notes, workout.startedAt, workout.endedAt,
    formatGymDate(workout.endedAt, currentYear),
    ...workout.exercises.flatMap(exercise => [exercise.name, exercise.notes]),
  ].join(" ").toLocaleLowerCase();
}

export function GymHistoryView({
  state,
  expandedHistoryId,
  onExpandedHistoryId,
  onRepeatWorkout,
  onDeleteHistory,
  onUpdateHistory,
  deletedWorkout,
  onRestoreDeleted,
  onExportGymBackup,
  onImportGymBackup,
  finishedWorkoutId,
  onUndoFinish,
}: GymHistoryViewProps) {
  const currentYear = Number(useLocalDay().slice(0, 4));
  const [searchQuery, setSearchQuery] = useState("");
  const [editing, setEditing] = useState<GymWorkoutLog | null>(null);
  const searchTerms = useMemo(() => searchQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean), [searchQuery]);
  // Build the index only while searching. Formatting dates and joining
  // exercise notes again per keystroke is expensive on a long history.
  const searching = searchTerms.length > 0;
  const searchText = useMemo(() => searching
    ? state.history.map(workout => workoutSearchText(workout, currentYear))
    : null, [searching, currentYear, state.history]);
  const { visibleHistory, matchCount } = useMemo(() => {
    if (!searchText) return { visibleHistory: state.history, matchCount: state.history.length };
    let matches = 0;
    const visible = state.history.filter((workout, index) => {
      const matched = searchTerms.every(term => searchText[index].includes(term));
      if (matched) matches++;
      // Keep a draft accessible without counting it as a match.
      return matched || editing?.id === workout.id;
    });
    return { visibleHistory: visible, matchCount: matches };
  }, [editing?.id, searchText, searchTerms, state.history]);
  const historyListRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef(visibleHistory);
  historyRef.current = visibleHistory;
  const previousWorkoutIds = useRef<string[]>([]);
  const previousColumns = useRef(1);
  const previousScrollMargin = useRef(0);
  const marginInitialized = useRef(false);
  const scrollAnchor = useRef<{ id: string; index: number; offset: number } | null>(null);
  const previousQuery = useRef(searchQuery);
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const scrollMarginRef = useRef(scrollMargin);
  scrollMarginRef.current = scrollMargin;
  const [lanes, setLanes] = useState(1);
  const [focusedHistoryId, setFocusedHistoryId] = useState<string | null>(null);
  const [keyboardTarget, setKeyboardTarget] = useState<{ id: string; reverse: boolean } | null>(null);
  // A virtual row contains one card on phones/tablets or two side-by-side
  // cards on desktop. Measuring their wrapper preserves chronological order.
  const columns = lanes;
  const rowCount = Math.ceil(visibleHistory.length / columns);
  const pinnedIndexes = useMemo(() => [...new Set([expandedHistoryId, editing?.id, focusedHistoryId, keyboardTarget?.id]
    .filter((id): id is string => Boolean(id))
    .map(id => visibleHistory.findIndex(workout => workout.id === id))
    .filter(index => index >= 0)
    .map(index => Math.floor(index / columns)))],
    [columns, editing?.id, expandedHistoryId, focusedHistoryId, keyboardTarget, visibleHistory]);
  const rangeExtractor = useCallback((range: Parameters<typeof defaultRangeExtractor>[0]) =>
    [...new Set([...defaultRangeExtractor(range), ...pinnedIndexes])].sort((a, b) => a - b), [pinnedIndexes]);
  // Stable option callbacks retain TanStack's measured-size/position cache
  // through focus and inline editor updates; item-order changes still rekey it.
  const getScrollElement = useCallback(() => scrollElement, [scrollElement]);
  const getItemKey = useCallback((index: number) => visibleHistory[index * columns]?.id ?? index,
    [columns, visibleHistory]);
  // TanStack Virtual owns mutable measurement/scroll state and must not be React-Compiler memoized.
  // eslint-disable-next-line react-hooks/incompatible-library
  const historyVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement,
    initialRect: VIRTUAL_INITIAL_RECT,
    estimateSize: estimateGymHistoryRowSize,
    overscan: 4,
    gap: columns === 2 ? 12 : 9,
    scrollMargin,
    getItemKey,
    rangeExtractor,
    directDomUpdates: true,
    directDomUpdatesMode: "transform",
  });
  const setHistoryListRef = useCallback((node: HTMLDivElement | null) => {
    historyListRef.current = node;
    if (scrollElement) historyVirtualizer.containerRef(node);
  }, [historyVirtualizer, scrollElement]);
  useLayoutEffect(() => {
    const element = historyListRef.current;
    if (!element) return;
    const scroller = element.closest<HTMLElement>(".gym-surface_mainScroll");
    if (!scroller) return;
    if (scroller !== scrollElement) setScrollElement(scroller);
    const update = () => setScrollMargin(element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop);
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    let previous = element.previousElementSibling as HTMLElement | null;
    while (previous) {
      observer?.observe(previous);
      previous = previous.previousElementSibling as HTMLElement | null;
    }
    window.addEventListener("resize", update, { passive: true });
    return () => { observer?.disconnect(); window.removeEventListener("resize", update); };
  }, [deletedWorkout, expandedHistoryId, finishedWorkoutId, scrollElement, searchTerms.length, visibleHistory.length]);
  useLayoutEffect(() => {
    if (!scrollElement) return;
    const captureAnchor = () => {
      const viewportStart = scrollElement.scrollTop;
      const viewportEnd = viewportStart + scrollElement.clientHeight;
      const listStart = scrollMarginRef.current;
      const listEnd = listStart + historyVirtualizer.getTotalSize();
      // Read the measurement for the viewport position directly. Virtual rows
      // may update after this scroll listener, especially in WebKit.
      const firstVisible = viewportEnd > listStart && viewportStart < listEnd
        ? historyVirtualizer.getVirtualItemForOffset(Math.max(viewportStart, listStart))
        : null;
      const workout = firstVisible ? historyRef.current[firstVisible.index * columns] : undefined;
      if (firstVisible && workout) scrollAnchor.current = {
        id: workout.id,
        index: firstVisible.index,
        offset: viewportStart - firstVisible.start,
      };
      else scrollAnchor.current = null;
    };
    scrollElement.addEventListener("scroll", captureAnchor, { passive: true });
    captureAnchor();
    return () => scrollElement.removeEventListener("scroll", captureAnchor);
  }, [columns, historyVirtualizer, scrollElement]);
  useLayoutEffect(() => {
    const previous = previousWorkoutIds.current;
    const queryChanged = previousQuery.current !== searchQuery;
    const orderChanged = previous.length !== visibleHistory.length || visibleHistory.some((workout, index) => workout.id !== previous[index]);
    const columnsChanged = previousColumns.current !== columns;
    const marginChanged = previousScrollMargin.current !== scrollMargin;
    const marginWasInitialized = marginInitialized.current;
    if (scrollElement) marginInitialized.current = true;
    if (queryChanged) scrollAnchor.current = null;
    if (!queryChanged && marginWasInitialized && previous.length && marginChanged && !orderChanged && !columnsChanged && scrollElement && scrollElement.scrollTop > 0) {
      scrollElement.scrollTop += scrollMargin - previousScrollMargin.current;
    }
    if (!queryChanged && previous.length && (scrollElement?.scrollTop ?? 0) > 0 && (orderChanged || columnsChanged) && scrollAnchor.current) {
      const anchor = scrollAnchor.current;
      const index = visibleHistory.findIndex(workout => workout.id === anchor.id);
      const targetIndex = index >= 0 ? Math.floor(index / columns) : Math.min(anchor.index, rowCount - 1);
      const offset = targetIndex >= 0 ? historyVirtualizer.getOffsetForIndex(targetIndex, "start")?.[0] : undefined;
      if (offset !== undefined) historyVirtualizer.scrollToOffset(Math.max(0, offset + anchor.offset));
    }
    previousColumns.current = columns;
    previousScrollMargin.current = scrollMargin;
    previousQuery.current = searchQuery;
    previousWorkoutIds.current = visibleHistory.map(workout => workout.id);
  }, [columns, historyVirtualizer, rowCount, scrollElement, scrollMargin, searchQuery, visibleHistory]);
  useLayoutEffect(() => {
    const media = typeof window.matchMedia === "function" ? window.matchMedia("(min-width: 900px)") : null;
    const update = () => setLanes(media?.matches ? 2 : 1);
    update();
    media?.addEventListener?.("change", update);
    return () => media?.removeEventListener?.("change", update);
  }, []);
  const shouldVirtualize = Boolean(scrollElement) || rowCount > 80;
  const virtualItems = shouldVirtualize
    ? historyVirtualizer.getVirtualItems()
    : Array.from({ length: rowCount }, (_, index) => ({ index, start: 0 }));
  const [editError, setEditError] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  // Keep partial values such as "2." on screen while a phone keyboard is open.
  // The history draft still stores numbers, so existing validation runs on save.
  const [numberDrafts, setNumberDrafts] = useState<Record<string, string>>({});
  const historyNumberInput = (
    key: string,
    value: number | null | undefined,
    label: string,
    mode: "decimal" | "numeric",
    onValueChange: (value: number | null) => void,
  ) => (
    <input
      aria-label={label}
      inputMode={mode}
      enterKeyHint="done"
      value={numberDrafts[key] ?? (value ?? "")}
      onFocus={(event) => {
        const text = event.currentTarget.value;
        setNumberDrafts((current) => ({ ...current, [key]: text }));
        event.currentTarget.select();
      }}
      onChange={(event) => {
        const text = event.currentTarget.value;
        setNumberDrafts((current) => ({ ...current, [key]: text }));
        onValueChange(numberFromInput(text));
      }}
      onBlur={() => setNumberDrafts((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      })}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
  const updateDraftSet = (exerciseId: string, setId: string, patch: Partial<GymWorkoutLog["exercises"][number]["sets"][number]>) => {
    setEditing((current) => current ? {
      ...current,
      exercises: current.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise, sets: exercise.sets.map((set) => set.id === setId ? { ...set, ...patch } : set),
      }),
    } : null);
  };
  const updateDraftCardio = (exerciseId: string, setId: string, patch: Partial<NonNullable<GymWorkoutLog["exercises"][number]["sets"][number]["cardio"]>>) => {
    setEditing((current) => current ? {
      ...current,
      exercises: current.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: exercise.sets.map((set) => set.id !== setId ? set : {
          ...set, cardio: { durationSeconds: null, distanceKm: null, ...set.cardio, ...patch },
        }),
      }),
    } : null);
  };

  // A skipped cardio set has no interval yet, so the exercise decides. One already saved as weight
  // and reps stays that way. Decided from the saved workout, so typing never swaps the fields.
  const editedWorkout = editing && state.history.find(({ id }) => id === editing.id);
  const cardioSetIds = useMemo(() => {
    const library = allGymExercises({ customExercises: state.customExercises });
    return new Set((editedWorkout?.exercises ?? []).flatMap((exercise) => {
      const cardio = isCardioWorkoutExercise(exercise, library.find(({ id }) => id === exercise.exerciseId));
      return exercise.sets.filter((set) => set.cardio || (cardio && !set.reps)).map(({ id }) => id);
    }));
  }, [editedWorkout, state.customExercises]);

  // Only the held workout is state here, so typing in another one never rerenders every summary.
  const [holding, setHolding] = useState<{ workout: GymWorkoutLog; at?: MenuPoint } | null>(null);
  const holdWorkout = useCallback((workout: GymWorkoutLog, at?: MenuPoint) => setHolding({ workout, at }), []);
  const held = holding?.workout;
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editing?.id ?? null;
  const beginEditing = useCallback((workout: GymWorkoutLog) => {
    if (editingIdRef.current !== workout.id) {
      setEditError(null);
      setNumberDrafts({});
      setEditing({ ...workout, exercises: workout.exercises.map((exercise) => ({
        ...exercise, sets: exercise.sets.map((set) => ({ ...set, cardio: set.cardio ? { ...set.cardio } : undefined })),
      })) });
    }
    onExpandedHistoryId(workout.id);
  }, [onExpandedHistoryId]);

  useLayoutEffect(() => {
    if (!keyboardTarget) return;
    const card = [...(historyListRef.current?.querySelectorAll<HTMLElement>("[data-workout-id]") ?? [])]
      .find(element => element.dataset.workoutId === keyboardTarget.id);
    if (!card) return;
    const controls = [...card.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])')];
    const target = keyboardTarget.reverse ? controls.at(-1) : controls[0];
    target?.focus();
    if (document.activeElement === target) requestAnimationFrame(() => setKeyboardTarget(null));
  }, [keyboardTarget, virtualItems]);

  return (
    <div className={styles.screen}>
      <div role="search" className="gym-history-search">
        <input className="lifeos-field" type="search" enterKeyHint="search" onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} aria-label="Search workout history"
          placeholder={state.history.length > 1 ? `Search ${state.history.length} workouts` : "Search workouts"} value={searchQuery}
          onChange={event => setSearchQuery(event.target.value)} />
        {searchQuery && <button type="button" className="lifeos-action"
          onClick={() => setSearchQuery("")}>Clear</button>}
        {searchTerms.length > 0 && <span role="status">
          {matchCount} found
        </span>}
      </div>
      {state.history.length === 0 && <div className={styles.emptyState}><History size={25} aria-hidden="true" /><strong>No workouts yet</strong></div>}
      {searchTerms.length > 0 && matchCount === 0 && !editing && <p role="status" className="lifeos-empty">No workouts match this search.</p>}
      {deletedWorkout && (
        <div className="gym-undo-finish" role="status"><span>Workout deleted</span><button type="button" onClick={onRestoreDeleted}>Undo delete</button></div>
      )}
      {finishedWorkoutId !== null && state.history.some((workout) => workout.id === finishedWorkoutId) && (
        <div className="gym-undo-finish" role="status"><span>Workout saved</span><button type="button" onClick={onUndoFinish}>Undo finish</button></div>
      )}
      <div ref={setHistoryListRef} className={styles.historyList} role="list" aria-label="Workout history" onFocusCapture={event => {
        const card = (event.target as HTMLElement).closest<HTMLElement>("[data-workout-id]");
        if (card?.dataset.workoutId) setFocusedHistoryId(card.dataset.workoutId);
      }} onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusedHistoryId(null);
      }} onKeyDown={event => {
        if (event.key !== "Tab") return;
        const card = (event.target as HTMLElement).closest<HTMLElement>("[data-history-index]");
        if (!card) return;
        const controls = [...card.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])')];
        const boundary = event.shiftKey ? controls[0] === event.target : controls.at(-1) === event.target;
        if (!boundary) return;
        const nextIndex = Number(card.dataset.historyIndex) + (event.shiftKey ? -1 : 1);
        if (nextIndex < 0 || nextIndex >= visibleHistory.length) return;
        event.preventDefault();
        const mountedCard = historyListRef.current?.querySelector<HTMLElement>(`[data-history-index="${nextIndex}"]`);
        if (mountedCard) {
          const nextControls = [...mountedCard.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])')];
          const next = event.shiftKey ? nextControls.at(-1) : nextControls[0];
          next?.focus();
          if (document.activeElement === next) {
            setKeyboardTarget(current => current === null ? current : null);
            return;
          }
        }
        setKeyboardTarget({ id: visibleHistory[nextIndex].id, reverse: event.shiftKey });
        historyVirtualizer.scrollToIndex(Math.floor(nextIndex / columns), { align: "auto" });
      }} style={shouldVirtualize ? { position: "relative", display: "block", height: historyVirtualizer.getTotalSize() } : undefined}>
        {virtualItems.map((virtualItem) => {
          return (
            <div key={visibleHistory[virtualItem.index * columns]?.id ?? virtualItem.index}
              ref={shouldVirtualize ? historyVirtualizer.measureElement : undefined}
              data-index={virtualItem.index}
              style={shouldVirtualize ? { position: "absolute", top: 0, left: 0, width: "100%",
                display: "grid", gridTemplateColumns: columns === 2 ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)", columnGap: 12 }
                : { display: "grid", gridTemplateColumns: columns === 2 ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)", columnGap: 12 }}>
              {visibleHistory.slice(virtualItem.index * columns, (virtualItem.index + 1) * columns).map((workout, cardIndex) => {
                const historyIndex = virtualItem.index * columns + cardIndex;
                const expanded = expandedHistoryId === workout.id;
                return <article role="listitem" aria-setsize={visibleHistory.length} aria-posinset={historyIndex + 1}
                  data-history-index={historyIndex} data-workout-id={workout.id} className={styles.historyCard} key={workout.id}>
              <GymHistorySummary workout={workout} unit={state.unit} expanded={expanded} hasDraft={editing?.id === workout.id} onExpandedHistoryId={onExpandedHistoryId} onEdit={beginEditing} onHold={holdWorkout} currentYear={currentYear} />
              {expanded && (
                <div className={styles.historyDetails}>
                  {editing?.id === workout.id ? (
                    <form className="gym-history-editor" onSubmit={(event) => {
                      event.preventDefault();
                      if (!editing.name.trim()) { setEditError("Give this workout a name."); return; }
                      const invalid = editing.exercises.some((exercise) => exercise.sets.some((set) => set.completed
                        && (cardioSetIds.has(set.id)
                          ? !set.cardio?.durationSeconds || set.cardio.durationSeconds <= 0
                          : !set.reps || set.reps <= 0 || (set.weight !== null && set.weight < 0))));
                      if (invalid) { setEditError("Completed sets need a valid weight and reps, or a positive cardio duration."); return; }
                      setEditError(null);
                      onUpdateHistory({ ...editing, name: editing.name.trim() });
                      setEditing(null);
                    }}>
                      <label>Workout name<input aria-label="Edit workout name" required value={editing.name} onChange={(event) => setEditing((current) => current ? { ...current, name: event.target.value } : null)} /></label>
                      <label>Notes<textarea aria-label="Edit workout notes" value={editing.notes} onChange={(event) => setEditing((current) => current ? { ...current, notes: event.target.value } : null)} /></label>
                      {editing.exercises.map((exercise) => (
                        <section key={exercise.id} className="gym-history-edit-exercise">
                          <strong>{exercise.name}</strong>
                          {exercise.sets.map((set, index) => (
                            <div className="gym-history-edit-set" key={set.id}>
                              <span>Set {index + 1}</span>
                              {cardioSetIds.has(set.id) ? (
                                <>
                                  <label>Minutes{historyNumberInput(
                                    `${exercise.id}:${set.id}:minutes`,
                                     cardioMinutesInputValue(set.cardio?.durationSeconds),
                                    `${exercise.name} set ${index + 1} minutes`,
                                    "decimal",
                                     (minutes) => updateDraftCardio(exercise.id, set.id, { durationSeconds: cardioSecondsFromMinutes(minutes) }),
                                  )}</label>
                                  <label>Km{historyNumberInput(
                                    `${exercise.id}:${set.id}:distance`,
                                    set.cardio?.distanceKm,
                                    `${exercise.name} set ${index + 1} distance`,
                                    "decimal",
                                    (distanceKm) => updateDraftCardio(exercise.id, set.id, { distanceKm }),
                                  )}</label>
                                  <label>Incline %{historyNumberInput(
                                    `${exercise.id}:${set.id}:incline`,
                                    set.cardio?.inclinePercent,
                                    `${exercise.name} set ${index + 1} incline`,
                                    "decimal",
                                    (inclinePercent) => updateDraftCardio(exercise.id, set.id, { inclinePercent }),
                                  )}</label>
                                  <label>Calories{historyNumberInput(
                                    `${exercise.id}:${set.id}:calories`,
                                    set.cardio?.calories,
                                    `${exercise.name} set ${index + 1} calories`,
                                    "numeric",
                                    (calories) => updateDraftCardio(exercise.id, set.id, { calories }),
                                  )}</label>
                                </>
                              ) : (
                                <>
                                  <label>{state.unit}{historyNumberInput(
                                    `${exercise.id}:${set.id}:weight`,
                                    set.weight,
                                    `${exercise.name} set ${index + 1} weight`,
                                    "decimal",
                                    (weight) => updateDraftSet(exercise.id, set.id, { weight }),
                                  )}</label>
                                  <label>Reps{historyNumberInput(
                                    `${exercise.id}:${set.id}:reps`,
                                    set.reps,
                                    `${exercise.name} set ${index + 1} reps`,
                                    "numeric",
                                    (reps) => updateDraftSet(exercise.id, set.id, { reps }),
                                  )}</label>
                                </>
                              )}
                              <label className="gym-history-set-toggle"><input type="checkbox" checked={set.completed} onChange={(event) => updateDraftSet(exercise.id, set.id, { completed: event.target.checked })} />Done</label>
                            </div>
                          ))}
                        </section>
                      ))}
                      {editError && <div role="alert" className="gym-session-warning">{editError}</div>}
                      <div className="gym-history-edit-actions">
                        <button type="button" onClick={() => { setEditing(null); setEditError(null); setNumberDrafts({}); }}>Cancel</button>
                        <button type="submit">Save changes</button>
                      </div>
                    </form>
                  ) : (
                    <>
                      {Boolean(workout.notes.trim()) && <p className="gym-history-saved-note"><strong>Workout note:</strong> {workout.notes}</p>}
                      {workout.exercises.map((exercise) => (
                        <div key={exercise.id}><strong>{exercise.name}</strong><span>{exercise.sets.filter((set) => set.completed).map((set) => set.cardio?.durationSeconds
                          ? `${cardioDurationLabel(set.cardio.durationSeconds)}${set.cardio.distanceKm ? ` · ${set.cardio.distanceKm} km` : ""}`
                          : `${setType(set) === "warmup" ? "W " : ""}${set.weight ?? 0} × ${set.reps ?? 0}`).join(" · ") || "—"}</span>
                          {Boolean(exercise.notes.trim()) && <p className="gym-history-saved-note"><strong>Note:</strong> {exercise.notes}</p>}
                        </div>
                      ))}
                      <div className={styles.historyActions}>
                        {!state.activeWorkout && <button type="button" onClick={() => onRepeatWorkout(workout)}><RotateCcw size={15} aria-hidden="true" />Repeat</button>}
                        <button type="button" onClick={() => onDeleteHistory(workout.id)}><Trash2 size={15} aria-hidden="true" />Delete</button>
                      </div>
                    </>
                  )}
                </div>
              )}
                </article>;
              })}
            </div>
          );
        })}
      </div>
      <details className="gym-history-recovery">
        <summary>Backup and recovery</summary>
        <div className="gym-recovery-tools">
          <div><strong>Missing a workout?</strong><p>Workouts belong to one profile on one device or its linked ones. Export a backup where you see the workout, then import it here with the same profile open. Nothing here is replaced.</p></div>
          <div className="gym-recovery-actions">
            <button type="button" onClick={onExportGymBackup}>Export backup</button>
            <input ref={importRef} type="file" accept=".json,application/json" aria-label="Import a Gym backup file" hidden onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void onImportGymBackup(file);
              event.currentTarget.value = "";
            }} />
            {!state.activeWorkout && <button type="button" onClick={() => importRef.current?.click()}>Import backup</button>}
          </div>
        </div>
      </details>
      {held && <HoldMenuSheet at={holding.at} onClose={() => setHolding(null)} menu={{
        title: held.name,
        detail: formatGymDate(held.endedAt, currentYear),
        actions: [
          ...(state.activeWorkout ? [] : [{ label: "Do it again", icon: RotateCcw, onSelect: () => onRepeatWorkout(held) }]),
          { label: "Edit", icon: Pencil, onSelect: () => beginEditing(held) },
          { label: "Delete", icon: Trash2, destructive: true, onSelect: () => onDeleteHistory(held.id) },
        ],
      }} />}
    </div>
  );
}
