"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./calendar-event-drop-persistence.module.css";

type DragSource = {
  pointerId: number;
  element: HTMLButtonElement;
  title: string;
  time: string;
  dayLabel: string;
};

type PendingDrop = {
  host: HTMLElement;
  source: HTMLButtonElement;
  title: string;
  time: string;
  dayLabel: string;
  type: string;
  left: string;
  top: string;
  width: string;
  height: string;
  initialError: string;
  preexistingMatches: HTMLButtonElement[];
};

type PendingDropView = Omit<PendingDrop, "host" | "source" | "initialError" | "preexistingMatches">;
type PendingDropDom = Pick<PendingDrop, "source" | "initialError" | "preexistingMatches">;

const EVENT_SELECTOR = '[data-week-calendar="true"] button.week-native-event';
const GHOST_SELECTOR = '[data-week-calendar="true"] .week-native-drag-ghost';
const DAY_COLUMN_SELECTOR = 'div[aria-label$="timeline. Double-click, or touch and hold, empty time to add an event."]';

function text(element: Element | null): string {
  return (element?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function dayLabelFor(element: Element | null): string {
  return element?.closest<HTMLElement>(DAY_COLUMN_SELECTOR)?.getAttribute("aria-label") ?? "";
}

function targetDayLabel(ghost: HTMLElement): string {
  const rect = ghost.getBoundingClientRect();
  const center = rect.left + rect.width / 2;
  const columns = [...document.querySelectorAll<HTMLElement>(DAY_COLUMN_SELECTOR)];
  const direct = columns.find((column) => {
    const columnRect = column.getBoundingClientRect();
    return center >= columnRect.left && center <= columnRect.right;
  });
  if (direct) return direct.getAttribute("aria-label") ?? "";
  const nearest = columns
    .map((column) => {
      const columnRect = column.getBoundingClientRect();
      return { column, distance: Math.abs(center - (columnRect.left + columnRect.width / 2)) };
    })
    .sort((a, b) => a.distance - b.distance)[0]?.column;
  return nearest?.getAttribute("aria-label") ?? "";
}

function matchingEvents(dayLabel: string, title: string, time: string): HTMLButtonElement[] {
  const column = [...document.querySelectorAll<HTMLElement>(DAY_COLUMN_SELECTOR)]
    .find((item) => item.getAttribute("aria-label") === dayLabel);
  if (!column) return [];
  return [...column.querySelectorAll<HTMLButtonElement>(":scope > button.week-native-event")]
    .filter((button) => text(button.querySelector("strong")) === title
      && text(button.querySelector(":scope > span")) === time);
}

function matchingPersistedEvent(pending: PendingDropView, dom: PendingDropDom): HTMLButtonElement | null {
  return matchingEvents(pending.dayLabel, pending.title, pending.time)
    .find((button) => button === dom.source || !dom.preexistingMatches.includes(button)) ?? null;
}

function currentCalendarError(): string {
  return text(document.querySelector(".error-banner"));
}

function calendarSaveFailed(dom: PendingDropDom): boolean {
  const current = currentCalendarError();
  if (!current || current === dom.initialError) return false;
  const message = current.toLowerCase();
  return message.includes("calendar event")
    && (message.includes("couldn") || message.includes("failed") || message.includes("error"));
}

export function CalendarEventDropPersistence() {
  const dragSource = useRef<DragSource | null>(null);
  const pendingDom = useRef<PendingDropDom | null>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  const [pending, setPending] = useState<PendingDropView | null>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      const source = event.target.closest<HTMLButtonElement>(EVENT_SELECTOR);
      if (!source || (event.pointerType === "mouse" && event.button !== 0)) return;
      dragSource.current = {
        pointerId: event.pointerId,
        element: source,
        title: text(source.querySelector("strong")),
        time: text(source.querySelector(":scope > span")),
        dayLabel: dayLabelFor(source),
      };
    };

    const onPointerUp = (event: PointerEvent) => {
      const source = dragSource.current;
      dragSource.current = null;
      if (!source || source.pointerId !== event.pointerId) return;

      const ghost = document.querySelector<HTMLElement>(GHOST_SELECTOR);
      if (!ghost) return;
      const host = ghost.parentElement;
      if (!(host instanceof HTMLElement)) return;

      const title = text(ghost.querySelector("strong")) || source.title;
      const time = text(ghost.querySelector("span"));
      const dayLabel = targetDayLabel(ghost) || source.dayLabel;
      if (!title || !time) return;

      // A click or zero-distance drag should keep the normal event untouched.
      if (dayLabel === source.dayLabel && time === source.time) return;

      const preexistingMatches = matchingEvents(dayLabel, title, time);
      source.element.dataset.lifeosOptimisticSourceHidden = "true";
      pendingDom.current = {
        source: source.element,
        initialError: currentCalendarError(),
        preexistingMatches,
      };
      setPortalHost(host);
      setPending({
        title,
        time,
        dayLabel,
        type: source.element.dataset.type ?? "fixed",
        left: ghost.style.left,
        top: ghost.style.top,
        width: ghost.style.width,
        height: ghost.style.height,
      });
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (dragSource.current?.pointerId === event.pointerId) dragSource.current = null;
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", onPointerUp, true);
    document.addEventListener("pointercancel", onPointerCancel, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerCancel, true);
    };
  }, []);

  useEffect(() => {
    const dom = pendingDom.current;
    if (!pending || !portalHost || !dom) return;

    const clear = () => {
      delete dom.source.dataset.lifeosOptimisticSourceHidden;
      if (pendingDom.current === dom) pendingDom.current = null;
      setPortalHost((current) => current === portalHost ? null : current);
      setPending((current) => current === pending ? null : current);
    };

    const reconcile = () => {
      if (!document.documentElement.contains(portalHost)) {
        clear();
        return;
      }
      if (calendarSaveFailed(dom)) {
        clear();
        return;
      }
      const persisted = matchingPersistedEvent(pending, dom);
      if (persisted) {
        delete persisted.dataset.lifeosOptimisticSourceHidden;
        clear();
        return;
      }
      if (document.documentElement.contains(dom.source)) {
        dom.source.dataset.lifeosOptimisticSourceHidden = "true";
      }
    };

    const observer = new MutationObserver(reconcile);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-saving"],
    });
    reconcile();
    return () => {
      observer.disconnect();
      delete dom.source.dataset.lifeosOptimisticSourceHidden;
    };
  }, [pending, portalHost]);

  if (!pending || !portalHost || !document.documentElement.contains(portalHost)) return null;

  return createPortal(
    <div
      className={styles.pending}
      data-type={pending.type}
      data-lifeos-calendar-drop-pending="true"
      style={{
        left: pending.left,
        top: pending.top,
        width: pending.width,
        height: pending.height,
      }}
      aria-label={`${pending.title}, ${pending.time}, saving`}
    >
      <strong>{pending.title}</strong>
      <span>{pending.time}</span>
    </div>,
    portalHost,
  );
}
