"use client";

import { useTaskEditorPress } from "./task-editor-press";
import type { Task } from "@lifeos/core";
import type { CSSProperties, Ref } from "react";
import { Check, Ellipsis } from "lucide-react";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { useHold } from "@/components/hold-menu";
import { TouchClick } from "@/components/touch-click";
import { toDateInputValue } from "@/lib/dates/calendar";
import { displayDate } from "@/lib/dates/display-date";
import { useDesktop } from "@/lib/hooks/use-desktop";
import { useLocalDay } from "@/lib/dates/use-local-day";
import {
  todoDueStateAt,
  todoDueTime,
  type TodoList,
} from "@/lib/todos/simple-todo-model";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

const VIRTUAL_INITIAL_RECT = { width: 420, height: 640 };
// One tap target, 6px padding on each side and a divider after the first row.
// Wrapped titles and editors continue to use their measured heights.
const estimateTodoRowSize = (index: number) => index === 0 ? 56 : 57;
const estimateDesktopRowSize = (index: number) => index === 0 ? 50 : 51;

function dueLabel(dueAt: number | null, dueState: ReturnType<typeof todoDueStateAt>, today: Date): string | null {
  if (dueAt === null) return null;
  const due = new Date(dueAt);
  if (dueState === "overdue") return `Overdue · ${displayDate(due, today)}`;
  return displayDate(due, today);
}

