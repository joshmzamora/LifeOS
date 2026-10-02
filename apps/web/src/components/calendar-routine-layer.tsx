"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import type { LifeOSSnapshot, Routine } from "@lifeos/core";
import { useEffect } from "react";
import {
  requestApplyLifeChangeProposal,
  requestManualProposal,
} from "@/lib/commands/life-change-client";
import {
  WEEK_HOUR_HEIGHT,
  weekVisibleWindow,
} from "@/lib/planning/week-calendar-layout";
import { loadPreferences, type LifeOSPreferences } from "@/lib/preferences/preferences";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";
import styles from "./calendar-routine-layer.module.css";

type MinuteRange = { start: number; end: number };
type RoutinePlacement = MinuteRange & { conflict: boolean; exact: boolean };
type DragState = {
  pointerId: number;
  pointerType: string;
  routineId: string;
  element: HTMLButtonElement;
  startY: number;
  originalTop: number;
  active: boolean;
  moved: boolean;
  timer?: number;
};

const ROUTINE_SELECTOR = ".lifeos-calendar-routine";
const WHOLE_DAY_STORAGE_KEY = "lifeos.week-whole-day.v1";
const FULL_DAY_WINDOW = { startMinute: 0, endMinute: 24 * 60 };

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function calendarSection(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('section[aria-label="Week calendar"]');
}

function dayColumns(root: HTMLElement): HTMLElement[] {
  return Array.from(calendarSection(root)?.querySelectorAll<HTMLElement>(
    'div[aria-label$="touch and hold, empty time to add an event."]',
  ) ?? []);
}

function parseClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function clockValue(minute: number): string {
  const normalized = Math.max(0, Math.min(24 * 60 - 1, Math.round(minute)));
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

function snap(minute: number): number {
  return Math.round(minute / 15) * 15;
}

function snapUp(minute: number): number {
  return Math.ceil(minute / 15) * 15;
}

function formatMinute(minute: number, preferences: LifeOSPreferences): string {
  const date = new Date(2000, 0, 1, Math.floor(minute / 60), minute % 60);
  return preferences.timeFormat === "24-hour"
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function visibleWindow(preferences: LifeOSPreferences): { startMinute: number; endMinute: number } {
  try {
    if (profileLocalStorage().getItem(WHOLE_DAY_STORAGE_KEY) === "true") return FULL_DAY_WINDOW;
  } catch {
    // Fall back to the planning-day window.
  }
  return weekVisibleWindow(preferences.planningDayStart, preferences.planningDayEnd);
}

function yearFromRoot(root: HTMLElement): number {
  const text = root.querySelector("header h1")?.textContent ?? "";
  const match = /\b(20\d{2})\b/.exec(text);
  return match ? Number(match[1]) : new Date().getFullYear();
}

function dateForColumn(root: HTMLElement, column: HTMLElement): Date | null {
  const label = column.getAttribute("aria-label") ?? "";
  const match = /^[A-Za-z]+,\s+([A-Za-z]+)\s+(\d{1,2})\s+timeline\./.exec(label);
  if (!match) return null;
  const month = new Date(`${match[1]} 1, 2000`).getMonth();
  if (!Number.isInteger(month)) return null;
  const date = new Date(yearFromRoot(root), month, Number(match[2]), 12, 0, 0, 0);
  return Number.isFinite(date.getTime()) ? date : null;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function sameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function plannedRange(routine: Routine, date: Date): MinuteRange | null {
  const key = localDateKey(date);
  for (const planned of routine.planned ?? []) {
    if (planned.occurrenceDate && planned.occurrenceDate !== key) continue;
    const start = new Date(planned.start);
    const end = new Date(planned.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) continue;
    if (!planned.occurrenceDate && !sameLocalDay(start, date)) continue;
    return {
      start: start.getHours() * 60 + start.getMinutes(),
      end: end.getHours() * 60 + end.getMinutes(),
    };
  }
  return null;
}

function routineWindow(routine: Routine): MinuteRange | null {
  const start = parseClock(routine.preferredWindow.start);
  const end = parseClock(routine.preferredWindow.end);
  if (start === null || end === null || end <= start) return null;
  return { start, end };
}

function routineGroup(title: string): string {
  const value = title.toLowerCase();
  if (/calc|engineering study|class lock|academic rescue|office hours|coursework/.test(value)) return "academic";
  if (/career|research|opportunity|portfolio|internship|12twenty/.test(value)) return "career";
  if (/gym|cardio|recovery|morning launch|sleep/.test(value)) return "wellness";
  if (/lunch|dinner|food|meal/.test(value)) return "meal";
  if (/social|campus life|friends/.test(value)) return "social";
  if (/admin|prep tomorrow|weekly review|plan/.test(value)) return "life";
  return "routine";
}

function routinePriority(routine: Routine): number {
  const title = routine.title.toLowerCase();
  if (/lunch|dinner|morning launch|prep tomorrow/.test(title)) return 0;
  if (/calc|engineering study|gym|cardio|class lock/.test(title)) return 1;
  if (/academic rescue|office hours|career|research|opportunity/.test(title)) return 2;
  return routine.schedulingType === "optional" ? 4 : 3;
}

function occupiedRanges(column: HTMLElement, visibleStart: number): MinuteRange[] {
  return Array.from(column.querySelectorAll<HTMLElement>(":scope > button"))
    .filter((element) => !element.matches(ROUTINE_SELECTOR))
    .flatMap((element) => {
      const top = Number.parseFloat(element.style.top);
      const height = Number.parseFloat(element.style.height);
      if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) return [];
      const start = visibleStart + (top / WEEK_HOUR_HEIGHT) * 60;
      const end = start + (height / WEEK_HOUR_HEIGHT) * 60;
      return [{ start, end }];
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

function overlaps(a: MinuteRange, b: MinuteRange): boolean {
  return a.start < b.end && a.end > b.start;
}

function findPlacement(
  routine: Routine,
  occupied: MinuteRange[],
  visible: { startMinute: number; endMinute: number },
): RoutinePlacement | null {
  const preferred = routineWindow(routine);
  if (!preferred) return null;
  const duration = Math.max(15, Math.round(routine.estimatedMinutes));
  const startLimit = Math.max(visible.startMinute, preferred.start);
  const spill = routine.schedulingType === "flexible" ? 30 : 0;
  const endLimit = Math.min(visible.endMinute, preferred.end + spill);
  if (endLimit <= startLimit) return null;

  let candidate = snapUp(startLimit);
  const latest = endLimit - duration;
  while (candidate <= latest) {
    const range = { start: candidate, end: candidate + duration };
    const collision = occupied.find((item) => overlaps(range, item));
    if (!collision) return { ...range, conflict: false, exact: false };
    candidate = snapUp(collision.end);
  }

  const fallbackStart = Math.max(visible.startMinute, Math.min(snap(startLimit), visible.endMinute - duration));
  if (fallbackStart >= visible.endMinute) return null;
  return {
    start: fallbackStart,
    end: Math.min(visible.endMinute, fallbackStart + duration),
    conflict: true,
    exact: false,
  };
}

function exactPlacement(
  range: MinuteRange,
  visible: { startMinute: number; endMinute: number },
): RoutinePlacement | null {
  const start = Math.max(visible.startMinute, range.start);
  const end = Math.min(visible.endMinute, range.end);
  return end > start ? { start, end, conflict: false, exact: true } : null;
}

function createText(tag: "strong" | "span" | "small", value: string): HTMLElement {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

function routineElement(
  routine: Routine,
  placement: RoutinePlacement,
  visibleStart: number,
  preferences: LifeOSPreferences,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lifeos-calendar-routine";
  button.dataset.routineId = routine.id;
  button.dataset.type = routine.schedulingType;
  button.dataset.group = routineGroup(routine.title);
  button.dataset.movable = String(routine.schedulingType === "flexible");
  button.dataset.conflict = String(placement.conflict);
  button.dataset.exact = String(placement.exact);
  button.style.top = `${((placement.start - visibleStart) / 60) * WEEK_HOUR_HEIGHT}px`;
  button.style.height = `${Math.max(16, ((placement.end - placement.start) / 60) * WEEK_HOUR_HEIGHT)}px`;

  const title = createText("strong", routine.title);
  const time = createText("span", `${formatMinute(placement.start, preferences)}–${formatMinute(placement.end, preferences)}`);
  const meta = createText(
    "small",
    placement.exact
      ? "Scheduled routine"
      : routine.schedulingType === "flexible"
        ? "Flexible routine · drag to move"
        : routine.schedulingType === "optional"
          ? "Optional routine"
          : "Routine",
  );
  button.append(title, time, meta);
  button.title = routine.notes ? `${routine.title}\n${routine.notes}` : routine.title;
  button.setAttribute(
    "aria-label",
    `${routine.title}, ${formatMinute(placement.start, preferences)} to ${formatMinute(placement.end, preferences)}, ${routine.schedulingType} routine`,
  );
  return button;
}

function removeRoutineBlocks(root: HTMLElement): void {
  for (const element of root.querySelectorAll(ROUTINE_SELECTOR)) element.remove();
}

function renderLegend(root: HTMLElement, routineCount: number): void {
  const toolbar = root.querySelector<HTMLElement>(".lifeos-outlook-calendar-toolbar");
  if (!toolbar) return;
  let legend = toolbar.querySelector<HTMLElement>(".lifeos-calendar-legend");
  if (!legend) {
    legend = document.createElement("div");
    legend.className = "lifeos-calendar-legend";
    legend.setAttribute("aria-label", "Calendar legend");
    const fixed = document.createElement("span");
    fixed.dataset.kind = "fixed";
    fixed.textContent = "Classes";
    const routine = document.createElement("span");
    routine.dataset.kind = "routine";
    routine.textContent = "Routines";
    const optional = document.createElement("span");
    optional.dataset.kind = "optional";
    optional.textContent = "Optional";
    const count = document.createElement("small");
    count.className = "lifeos-calendar-routine-count";
    legend.append(fixed, routine, optional, count);
    toolbar.querySelector(".lifeos-outlook-view-switch")?.insertAdjacentElement("beforebegin", legend);
  }
  const count = legend.querySelector<HTMLElement>(".lifeos-calendar-routine-count");
  const next = `${routineCount} routine blocks`;
  if (count && count.textContent !== next) count.textContent = next;
}

function renderRoutines(root: HTMLElement, snapshot: LifeOSSnapshot): void {
  const section = calendarSection(root);
  if (!section) {
    removeRoutineBlocks(root);
    return;
  }
  const preferences = loadPreferences(profileLocalStorage());
  const visible = visibleWindow(preferences);
  removeRoutineBlocks(root);

  let rendered = 0;
  for (const column of dayColumns(root)) {
    const date = dateForColumn(root, column);
    if (!date) continue;
    const day = date.getDay();
    const occupied = occupiedRanges(column, visible.startMinute);
    const routines = snapshot.routines
      .filter((routine) => routine.active && routine.daysOfWeek.includes(day) && routine.estimatedMinutes > 0)
      .sort((a, b) => {
        const aWindow = routineWindow(a);
        const bWindow = routineWindow(b);
        const aSpan = aWindow ? aWindow.end - aWindow.start : Number.MAX_SAFE_INTEGER;
        const bSpan = bWindow ? bWindow.end - bWindow.start : Number.MAX_SAFE_INTEGER;
        return routinePriority(a) - routinePriority(b) || aSpan - bSpan || b.estimatedMinutes - a.estimatedMinutes;
      });

    for (const routine of routines) {
      const planned = plannedRange(routine, date);
      const placement = planned ? exactPlacement(planned, visible) : findPlacement(routine, occupied, visible);
      if (!placement) continue;
      const element = routineElement(routine, placement, visible.startMinute, preferences);
      column.append(element);
      occupied.push({ start: placement.start, end: placement.end });
      occupied.sort((a, b) => a.start - b.start || a.end - b.end);
      rendered += 1;
    }
  }
  root.dataset.routinesVisible = rendered > 0 ? "true" : "false";
  renderLegend(root, rendered);
}

function mutationIsOnlyRoutineLayer(mutation: MutationRecord): boolean {
  if (mutation.type !== "childList") return false;
  const target = mutation.target;
  if (target instanceof Element && target.closest(`${ROUTINE_SELECTOR}, .lifeos-calendar-legend`)) return true;
  const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
  if (nodes.length === 0) return false;
  return nodes.every((node) => node instanceof Element && node.matches(`${ROUTINE_SELECTOR}, .lifeos-calendar-legend`));
}

function topForMinute(minute: number, visibleStart: number): number {
  return ((minute - visibleStart) / 60) * WEEK_HOUR_HEIGHT;
}

function minuteForTop(top: number, visibleStart: number): number {
  return snap(visibleStart + (top / WEEK_HOUR_HEIGHT) * 60);
}

export function CalendarRoutineLayer() {
  useEffect(() => {
    const repository = new WorkerLifeOSRepository();
    let snapshot: LifeOSSnapshot | null = null;
    let frame = 0;
    let drag: DragState | null = null;

    const scheduleRender = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const root = weekRoot();
        if (root && snapshot) renderRoutines(root, snapshot);
      });
    };

    const refresh = async () => {
      try {
        snapshot = await repository.getSnapshot();
        scheduleRender();
      } catch {
        // Keep the rest of the calendar usable if the routine layer cannot refresh.
      }
    };

    const activateDrag = (state: DragState) => {
      if (drag !== state || state.active) return;
      state.active = true;
      state.element.dataset.dragging = "true";
      state.element.setPointerCapture?.(state.pointerId);
      if (navigator.vibrate && state.pointerType === "touch") navigator.vibrate(8);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button > 0 || !(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>(`${ROUTINE_SELECTOR}[data-movable="true"]`);
      if (!button || !snapshot) return;
      const routineId = button.dataset.routineId;
      if (!routineId) return;
      const state: DragState = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        routineId,
        element: button,
        startY: event.clientY,
        originalTop: Number.parseFloat(button.style.top) || 0,
        active: event.pointerType === "mouse",
        moved: false,
      };
      if (event.pointerType === "touch" || event.pointerType === "pen") {
        state.timer = window.setTimeout(() => activateDrag(state), 360);
      }
      drag = state;
    };

    const onPointerMove = (event: PointerEvent) => {
      const state = drag;
      if (!state || state.pointerId !== event.pointerId) return;
      const delta = event.clientY - state.startY;
      if (!state.active) {
        if (Math.abs(delta) > 10) {
          if (state.timer) window.clearTimeout(state.timer);
          drag = null;
        }
        return;
      }
      if (!state.moved && Math.abs(delta) < 4) return;
      state.moved = true;
      event.preventDefault();
      state.element.dataset.dragging = "true";
      const preferences = loadPreferences(profileLocalStorage());
      const visible = visibleWindow(preferences);
      const duration = snapshot?.routines.find((item) => item.id === state.routineId)?.estimatedMinutes ?? 30;
      const maxTop = Math.max(0, topForMinute(visible.endMinute - duration, visible.startMinute));
      const nextTop = Math.max(0, Math.min(maxTop, state.originalTop + delta));
      const snappedMinute = minuteForTop(nextTop, visible.startMinute);
      state.element.style.top = `${topForMinute(snappedMinute, visible.startMinute)}px`;
    };

    const persistDrop = async (state: DragState) => {
      const current = snapshot?.routines.find((item) => item.id === state.routineId);
      if (!current) return;
      const preferences = loadPreferences(profileLocalStorage());
      const visible = visibleWindow(preferences);
      const duration = Math.max(15, current.estimatedMinutes);
      const top = Number.parseFloat(state.element.style.top) || 0;
      const start = Math.max(visible.startMinute, Math.min(visible.endMinute - duration, minuteForTop(top, visible.startMinute)));
      const end = start + duration;
      const previous = routineWindow(current);
      if (previous && previous.start === start && previous.end === end) return;
      state.element.dataset.saving = "true";
      try {
        const proposal = await requestManualProposal(
          {
            kind: "update_routine",
            routineId: current.id,
            patch: { preferredWindow: { start: clockValue(start), end: clockValue(end) } },
          },
          `Move routine “${current.title}” to ${formatMinute(start, preferences)}.`,
        );
        if (proposal.status !== "ready_for_review") {
          throw new Error(proposal.clarifications[0]?.question ?? "LifeOS needs one more detail before moving that routine.");
        }
        await requestApplyLifeChangeProposal(proposal.id);
        await refresh();
        window.dispatchEvent(new Event("pageshow"));
      } catch {
        state.element.dataset.error = "true";
        window.setTimeout(() => scheduleRender(), 600);
      } finally {
        delete state.element.dataset.saving;
      }
    };

    const finishDrag = (event: PointerEvent, cancelled = false) => {
      const state = drag;
      if (!state || state.pointerId !== event.pointerId) return;
      drag = null;
      if (state.timer) window.clearTimeout(state.timer);
      delete state.element.dataset.dragging;
      if (!state.active || !state.moved || cancelled) {
        if (cancelled) scheduleRender();
        return;
      }
      event.preventDefault();
      void persistDrop(state);
    };

    const onPointerUp = (event: PointerEvent) => finishDrag(event);
    const onPointerCancel = (event: PointerEvent) => finishDrag(event, true);
    const observer = new MutationObserver((mutations) => {
      if (mutations.every(mutationIsOnlyRoutineLayer)) return;
      scheduleRender();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed", "data-active"],
    });

    const onPageShow = () => { void refresh(); };
    const onResize = () => scheduleRender();
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("resize", onResize);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointermove", onPointerMove, { capture: true, passive: false });
    document.addEventListener("pointerup", onPointerUp, true);
    document.addEventListener("pointercancel", onPointerCancel, true);

    void refresh();

    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      if (drag?.timer) window.clearTimeout(drag.timer);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerCancel, true);
      const root = weekRoot();
      if (root) removeRoutineBlocks(root);
    };
  }, []);

  return <span className={styles.bridge} aria-hidden="true" />;
}
