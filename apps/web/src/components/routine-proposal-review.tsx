"use client";

import type { LifeChangeProposal } from "@lifeos/commands";
import { ArrowLeft, Repeat2, ShieldCheck, X } from "lucide-react";
import { routineManagementStyles as styles } from "@/components/lifeos-style-classes";

interface RoutineProposalReviewProps {
  proposal: LifeChangeProposal;
  applying: boolean;
  formError: string | null;
  onClose(): void;
  onEdit(): void;
  onApply(): void;
}

export function RoutineProposalReview({
  proposal,
  applying,
  formError,
  onClose,
  onEdit,
  onApply,
}: RoutineProposalReviewProps) {
  return (
    <div className="sheet-backdrop">
      <section className="add-sheet" role="dialog" aria-modal="true" aria-labelledby="routine-proposal-title">
        <header className="sheet-header">
          <div>
            <p className="eyebrow">Review</p>
            <h2 id="routine-proposal-title">Check routine changes</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" disabled={applying}>
            <X aria-hidden="true" size={21} />
          </button>
        </header>

        <div className={styles.proposalReview}>
          <div className={styles.proposalSafety}>
            <ShieldCheck aria-hidden="true" size={18} />
            <span>Nothing has changed yet. LifeOS will apply only what you see here.</span>
          </div>

          {proposal.mutations.map((change) => {
            const item = change.after ?? change.before;
            return (
              <div className={styles.proposalChange} key={`${change.entityType}:${change.entityId}`}>
                <Repeat2 aria-hidden="true" size={18} />
                <div>
                  <small>{change.before ? "Update routine" : "New routine"}</small>
                  <strong>{item && "title" in item ? item.title : "Routine change"}</strong>
                  <p>{change.reason}</p>
                </div>
              </div>
            );
          })}

          {formError && <p className={styles.formError} role="alert">{formError}</p>}

          <div className="form-actions">
            <button type="button" className="button-secondary" onClick={onEdit} disabled={applying}>
              <ArrowLeft aria-hidden="true" size={15} /> Edit details
            </button>
            <span className={styles.spacer} />
            <button type="button" className="button-secondary" onClick={onClose} disabled={applying}>Cancel</button>
            {proposal.status === "ready_for_review" && (
              <button type="button" className="button-primary" onClick={onApply} disabled={applying}>
                {applying ? "Applying…" : "Apply changes"}
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
