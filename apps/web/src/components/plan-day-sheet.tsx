"use client";

import { useState } from "react";
import { ModalSheet } from "./modal-sheet";
import type { LifeChangeProposal } from "@lifeos/commands";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import type { Task } from "@lifeos/core";

export function PlanDaySheet({ date, preferences, tasks, propose, apply, onClose }: {
  date: Date; preferences: LifeOSPreferences; tasks: Task[];
  propose(date: Date, preferences: LifeOSPreferences): Promise<LifeChangeProposal>;
  apply(id: string): Promise<void>; onClose(): void;
}) {
  const [day, setDay] = useState(() => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`);
  const [start, setStart] = useState(preferences.planningDayStart);
  const [end, setEnd] = useState(preferences.planningDayEnd);
  const [proposal, setProposal] = useState<LifeChangeProposal | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function preview() {
    setBusy(true); setError(""); setProposal(null);
    try {
      if (!day || !start || !end || start >= end) throw new Error("Choose a day and an end time after the start time.");
      const next = await propose(new Date(`${day}T12:00:00`), { ...preferences, planningDayStart: start, planningDayEnd: end });
      if (next.status !== "ready_for_review") throw new Error(next.clarifications[0]?.question ?? "This day needs more detail before planning.");
      setProposal(next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not plan this day. Try again."); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (!proposal) return;
    setBusy(true); setError("");
    try { await apply(proposal.id); onClose(); }
    catch (cause) { setProposal(null); setError(cause instanceof Error ? cause.message : "The plan changed. Preview again."); }
    finally { setBusy(false); }
  }
  const time = (value: string) => new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: preferences.timeFormat === "12-hour" });
  return <ModalSheet className="plan-day-dialog add-sheet" label="Plan day" onClose={onClose} busy={busy}>
    <header className="sheet-header"><div><p className="eyebrow">Calendar</p><h2 id="plan-day-title">Plan day</h2></div><button type="button" disabled={busy} onClick={onClose} aria-label="Close plan day">✕</button></header>
    <div className="item-form">
      <p>Fit open tasks around your existing calendar. Review the times before saving.</p>
      <fieldset disabled={busy} className="plan-day-options" onChange={() => setProposal(null)}>
        <label>Day<input type="date" value={day} onInput={e => { setDay(e.currentTarget.value); setProposal(null); }} /></label>
        <label>Start<input type="time" value={start} onInput={e => { setStart(e.currentTarget.value); setProposal(null); }} /></label>
        <label>Finish<input type="time" value={end} onInput={e => { setEnd(e.currentTarget.value); setProposal(null); }} /></label>
      </fieldset>
      {error && <p className="error-banner" role="alert">{error}</p>}
      {proposal && <section aria-label="Proposed schedule" aria-live="polite">
        <ul className="plan-day-blocks">{proposal.preview?.schedule.blocks.map(block => <li key={block.id}><strong>{tasks.find(task => task.id === block.taskId)?.title ?? "Scheduled work"}</strong><span>{time(block.start)} – {time(block.end)}</span></li>)}</ul>
        {!proposal.preview?.schedule.blocks.length && <p className="lifeos-empty">No new work fits this window. Adjust the hours or choose another day.</p>}
        {!!proposal.preview?.schedule.unscheduled.length && <div className="connection-banner"><strong>{proposal.preview.schedule.unscheduled.length} item(s) could not fit.</strong><p>Try a longer window or another day. Unscheduled work stays in To Do.</p></div>}
      </section>}
      <div className="form-actions"><button type="button" className="button-secondary" disabled={busy} onClick={onClose}>Cancel</button><button type="button" className="button-primary" disabled={busy} onClick={() => void (proposal ? confirm() : preview())}>{busy ? "Working…" : proposal ? "Use this plan" : "Preview times"}</button></div>
    </div>
  </ModalSheet>;
}
