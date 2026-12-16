"use client";

import { Check, ChevronDown, Minus, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  beginOutlookCalendarAuthorization,
  type OutlookCalendarChoice,
  type OutlookCalendarConnectionState,
} from "@/lib/integrations/outlook/outlook-calendar-access";
import type { Tracker, TrackerType } from "@/lib/trackers/tracker-model";

interface TrackerControlProps {
  tracker: Tracker;
  value: number;
  onValue(value: number): void;
  onDone(): void;
}

export function TrackerControl({ tracker, value, onValue, onDone }: TrackerControlProps) {
  const step = tracker.type === "time" ? 0.5 : 1;

  if (tracker.type === "done") {
    return (
      <button className="done-control" type="button" data-checked={value >= 1} onClick={() => onValue(value >= 1 ? 0 : 1)} aria-label={`${value >= 1 ? "Unmark" : "Mark"} ${tracker.name}`}>
        <Check size={18} aria-hidden="true" />
      </button>
    );
  }

  if (tracker.type === "lastDone") {
    return <button className="last-done-control" type="button" onClick={onDone}><Check size={14} aria-hidden="true" /> Done</button>;
  }

  return (
    <div className="stepper-control">
      <button type="button" onClick={() => onValue(value - step)} aria-label={`Decrease ${tracker.name}`}><Minus size={15} aria-hidden="true" /></button>
      <input aria-label={`${tracker.name} value`} type="number" inputMode="decimal" min="0" step={step} value={value} onChange={(event) => onValue(Number(event.target.value) || 0)} />
      <button type="button" onClick={() => onValue(value + step)} aria-label={`Increase ${tracker.name}`}><Plus size={15} aria-hidden="true" /></button>
    </div>
  );
}

interface AddTrackerDialogProps {
  name: string;
  category: string;
  type: TrackerType;
  unit: string;
  goal: number;
  intervalDays: number;
  onNameChange(value: string): void;
  onCategoryChange(value: string): void;
  onTypeChange(value: TrackerType): void;
  onUnitChange(value: string): void;
  onGoalChange(value: number): void;
  onIntervalDaysChange(value: number): void;
  onClose(): void;
  onAdd(): void;
}

function useTrackerDialogKeyboard(onClose: () => void) {
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const focusables = () => Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]',
    ) ?? []).filter((element) => element.getClientRects().length > 0 || element.offsetParent !== null);
    if (dialogRef.current && !dialogRef.current.contains(document.activeElement)) focusables()[0]?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [onClose]);
  return dialogRef;
}

export function AddTrackerDialog({
  name,
  category,
  type,
  unit,
  goal,
  intervalDays,
  onNameChange,
  onCategoryChange,
  onTypeChange,
  onUnitChange,
  onGoalChange,
  onIntervalDaysChange,
  onClose,
  onAdd,
}: AddTrackerDialogProps) {
  const dialogRef = useTrackerDialogKeyboard(onClose);
  return (
    <div className="tracker-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
      <section ref={dialogRef} className="tracker-dialog" role="dialog" aria-modal="true" aria-labelledby="add-tracker-title">
        <div className="tracker-dialog-heading"><div><p>New tracker</p><h2 id="add-tracker-title">Add tracker</h2></div><button type="button" aria-label="Close" onClick={onClose}><X size={18} /></button></div>
        <label>Name<input autoFocus value={name} onChange={(event) => onNameChange(event.target.value)} placeholder="Vacuum, vitamins, club meeting…" /></label>
        <label>Category<input value={category} onChange={(event) => onCategoryChange(event.target.value)} placeholder="Room" /></label>
        <label>Type<span className="tracker-select-wrap"><select value={type} onChange={(event) => onTypeChange(event.target.value as TrackerType)}><option value="done">Done / not done</option><option value="number">Number</option><option value="time">Time</option><option value="lastDone">Last done</option></select><ChevronDown size={16} aria-hidden="true" /></span></label>
        {(type === "number" || type === "time") && <div className="tracker-dialog-row"><label>Goal<input type="number" inputMode="decimal" min="0" step={type === "time" ? "0.5" : "1"} value={goal} onChange={(event) => onGoalChange(Number(event.target.value) || 0)} /></label><label>Unit<input value={unit} onChange={(event) => onUnitChange(event.target.value)} placeholder={type === "time" ? "hr" : "x"} /></label></div>}
        {type === "lastDone" && <label>Repeat every<span className="tracker-inline-field"><input type="number" inputMode="numeric" min="1" value={intervalDays} onChange={(event) => onIntervalDaysChange(Number(event.target.value) || 1)} /><span>days</span></span></label>}
        <div className="tracker-dialog-actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button type="button" className="primary" onClick={onAdd} disabled={!name.trim()}>Add tracker</button></div>
      </section>
    </div>
  );
}

interface OutlookCalendarDialogProps {
  outlook: OutlookCalendarConnectionState;
  calendars: OutlookCalendarChoice[];
  selectedCalendarIds: string[];
  loading: boolean;
  error: string;
  onClose(): void;
  onRefresh(): void;
  onToggleCalendar(id: string): void;
  onDisconnect(): void;
}

export function OutlookCalendarDialog({
  outlook,
  calendars,
  selectedCalendarIds,
  loading,
  error,
  onClose,
  onRefresh,
  onToggleCalendar,
  onDisconnect,
}: OutlookCalendarDialogProps) {
  const dialogRef = useTrackerDialogKeyboard(onClose);
  return (
    <div className="tracker-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
      <section ref={dialogRef} className="tracker-dialog outlook-dialog" role="dialog" aria-modal="true" aria-labelledby="outlook-title">
        <div className="tracker-dialog-heading"><div><p>Study source</p><h2 id="outlook-title">Outlook calendars</h2></div><button type="button" aria-label="Close" onClick={onClose}><X size={18} /></button></div>

        {!outlook.configured ? (
          <div className="outlook-setup-copy"><strong>Outlook is not configured yet.</strong><p>LifeOS needs its Microsoft application ID configured once before this button can work.</p></div>
        ) : !outlook.connected ? (
          <div className="outlook-connect-copy"><p>Connect only your calendar. LifeOS requests read-only basic calendar access. No email, contacts, or event editing.</p><button className="outlook-connect-button" type="button" onClick={() => void beginOutlookCalendarAuthorization()}>Connect Outlook</button></div>
        ) : (
          <>
            <div className="outlook-account-row"><div><strong>Connected</strong>{outlook.accountLabel && <span>{outlook.accountLabel}</span>}</div><button type="button" onClick={onRefresh} disabled={loading}><RefreshCw size={14} aria-hidden="true" /> Refresh</button></div>
            <div className="outlook-permission-note">Choose only the calendars LifeOS should use for Study.</div>
            <div className="outlook-calendar-list">
              {calendars.map((calendar) => (
                <label key={calendar.id}><input type="checkbox" checked={selectedCalendarIds.includes(calendar.id)} onChange={() => onToggleCalendar(calendar.id)} /><span>{calendar.name}</span></label>
              ))}
              {!loading && calendars.length === 0 && <p>No calendars found.</p>}
            </div>
            {error && <p className="outlook-dialog-error">{error}</p>}
            <div className="outlook-dialog-footer"><button type="button" className="outlook-disconnect" onClick={onDisconnect}>Disconnect</button><button type="button" className="outlook-done" onClick={onClose}>Done</button></div>
          </>
        )}
      </section>
    </div>
  );
}