function layoutTop(element: HTMLElement): number {
  let top = 0;
  for (let node: HTMLElement | null = element; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop + (node === element ? 0 : node.clientTop);
  return top;
}

/** Search the persisted task, including rows that are outside the virtual DOM window. */
function taskSearchText(task: Task): string {
  const notes = (task.notes ?? "").split("\n")
    .filter(line => !/^(LifeOS (list|order): |Legacy To Do ID: )/.test(line)).join(" ");
  // Search the local day the row shows ("Nov 14"), with its year, not the stored UTC instant.
  const dueAt = todoDueTime(task);
  const due = dueAt === null ? "" : `${toDateInputValue(new Date(dueAt))} ${displayDate(new Date(dueAt), new Date(0))}`;
  return [task.title, notes, due, task.priority].join(" ").toLocaleLowerCase();
}

export function taskMatchesFullSearch(task: Task, terms: readonly string[]): boolean {
  if (!terms.length) return true;
  const text = taskSearchText(task);
  return terms.every(term => text.includes(term));
}

/** Count badges and virtual rows share a result. Edits and sync replace
 * immutable tasks/lists, so only changed tasks need new search text. */
export function createTaskSearchIndex() {
  const texts = new WeakMap<Task, string>();
  return (terms: readonly string[]) => {
    const results = new WeakMap<Task[], Task[]>();
    return (items: Task[]) => {
      if (!terms.length) return items;
      const cached = results.get(items);
      if (cached) return cached;
      const matches = items.filter(task => {
        let text = texts.get(task);
        if (text === undefined) {
          text = taskSearchText(task);
          texts.set(task, text);
        }
        return terms.every(term => text.includes(term));
      });
      results.set(items, matches);
      return matches;
    };
  };
}

export interface SimpleTodoTaskListProps {
  items: Task[];
  searchQuery?: string;
  searchItems?: (items: Task[]) => Task[];
  list?: TodoList;
  completingIds: Set<string>;
  draggingId: string | null;
  onToggleTask(id: string): void;
  onDraggingChange(id: string | null): void;
  onMoveTask(draggedId: string, targetList: TodoList, beforeId?: string): Promise<void>;
  onSelectTask(task: Task): void;
  onRenameTask(id: string, title: string): Promise<void>;
  onEditingChange?(id: string, editing: boolean): void;
  onActivePointerChange?(id: string | null): void;
}

function EditableTaskTitle({ task, due, rename, onHold, onEditingChange }: { task: Task; due: string | null; onHold(): void; rename(id: string, title: string): Promise<void>; onEditingChange?(id: string, editing: boolean): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const cancelled = useRef(false);
  const openedTitle = useRef(task.title);
  const hold = useHold();
  const titleButton = useRef<HTMLButtonElement | null>(null);
  const errorId = useId();

  async function save(returnFocus = false) {
    if (draft === null || saving.current || cancelled.current) return;
    saving.current = true;
    setBusy(true);
    try {
      // Closing without typing must not undo a rename that arrived meanwhile.
      if (draft !== openedTitle.current) await rename(task.id, draft);
      setDraft(null);
      onEditingChange?.(task.id, false);
      setError(null);
      if (returnFocus) requestAnimationFrame(() => titleButton.current?.focus());
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save. Your edit is still here.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  // Another device can finish, move or delete the task while its name is being typed, which takes
  // this row away. An update to a deleted task is ignored, so this cannot bring one back.
  const unsaved = useRef({ draft, id: task.id, rename });
  useLayoutEffect(() => { unsaved.current = { draft, id: task.id, rename }; });
  useEffect(() => () => {
    const { draft, id, rename } = unsaved.current;
    if (draft === null || saving.current || cancelled.current || draft === openedTitle.current) return;
    openedTitle.current = draft;
    void rename(id, draft).catch(() => undefined);
  }, []);

  const dueId = due ? `${errorId}-due` : undefined;
  const date = due && <small id={dueId} className="todo-task-due">{due}</small>;
  if (draft === null) return (
    <button
      ref={titleButton}
      className={styles.itemText}
      data-lifeos-task-edit="true"
      type="button"
      aria-label={`Edit ${task.title}`}
      aria-describedby={dueId}
      {...hold(onHold)}
      onClick={() => {
        cancelled.current = false;
        openedTitle.current = task.title;
        setDraft(task.title);
        onEditingChange?.(task.id, true);
      }}
    >
      <span>{task.title}</span>
      {date}
    </button>
  );

  return <>
    <div className="todo-title-editor">
      <textarea
        className={styles.inlineTitle}
        aria-label="Task name"
        aria-describedby={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        aria-busy={busy}
        readOnly={busy}
        autoFocus
        value={draft}
        ref={node => { if (node) { node.style.height = "auto"; node.style.height = `${node.scrollHeight}px`; } }}
        onChange={event => { setDraft(event.target.value); setError(null); }}
        onBlur={() => void save()}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || busy) return;
          if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void save(true); }
          if (event.key === "Escape") { event.preventDefault(); cancelled.current = true; setDraft(null); onEditingChange?.(task.id, false); setError(null); requestAnimationFrame(() => titleButton.current?.focus()); }
        }}
      />
      {error && <p id={errorId} role="alert">{error}</p>}
    </div>
    {date}
  </>;
}

const TodoTaskRow = memo(function TodoTaskRow({
  task,
  list,
  completing,
  draggingId,
  currentDay,
  onToggleTask,
  onDraggingChange,
  onMoveTask,
  onSelectTask,
  onRenameTask,
  onEditingChange,
  onActivePointerChange,
  rowRef,
  style,
  virtualIndex,
  totalCount,
}: Omit<SimpleTodoTaskListProps, "items" | "completingIds"> & { task: Task; completing: boolean; currentDay: string; rowRef?: Ref<HTMLLIElement>; style?: CSSProperties; virtualIndex: number; totalCount: number }) {
  const { task: taskPress } = useTaskEditorPress();
  const dueAt = todoDueTime(task);
  const today = dueAt === null ? null : new Date(`${currentDay}T00:00:00`);
  const dueState = today ? todoDueStateAt(dueAt, today.getTime()) : "none";
  const due = task.completed || !today ? null : dueLabel(dueAt, dueState, today);
  return (
          <li
            ref={rowRef}
            style={style}
            data-index={virtualIndex}
            data-task-id={task.id}
            aria-setsize={totalCount}
            aria-posinset={virtualIndex + 1}
            className={styles.item}
            key={task.id}
            data-done={task.completed}
            data-lifeos-task-row="true"
            data-lifeos-task-completed={task.completed}
            data-completing={completing}
            data-dragging={draggingId === task.id}
            data-due-state={dueState}
            data-priority={task.priority}
            draggable={Boolean(list) && !task.completed}
            onDragStart={(event) => {
              if ((event.target as HTMLElement).closest(".todo-title-editor")) { event.preventDefault(); return; }
              if (!list) return;
              onDraggingChange(task.id);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", task.id);
            }}
            onDragEnd={() => onDraggingChange(null)}
            onPointerDown={() => onActivePointerChange?.(task.id)}
            onPointerUp={() => onActivePointerChange?.(null)}
            onPointerCancel={() => onActivePointerChange?.(null)}
            onDragOver={(event) => {
              if (!list || !draggingId || draggingId === task.id) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }}
            onDrop={(event) => {
              if (!list) return;
              event.preventDefault();
              event.stopPropagation();
              const draggedId = draggingId ?? event.dataTransfer.getData("text/plain");
              if (draggedId && draggedId !== task.id) void onMoveTask(draggedId, list, task.id);
            }}
          >
            <button className={styles.check} data-lifeos-task-toggle="true" data-lifeos-haptic={task.completed ? "selection" : "success"} type="button" onClick={() => onToggleTask(task.id)} aria-label={task.completed ? `Mark ${task.title} incomplete` : `Mark ${task.title} complete`} aria-pressed={task.completed}>
              <Check aria-hidden="true" size={12} strokeWidth={3} />
              <TouchClick />
            </button>

              <div className="todo-task-copy">
                <EditableTaskTitle task={task} due={due} onHold={() => onSelectTask(task)} rename={onRenameTask} onEditingChange={onEditingChange} />
              </div>


              <button className={styles.rowOptions} type="button" aria-label={`Options for ${task.title}`} {...taskPress} onClick={() => onSelectTask(task)}>
                <Ellipsis aria-hidden="true" size={18} />
              </button>

          </li>
  );
});

export function SimpleTodoTaskList({ items, completingIds, searchItems, ...props }: SimpleTodoTaskListProps) {
  const currentDay = useLocalDay();
  const desktop = useDesktop();
  const searchQuery = props.searchQuery ?? "";
  const searchTerms = useMemo(() => searchQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean), [searchQuery]);
  const listRef = useRef<HTMLUListElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Keep a task's unsaved title visible if the search changes while its editor is open.
  const visibleItems = useMemo(() => {
    if (searchTerms.length === 0) return items;
    if (searchItems && !editingId) return searchItems(items);
    return items.filter(task => task.id === editingId || taskMatchesFullSearch(task, searchTerms));
  }, [editingId, items, searchItems, searchTerms]);
  const itemsRef = useRef(visibleItems);
  itemsRef.current = visibleItems;
  const previousTaskIds = useRef<string[]>([]);
  const previousScrollMargin = useRef(0);
  const marginInitialized = useRef(false);
  const scrollAnchor = useRef<{ id: string; index: number; offset: number } | null>(null);
  const previousQuery = useRef(searchQuery);
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const scrollMarginRef = useRef(scrollMargin);
  scrollMarginRef.current = scrollMargin;
  const [activePointerId, setActivePointerId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [keyboardTarget, setKeyboardTarget] = useState<{ id: string; reverse: boolean } | null>(null);
  const pinnedIndexes = useMemo(() => [...new Set([editingId, activePointerId, focusedId, props.draggingId, keyboardTarget?.id]
    .filter((id): id is string => Boolean(id))
    .map(id => visibleItems.findIndex(task => task.id === id)).filter(index => index >= 0))],
    [activePointerId, editingId, focusedId, keyboardTarget, props.draggingId, visibleItems]);
  const rangeExtractor = useCallback((range: Parameters<typeof defaultRangeExtractor>[0]) => {
    const rows = defaultRangeExtractor(range);
    return pinnedIndexes.length ? [...new Set([...rows, ...pinnedIndexes])].sort((a, b) => a - b) : rows;
  }, [pinnedIndexes]);
  // TanStack's measurement memo depends on getItemKey identity. A fresh inline
  // callback invalidates every estimate on focus/pointer changes in long lists;
  // changing the item array still invalidates keys on real inserts/reorders.
  const getScrollElement = useCallback(() => scrollElement, [scrollElement]);
  const getItemKey = useCallback((index: number) => visibleItems[index]?.id ?? index, [visibleItems]);
  // TanStack Virtual owns mutable measurement/scroll state and must not be React-Compiler memoized.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: visibleItems.length,
    getScrollElement,
    initialRect: VIRTUAL_INITIAL_RECT,
    estimateSize: desktop ? estimateDesktopRowSize : estimateTodoRowSize,
    overscan: 5,
    scrollMargin,
    getItemKey,
    rangeExtractor,
    directDomUpdates: true,
    directDomUpdatesMode: "transform",
  });
  const setListRef = useCallback((node: HTMLUListElement | null) => {
    listRef.current = node;
    if (scrollElement) virtualizer.containerRef(node);
  }, [scrollElement, virtualizer]);
  useLayoutEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const scroller = element.closest<HTMLElement>(".workspace");
    if (!scroller) return;
    if (scroller !== scrollElement) setScrollElement(scroller);
    // Where it is laid out, not where it is painted: it may still be sliding into place.
    const update = () => setScrollMargin(layoutTop(element) - layoutTop(scroller));
    update();
    const content = element.closest<HTMLElement>(".simple-todo-view_tasksDocument");
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    let previous = element.closest<HTMLElement>("section");
    while (previous && previous.parentElement === content) {
      previous = previous.previousElementSibling as HTMLElement | null;
      if (previous) observer?.observe(previous);
    }
    window.addEventListener("resize", update, { passive: true });
    return () => { observer?.disconnect(); window.removeEventListener("resize", update); };
  }, [scrollElement, visibleItems.length]);
  useLayoutEffect(() => {
    if (!scrollElement) return;
    const captureAnchor = () => {
      const viewportStart = scrollElement.scrollTop;
      const viewportEnd = viewportStart + scrollElement.clientHeight;
      const listStart = scrollMarginRef.current;
      const listEnd = listStart + virtualizer.getTotalSize();
      const firstVisible = viewportEnd > listStart && viewportStart < listEnd
        ? virtualizer.getVirtualItemForOffset(Math.max(viewportStart, listStart))
        : null;
      const task = firstVisible ? itemsRef.current[firstVisible.index] : undefined;
      if (firstVisible && task) scrollAnchor.current = {
        id: task.id,
        index: firstVisible.index,
        offset: viewportStart - firstVisible.start,
      };
      else scrollAnchor.current = null;
    };
    scrollElement.addEventListener("scroll", captureAnchor, { passive: true });
    captureAnchor();
    return () => scrollElement.removeEventListener("scroll", captureAnchor);
  }, [scrollElement, virtualizer]);
  useLayoutEffect(() => {
    const previous = previousTaskIds.current;
    const queryChanged = previousQuery.current !== searchQuery;
    const orderChanged = previous.length !== visibleItems.length || visibleItems.some((task, index) => task.id !== previous[index]);
    const marginChanged = previousScrollMargin.current !== scrollMargin;
    const marginWasInitialized = marginInitialized.current;
    if (scrollElement) marginInitialized.current = true;
    // Searching deliberately changes the displayed range. Preserve anchors only
    // for incoming sync/order changes, not for a new set of search results.
    if (queryChanged) scrollAnchor.current = null;
    // Earlier sections can grow without changing this list's items. Preserve
    // the same viewport position by moving the scroll offset by that shift.
    if (!queryChanged && marginWasInitialized && previous.length && marginChanged && !orderChanged && scrollElement && scrollElement.scrollTop > 0) {
      scrollElement.scrollTop += scrollMargin - previousScrollMargin.current;
    }
    if (!queryChanged && previous.length && (scrollElement?.scrollTop ?? 0) > 0 && orderChanged && scrollAnchor.current) {
      const anchor = scrollAnchor.current;
      const index = visibleItems.findIndex(task => task.id === anchor.id);
      const targetIndex = index >= 0 ? index : Math.min(anchor.index, visibleItems.length - 1);
      const offset = targetIndex >= 0 ? virtualizer.getOffsetForIndex(targetIndex, "start")?.[0] : undefined;
      if (offset !== undefined) virtualizer.scrollToOffset(Math.max(0, offset + anchor.offset));
    }
    previousQuery.current = searchQuery;
    previousScrollMargin.current = scrollMargin;
    previousTaskIds.current = visibleItems.map(task => task.id);
  }, [scrollElement, scrollMargin, searchQuery, virtualizer, visibleItems]);
  // The first render must be bounded too. The old fallback mounted all 5,000 rows
  // before useLayoutEffect resolved the workspace scroller.
  const shouldVirtualize = Boolean(scrollElement) || visibleItems.length > 80;
  const virtualItems = shouldVirtualize
    ? virtualizer.getVirtualItems()
    : visibleItems.map((_, index) => ({ index, start: 0, lane: 0 }));
  const virtualRowStyle = useMemo<CSSProperties>(() => ({ position: "absolute", top: 0, left: 0, width: "100%" }), []);
  const externalEditingChange = props.onEditingChange;
  const handleEditingChange = useCallback((id: string, editing: boolean) => {
    setEditingId(current => editing ? id : current === id ? null : current);
    externalEditingChange?.(id, editing);
  }, [externalEditingChange]);
  const handleActivePointerChange = useCallback((id: string | null) => setActivePointerId(id), []);
  useLayoutEffect(() => {
    const releasePointer = () => setActivePointerId(null);
    window.addEventListener("pointerup", releasePointer, true);
    window.addEventListener("pointercancel", releasePointer, true);
    return () => { window.removeEventListener("pointerup", releasePointer, true); window.removeEventListener("pointercancel", releasePointer, true); };
  }, []);
  const handleListKeyDown = (event: React.KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== "Tab") return;
    const row = (event.target as HTMLElement).closest<HTMLLIElement>("li[data-index]");
    if (!row) return;
    const controls = [...row.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    const atBoundary = event.shiftKey ? controls[0] === event.target : controls.at(-1) === event.target;
    if (!atBoundary) return;
    const nextIndex = Number(row.dataset.index) + (event.shiftKey ? -1 : 1);
    if (nextIndex < 0 || nextIndex >= visibleItems.length) return;
    event.preventDefault();
    // Most Tab hops are between adjacent, already-rendered rows. Focusing them
    // immediately avoids a virtualizer scroll command and a React render cycle.
    const mountedRow = listRef.current?.querySelector<HTMLLIElement>(`li[data-index="${nextIndex}"]`);
    if (mountedRow) {
      const nextControls = [...mountedRow.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled])')];
      const next = event.shiftKey ? nextControls.at(-1) : nextControls[0];
      next?.focus();
      if (document.activeElement === next) {
        // Cancel any previously scheduled offscreen handoff: its layout effect
        // must not steal focus back after this immediate reverse Tab.
        setKeyboardTarget(current => current === null ? current : null);
        return;
      }
    }
    setKeyboardTarget({ id: visibleItems[nextIndex].id, reverse: event.shiftKey });
    virtualizer.scrollToIndex(nextIndex, { align: "auto" });
  };
  useLayoutEffect(() => {
    if (!keyboardTarget) return;
    const target = [...(listRef.current?.querySelectorAll<HTMLLIElement>("li[data-lifeos-task-row]") ?? [])]
      .find(row => row.dataset.taskId === keyboardTarget.id);
    if (!target) return;
    const controls = [...target.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled])')];
    const next = keyboardTarget.reverse ? controls.at(-1) : controls[0];
    next?.focus();
    if (document.activeElement === next) requestAnimationFrame(() => setKeyboardTarget(null));
  }, [keyboardTarget, virtualItems]);
  const handleDragOver = (event: React.DragEvent<HTMLUListElement>) => {
    if (!props.list || !props.draggingId || !scrollElement) return;
    event.preventDefault();
    // The browser can only drop on mounted rows. Let dragging near the viewport
    // edge reveal further targets without mounting the entire 5,000-row list.
    const rect = scrollElement.getBoundingClientRect();
    const threshold = 56;
    const delta = event.clientY < rect.top + threshold ? -32
      : event.clientY > rect.bottom - threshold ? 32 : 0;
    if (delta) scrollElement.scrollTop += delta;
  };
  const handleDrop = (event: React.DragEvent<HTMLUListElement>) => {
    if (!props.list) return;
    const draggedId = props.draggingId ?? event.dataTransfer?.getData("text/plain");
    if (!draggedId) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = scrollElement?.getBoundingClientRect();
    const offset = (scrollElement?.scrollTop ?? 0) + event.clientY - (rect?.top ?? 0);
    const measurement = virtualizer.getVirtualItemForOffset(offset);
    const before = offset >= virtualizer.getTotalSize() + scrollMargin
      ? undefined : visibleItems[measurement?.index ?? 0]?.id;
    if (before !== draggedId) void props.onMoveTask(draggedId, props.list, before);
  };
  return (
    <>
    <ul ref={setListRef} className={styles.list} onDragOver={handleDragOver} onDrop={handleDrop} onFocusCapture={event => {
      const row = (event.target as HTMLElement).closest<HTMLElement>("li[data-index]");
      const task = row ? visibleItems[Number(row.dataset.index)] : undefined;
      setFocusedId(task?.id ?? null);
    }} onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusedId(null);
    }} onKeyDown={handleListKeyDown} style={shouldVirtualize ? { position: "relative", height: virtualizer.getTotalSize() } : undefined}>
      {virtualItems.map(item => {
        const task = visibleItems[item.index];
        if (!task) return null;
        return <TodoTaskRow key={task.id} task={task} completing={completingIds.has(task.id)} currentDay={currentDay}
          {...props} onEditingChange={handleEditingChange} onActivePointerChange={handleActivePointerChange}
          rowRef={shouldVirtualize ? virtualizer.measureElement : undefined}
          virtualIndex={item.index}
          totalCount={visibleItems.length}
          style={shouldVirtualize ? virtualRowStyle : undefined}
          />;
      })}
    </ul>
    </>
  );
}
