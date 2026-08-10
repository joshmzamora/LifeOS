"use client";

import type { LifeChangeProposal } from "@lifeos/commands";
import { BellRing, X } from "lucide-react";

export function NotificationActionReview({
  proposal,
  busy,
  onCancel,
  onApply,
}: {
  proposal: LifeChangeProposal;
  busy: boolean;
  onCancel(): void;
  onApply(): void;
}) {
  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <section className="add-sheet notification-action-review" role="dialog" aria-modal="true" aria-labelledby="notification-review-title">
        <header className="sheet-header">
          <div>
            <p className="eyebrow"><BellRing aria-hidden="true" size={14} /> Notification action</p>
            <h2 id="notification-review-title">Review LifeOS&apos;s proposed change</h2>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close"><X aria-hidden="true" size={21} /></button>
        </header>
        <div className="item-form">
          <p>{proposal.understoodIntent.summary}</p>
          <ul className="notification-action-changes">
            {proposal.mutations.map((change) => (
              <li key={`${change.entityType}:${change.entityId}`}>{change.reason}</li>
            ))}
            {proposal.preview?.schedule.blocks.map((block) => (
              <li key={block.id}>
                {new Date(block.start).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}
                {" – "}
                {new Date(block.end).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              </li>
            ))}
          </ul>
          {proposal.preview?.schedule.unscheduled.length ? (
            <p className="error-banner">Some work could not fit in this bounded replan. Review the schedule before applying.</p>
          ) : null}
          <div className="form-actions">
            <button className="button-secondary" type="button" onClick={onCancel} disabled={busy}>Not now</button>
            <button className="button-primary" type="button" onClick={onApply} disabled={busy}>
              {busy ? "Applying…" : "Apply proposal"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
