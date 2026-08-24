"use client";

import { Pencil, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./calendar-interaction-layer.module.css";

type RoutinePreview = {
  id: string;
  title: string;
  time: string;
  meta: string;
  notes: string;
  group: string;
  type: string;
  movable: boolean;
  left: number;
  top: number;
};

type PointerStart = {
  pointerId: number;
  x: number;
  y: number;
  routineId: string;
};

const ROUTINE_SELECTOR = ".lifeos-calendar-routine";
const MOBILE_QUERY = "(max-width: 720px)";

function titleCase(value: string): string {
  return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : "Routine";
}

function previewFromElement(element: HTMLButtonElement): RoutinePreview | null {
  const id = element.dataset.routineId;
  if (!id) return null;
  const rect = element.getBoundingClientRect();
  const width = 292;
  const estimatedHeight = 190;
  const mobile = window.matchMedia(MOBILE_QUERY).matches;
  const left = mobile
    ? 12
    : Math.max(12, Math.min(window.innerWidth - width - 12, rect.left));
  const below = rect.bottom + 8;
  const top = mobile
    ? Math.max(12, window.innerHeight - estimatedHeight - 92)
    : below + estimatedHeight <= window.innerHeight - 12
      ? below
      : Math.max(12, rect.top - estimatedHeight - 8);
  const rawTitle = element.getAttribute("title") ?? "";
  const noteLines = rawTitle.split("\n").slice(1).join("\n").trim();
  return {
    id,
    title: element.querySelector("strong")?.textContent?.trim() || "Routine",
    time: element.querySelector(":scope > span")?.textContent?.trim() || "",
    meta: element.querySelector("small")?.textContent?.trim() || "Routine",
    notes: noteLines,
    group: titleCase(element.dataset.group ?? "routine"),
    type: titleCase(element.dataset.type ?? "flexible"),
    movable: element.dataset.movable === "true",
    left,
    top,
  };
}

function openRoutineEditor(title: string): void {
  const settings = document.querySelector<HTMLButtonElement>('.sidebar .nav-item[data-index="3"]')
    ?? Array.from(document.querySelectorAll<HTMLButtonElement>(".nav-item"))
      .find((button) => button.textContent?.trim() === "Settings")
    ?? null;
  settings?.click();

  const tryOpen = (remaining: number) => {
    window.requestAnimationFrame(() => {
      const manager = Array.from(document.querySelectorAll<HTMLElement>('[aria-label^="Manage "]'))
        .find((element) => element.getAttribute("aria-label") === `Manage ${title}`);
      const edit = manager?.querySelector<HTMLButtonElement>("button");
      if (edit) {
        edit.click();
        return;
      }
      if (remaining > 0) tryOpen(remaining - 1);
    });
  };
  tryOpen(8);
}

export function CalendarInteractionLayer() {
  const [preview, setPreview] = useState<RoutinePreview | null>(null);
  const pointerStart = useRef<PointerStart | null>(null);
  const suppressClickUntil = useRef(0);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const previewClose = useRef<HTMLButtonElement | null>(null);

  const dismissPreview = useCallback((restoreFocus = true) => {
    const trigger = previewTrigger.current;
    previewTrigger.current = null;
    setPreview(null);
    if (!restoreFocus || !trigger?.isConnected) return;
    window.requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    if (!preview) return;
    const frame = window.requestAnimationFrame(() => previewClose.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [preview]);

  useEffect(() => {
    const decorate = () => {
      for (const element of document.querySelectorAll<HTMLButtonElement>(ROUTINE_SELECTOR)) {
        element.dataset.calendarInteractive = "true";
        element.setAttribute("aria-haspopup", "dialog");
      }
    };

    const observer = new MutationObserver(decorate);
    observer.observe(document.body, { childList: true, subtree: true });
    decorate();

    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      const routine = event.target.closest<HTMLButtonElement>(ROUTINE_SELECTOR);
      if (!routine?.dataset.routineId) return;
      pointerStart.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        routineId: routine.dataset.routineId,
      };
    };

    const finishPointer = (event: PointerEvent) => {
      const start = pointerStart.current;
      pointerStart.current = null;
      if (!start || start.pointerId !== event.pointerId) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
        suppressClickUntil.current = Date.now() + 420;
        dismissPreview();
      }
    };

    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest(`.${styles.card}`)) return;
      const routine = event.target.closest<HTMLButtonElement>(ROUTINE_SELECTOR);
      if (!routine) {
        if (preview) dismissPreview();
        return;
      }
      if (Date.now() < suppressClickUntil.current || routine.dataset.dragging === "true" || routine.dataset.saving === "true") return;
      const next = previewFromElement(routine);
      if (!next) return;
      event.stopPropagation();
      if (preview?.id === next.id) {
        dismissPreview();
        return;
      }
      previewTrigger.current = routine;
      setPreview(next);
    };

    const onDoubleClick = (event: MouseEvent) => {
      if (window.matchMedia(MOBILE_QUERY).matches || !(event.target instanceof Element)) return;
      const routine = event.target.closest<HTMLButtonElement>(ROUTINE_SELECTOR);
      if (routine?.dataset.routineId) {
        event.preventDefault();
        event.stopPropagation();
        const title = routine.querySelector("strong")?.textContent?.trim() || "Routine";
        dismissPreview(false);
        openRoutineEditor(title);
        return;
      }

      const dayTab = event.target.closest<HTMLButtonElement>('section[aria-label="Week calendar"] button[aria-pressed]');
      if (!dayTab) return;
      dayTab.click();
      document.querySelector<HTMLButtonElement>('.lifeos-outlook-calendar-toolbar [data-outlook-view="day"]')?.click();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && preview) dismissPreview();
    };

    const closePreview = () => dismissPreview();
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", finishPointer, true);
    document.addEventListener("pointercancel", finishPointer, true);
    document.addEventListener("click", onClick);
    document.addEventListener("dblclick", onDoubleClick, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", closePreview);
    window.addEventListener("scroll", closePreview, true);

    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", finishPointer, true);
      document.removeEventListener("pointercancel", finishPointer, true);
      document.removeEventListener("click", onClick);
      document.removeEventListener("dblclick", onDoubleClick, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", closePreview);
      window.removeEventListener("scroll", closePreview, true);
    };
  }, [dismissPreview, preview]);

  if (!preview || typeof document === "undefined") return null;

  return createPortal(
    <aside
      className={styles.card}
      role="dialog"
      aria-label={`${preview.title} details`}
      style={{ left: preview.left, top: preview.top }}
    >
      <div className={styles.heading}>
        <div>
          <small>{preview.group} · {preview.type}</small>
          <strong>{preview.title}</strong>
        </div>
        <button
          ref={previewClose}
          type="button"
          className={styles.close}
          aria-label="Close routine details"
          onClick={() => dismissPreview()}
        >
          <X aria-hidden="true" size={15} />
        </button>
      </div>
      <p className={styles.time}>{preview.time}</p>
      {preview.notes && <p className={styles.notes}>{preview.notes}</p>}
      <div className={styles.footer}>
        <span>{preview.movable ? "Drag the block to move it" : preview.meta}</span>
        <button
          type="button"
          className={styles.edit}
          onClick={() => {
            const title = preview.title;
            dismissPreview(false);
            openRoutineEditor(title);
          }}
        >
          <Pencil aria-hidden="true" size={14} /> Edit
        </button>
      </div>
    </aside>,
    document.body,
  );
}
