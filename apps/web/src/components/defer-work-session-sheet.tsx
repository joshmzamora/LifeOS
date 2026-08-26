"use client";

import type { SchedulerWindow } from "@lifeos/scheduler";
import { CalendarClock, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";

export interface DeferWorkSessionSelection {
  window: SchedulerWindow;
  notBefore: string;
}

function localInput(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function atPlanningTime(date: Date, value: string): Date {
  const [hours, minutes] = value.split(":").map(Number);
  const result = new Date(date);
  result.setHours(hours, minutes, 0, 0);
  return result;
}

function presetWindow(
  preset: "later" | "tonight" | "tomorrow",
  preferences: LifeOSPreferences,
): { start: string; end: string } {
  const now = new Date();
  const date = new Date(now);
  if (preset === "tomorrow") date.setDate(date.getDate() + 1);
  const planningStart = atPlanningTime(date, preferences.planningDayStart);
  const start = preset === "later"
    ? new Date(Math.max(now.getTime() + 30 * 60_000, planningStart.getTime()))
    : preset === "tonight"
      ? new Date(Math.max(now.getTime() + 30 * 60_000, atPlanningTime(date, "18:00").getTime()))
      : planningStart;
  let end = atPlanningTime(date, preferences.planningDayEnd);
  if (end <= start) end = new Date(start.getTime() + 60 * 60_000);
  return { start: localInput(start), end: localInput(end) };
}

export function DeferWorkSessionSheet({
  title,
  preferences,
  onClose,
  onSubmit,
}: {
  title: string;
  preferences: LifeOSPreferences;
  onClose(): void;
  onSubmit(selection: DeferWorkSessionSelection): void;
}) {
  const initial = presetWindow("tomorrow", preferences);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const activeDialog: HTMLElement = dialog;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector = [
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "a[href]",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");

    const focusFirst = () => {
      const first = activeDialog.querySelector<HTMLElement>(focusableSelector);
      (first ?? activeDialog).focus();
    };

    focusFirst();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(activeDialog.querySelectorAll<HTMLElement>(focusableSelector));
      if (focusable.length === 0) {
        event.preventDefault();
        activeDialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!activeDialog.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, []);

  function choosePreset(value: "later" | "tonight" | "tomorrow") {
    const next = presetWindow(value, preferences);
    setStart(next.start);
    setEnd(next.end);
    setError(null);
  }

  function submit() {
    const startDate = new Date(start);
    const endDate = new Date(end);
    if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || endDate <= startDate) {
      setError("Choose a valid window that ends after its earliest time.");
      return;
    }
    onSubmit({
      window: { start: startDate.toISOString(), end: endDate.toISOString() },
      notBefore: startDate.toISOString(),
    });
  }

  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={dialogRef} className="add-sheet" role="dialog" aria-modal="true" aria-labelledby="defer-title" tabIndex={-1}>
        <header className="sheet-header">
          <div><p className="eyebrow">Move work</p><h2 id="defer-title">When can “{title}” happen?</h2></div>
          <button type="button" onClick={onClose} aria-label="Close"><X aria-hidden="true" size={21} /></button>
        </header>
        <div className="item-form">
          <div className="scheduling-type" aria-label="Quick defer choices">
            <button type="button" onClick={() => choosePreset("later")}>Later today</button>
            <button type="button" onClick={() => choosePreset("tonight")}>After 6 PM</button>
            <button type="button" onClick={() => choosePreset("tomorrow")}>Tomorrow</button>
          </div>
          <div className="form-row">
            <label className="field"><span>Not before</span><input type="datetime-local" value={start} onChange={(event) => setStart(event.currentTarget.value)} /></label>
            <label className="field"><span>Place by</span><input type="datetime-local" value={end} onChange={(event) => setEnd(event.currentTarget.value)} /></label>
          </div>
          <p className="local-note">LifeOS chooses the exact conflict-free placement inside this window.</p>
          {error && <p className="error-banner" role="alert">{error}</p>}
          <div className="form-actions">
            <button className="button-secondary" type="button" onClick={onClose}>Cancel</button>
            <button className="button-primary" type="button" onClick={submit}><CalendarClock aria-hidden="true" size={16} /> Preview move</button>
          </div>
        </div>
      </section>
    </div>
  );
}
