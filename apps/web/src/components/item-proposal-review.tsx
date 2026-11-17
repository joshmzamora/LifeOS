"use client";

import type { LifeChangeProposal } from "@lifeos/commands";
import {
  ArrowLeft,
  CalendarClock,
  CalendarPlus,
  CheckSquare2,
  CircleDashed,
  Clock3,
  PencilLine,
  ShieldCheck,
  X,
} from "lucide-react";
import type { MouseEvent } from "react";
import { draftString, type FormDraft } from "@/lib/pwa/editor-recovery";
import { itemManagementStyles as styles } from "@/components/lifeos-style-classes";

const QUICK_ESTIMATES = [15, 30, 60] as const;

interface ItemProposalReviewProps {
  proposal: LifeChangeProposal;
  kind: "event" | "task";
  editingTask: boolean;
  busy: boolean;
  applying: boolean;
  submitting: boolean;
  formError: string | null;
  draft: FormDraft | null;
  onClose(): void;
  onEditDetails(): void;
  onApply(): void;
  onQuickEstimate(minutes: number): void;
}

function proposalTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function endTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export function ItemProposalReview({
  proposal,
  kind,
  editingTask,
  busy,
  applying,
  submitting,
  formError,
  draft,
  onClose,
  onEditDetails,
  onApply,
  onQuickEstimate,
}: ItemProposalReviewProps) {
  const blocks = proposal.preview?.schedule.blocks ?? [];
  const warning = proposal.preview?.schedule.unscheduled[0];

  if (kind === "task" && !editingTask) {
    const taskChange = proposal.mutations.find((change) => change.entityType === "task");
    const taskItem = taskChange?.after ?? taskChange?.before;
    const taskTitle = taskItem && "title" in taskItem ? taskItem.title : draftString(draft, "title", "New task");
    const estimateValue = Number(draftString(draft, "estimatedMinutes", ""));
    const selectedEstimate = Number.isFinite(estimateValue) && estimateValue > 0 ? estimateValue : null;

    return (
      <div className="sheet-backdrop" onMouseDown={(event: MouseEvent<HTMLDivElement>) => event.target === event.currentTarget && !busy && onClose()}>
        <section className={`add-sheet ${styles.quickTaskSheet}`} data-editor-kind="task" data-editor-stage="review" role="dialog" aria-modal="true" aria-labelledby="quick-task-title" tabIndex={-1}>
          <div className={styles.quickTaskHandle} aria-hidden="true" />
          <header className={styles.quickTaskHeader}>
            <div>
              <h2 id="quick-task-title">Add task</h2>
              <p>Review and confirm the details below.</p>
            </div>
            <button className={styles.quickTaskClose} type="button" onClick={onClose} aria-label="Close" disabled={busy}>
              <X aria-hidden="true" size={24} />
            </button>
          </header>

          <div className={styles.quickTaskBody}>
            <div className={styles.quickTaskPreview}>
              <span className={styles.quickTaskPreviewIcon}>
                <CheckSquare2 aria-hidden="true" size={29} />
              </span>
              <div>
                <small>New task</small>
                <strong>{taskTitle}</strong>
                <p>Will be added to your To Do list</p>
              </div>
            </div>

            {blocks.length > 0 && (
              <div className={styles.quickTaskSchedule} role="status">
                <CalendarClock aria-hidden="true" size={19} />
                <div>
                  <small>LifeOS also found time</small>
                  <strong>{proposalTime(blocks[0].start)}–{endTime(blocks[0].end)}</strong>
                  {blocks.length > 1 && <span>+ {blocks.length - 1} more block{blocks.length === 2 ? "" : "s"}</span>}
                </div>
              </div>
            )}

            {warning && (
              <div className={styles.quickTaskNote} role="status">
                LifeOS can add the task, but could not reserve time yet. {warning.detail}
              </div>
            )}

            <div className={styles.quickTaskQuestion}>
              <h3>How long will it take?</h3>
              <p>This helps us plan your day better.</p>
              <div className={styles.quickEstimateGrid} role="group" aria-label="Task duration">
                {QUICK_ESTIMATES.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    data-selected={selectedEstimate === minutes}
                    onClick={() => onQuickEstimate(minutes)}
                    disabled={busy}
                  >
                    <Clock3 aria-hidden="true" size={25} />
                    <span>{minutes === 60 ? "1 hr" : `${minutes} min`}</span>
                  </button>
                ))}
                <button type="button" onClick={onEditDetails} disabled={busy}>
                  <CircleDashed aria-hidden="true" size={25} />
                  <span>Custom</span>
                </button>
              </div>
            </div>

            {proposal.status === "needs_clarification" && (
              <p className={styles.quickTaskHint} role="status">Choose a duration to continue.</p>
            )}
            {formError && <p className={styles.formError} role="alert">{formError}</p>}

            <div className={styles.quickTaskActions}>
              <button
                type="button"
                className={styles.quickTaskPrimary}
                onClick={onApply}
                disabled={busy || proposal.status !== "ready_for_review"}
              >
                {applying ? "Creating…" : submitting ? "Updating…" : "Create task"}
              </button>
              <button type="button" className={styles.quickTaskSecondary} onClick={onEditDetails} disabled={busy}>
                <PencilLine aria-hidden="true" size={20} /> Edit details
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="sheet-backdrop" onMouseDown={(event: MouseEvent<HTMLDivElement>) => event.target === event.currentTarget && !busy && onClose()}>
      <section className="add-sheet" data-editor-kind={kind} data-editor-stage="review" role="dialog" aria-modal="true" aria-labelledby="proposal-sheet-title" tabIndex={-1}>
        <header className="sheet-header">
          <div>
            <p className="eyebrow">Review</p>
            <h2 id="proposal-sheet-title">Check this change</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" disabled={busy}>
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
            const action = change.before === null ? "New" : change.after === null ? "Delete" : "Update";
            return (
              <div className={styles.proposalTask} key={`${change.entityType}:${change.entityId}`}>
                <span className={styles.proposalIcon}>
                  {change.entityType === "event"
                    ? <CalendarPlus aria-hidden="true" size={19} />
                    : <CheckSquare2 aria-hidden="true" size={19} />}
                </span>
                <div>
                  <small>{action} {change.entityType}</small>
                  <strong>{item && "title" in item ? item.title : "Scheduled work session"}</strong>
                  <p>{change.reason}</p>
                </div>
              </div>
            );
          })}

          {blocks.map((block, index) => (
            <div className={styles.proposalSchedule} key={block.id}>
              <CalendarClock aria-hidden="true" size={18} />
              <div>
                <small>Time LifeOS found {blocks.length > 1 ? `${index + 1} of ${blocks.length}` : ""}</small>
                <strong>{proposalTime(block.start)}–{endTime(block.end)}</strong>
                <p>{block.reason}</p>
              </div>
            </div>
          ))}

          {warning && (
            <div className={styles.proposalWarning} role="status">
              LifeOS can add the task, but it could not reserve time: {warning.detail}
            </div>
          )}

          {proposal.status === "needs_clarification" && (
            <div className={styles.proposalQuestions} role="status">
              <strong>One detail is still needed</strong>
              {proposal.clarifications.map((item) => <p key={item.id}>{item.question}</p>)}
            </div>
          )}

          {formError && <p className={styles.formError} role="alert">{formError}</p>}

          <div className="form-actions">
            <button type="button" className="button-secondary" onClick={onEditDetails} disabled={busy}>
              <ArrowLeft aria-hidden="true" size={15} /> Edit details
            </button>
            <span className={styles.spacer} />
            <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>Cancel</button>
            {proposal.status === "ready_for_review" && (
              <button type="button" className="button-primary" onClick={onApply} disabled={busy}>
                {applying ? "Saving…" : kind === "event" ? "Save event" : "Save task"}
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
