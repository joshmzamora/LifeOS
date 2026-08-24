"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal } from "@lifeos/commands";
import type { AdaptiveRoutinePolicy, Routine, SchedulingType } from "@lifeos/core";
import { ArrowLeft, Repeat2, ShieldCheck, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { NewRoutineInput } from "@/lib/hooks/use-lifeos-store";
import {
  clearFormDraft,
  draftHas,
  draftString,
  draftStrings,
  formDraftFromData,
  isStandaloneLifeOS,
  readFormDraft,
  routineDraftStorageKey,
  writeFormDraft,
  type FormDraft,
} from "@/lib/pwa/editor-recovery";
import styles from "./routine-management.module.css";

interface RoutineSheetProps {
  open: boolean;
  routine?: Routine | null;
  onClose(): void;
  onPropose(input: NewRoutineInput): Promise<LifeChangeProposal>;
  onApplyProposal(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  onProposalApplied(result: ApplyLifeChangeProposalResponse): void;
}

const DAYS = [
  { value: 0, short: "Sun", long: "Sunday" },
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
];

function uniqueDays(values: FormDataEntryValue[]): number[] {
  return [...new Set(values.map((value) => Number(value)))]
    .filter((value) => Number.isInteger(value) && value >= 0 && value <= 6)
    .sort((a, b) => a - b);
}

export function RoutineSheet({
  open,
  routine,
  onClose,
  onPropose,
  onApplyProposal,
  onProposalApplied,
}: RoutineSheetProps) {
  const [submitting, setSubmitting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<LifeChangeProposal | null>(null);
  const [draft, setDraft] = useState<FormDraft | null>(null);
  const [draftVersion, setDraftVersion] = useState(0);
  const draftKey = routineDraftStorageKey(routine?.id);

  const closeSheet = useCallback(() => {
    clearFormDraft(draftKey);
    onClose();
  }, [draftKey, onClose]);

  useEffect(() => {
    if (!open || !isStandaloneLifeOS()) return;
    const frame = window.requestAnimationFrame(() => {
      setDraft(readFormDraft(draftKey));
      setDraftVersion((current) => current + 1);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [draftKey, open]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting && !applying) closeSheet();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [applying, closeSheet, open, submitting]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      if (!previouslyFocused?.isConnected) return;
      window.requestAnimationFrame(() => previouslyFocused.focus());
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const getDialog = () => document.querySelector<HTMLElement>(
      '[role="dialog"][aria-modal="true"][aria-labelledby="routine-sheet-title"], [role="dialog"][aria-modal="true"][aria-labelledby="routine-proposal-title"]',
    );
    const focusableSelector = [
      'button:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[href]',
      '[tabindex]:not([tabindex="-1"])',
    ].join(",");
    const focusInside = () => {
      const dialog = getDialog();
      if (!dialog || dialog.contains(document.activeElement)) return;
      dialog.querySelector<HTMLElement>(focusableSelector)?.focus();
    };
    const frame = window.requestAnimationFrame(focusInside);
    const containFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const dialog = getDialog();
      if (!dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(focusableSelector)]
        .filter((element) => element.getAttribute("aria-hidden") !== "true");
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", containFocus);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", containFocus);
    };
  }, [open, proposal]);

  if (!open) return null;

  function persistDraft(form: HTMLFormElement) {
    const nextDraft = formDraftFromData(new FormData(form));
    setDraft(nextDraft);
    writeFormDraft(draftKey, nextDraft);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    persistDraft(event.currentTarget);
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const daysOfWeek = uniqueDays(form.getAll("daysOfWeek"));
    const preferredStart = String(form.get("preferredStart") ?? "");
    const preferredEnd = String(form.get("preferredEnd") ?? "");
    const estimatedMinutes = Number(form.get("estimatedMinutes"));
    const adaptiveEnabled = form.get("adaptiveEnabled") === "on";

    if (!title) {
      setFormError("Add a title for this routine.");
      return;
    }
    if (daysOfWeek.length === 0) {
      setFormError("Choose at least one eligible day for this routine.");
      return;
    }
    if (!preferredStart || !preferredEnd) {
      setFormError("Choose a preferred start and end time.");
      return;
    }
    if (preferredEnd <= preferredStart) {
      setFormError("Preferred end time must be after the start time.");
      return;
    }
    if (!Number.isFinite(estimatedMinutes) || estimatedMinutes < 5) {
      setFormError("Estimate must be at least 5 minutes.");
      return;
    }

    let adaptive: AdaptiveRoutinePolicy | undefined;
    if (adaptiveEnabled) {
      const timesPerWeek = Number(form.get("timesPerWeek"));
      const recoveryHours = Number(form.get("recoveryHours"));
      const preferredDays = uniqueDays(form.getAll("preferredDays"));
      const avoidDays = uniqueDays(form.getAll("avoidDays"));
      if (!Number.isFinite(timesPerWeek) || timesPerWeek < 1 || timesPerWeek > 7) {
        setFormError("Weekly target must be between 1 and 7 times.");
        return;
      }
      if (!Number.isFinite(recoveryHours) || recoveryHours < 0 || recoveryHours > 168) {
        setFormError("Recovery spacing must be between 0 and 168 hours.");
        return;
      }
      if (preferredDays.some((day) => avoidDays.includes(day))) {
        setFormError("A day cannot be both preferred and avoided.");
        return;
      }
      adaptive = {
        timesPerWeek: Math.round(timesPerWeek),
        ...(preferredDays.length > 0 ? { preferredDays } : {}),
        ...(avoidDays.length > 0 ? { avoidDays } : {}),
        ...(recoveryHours > 0 ? { recoveryHours } : {}),
      };
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const nextProposal = await onPropose({
        title,
        active: form.get("active") === "on",
        daysOfWeek,
        preferredWindow: { start: preferredStart, end: preferredEnd },
        estimatedMinutes,
        schedulingType: String(form.get("schedulingType")) as SchedulingType,
        adaptive,
        notes: String(form.get("notes") ?? "").trim() || undefined,
      });
      setProposal(nextProposal);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "This routine could not be saved. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApply() {
    if (!proposal || proposal.status !== "ready_for_review") return;
    setApplying(true);
    setFormError(null);
    try {
      const result = await onApplyProposal(proposal.id);
      onProposalApplied(result);
      closeSheet();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "This proposal could not be applied. Try again.");
    } finally {
      setApplying(false);
    }
  }

  const fallbackDays = (routine?.daysOfWeek ?? [1, 2, 3, 4, 5]).map(String);
  const selectedDays = new Set((draft ? draftStrings(draft, "daysOfWeek", []) : fallbackDays).map(Number));
  const selectedSchedulingType = draftString(draft, "schedulingType", routine?.schedulingType ?? "fixed");
  const adaptiveDefault = draftHas(draft, "adaptiveEnabled", Boolean(routine?.adaptive));
  const preferredDayDefaults = new Set(
    (draft ? draftStrings(draft, "preferredDays", []) : (routine?.adaptive?.preferredDays ?? []).map(String)).map(Number),
  );
  const avoidDayDefaults = new Set(
    (draft ? draftStrings(draft, "avoidDays", []) : (routine?.adaptive?.avoidDays ?? []).map(String)).map(Number),
  );

  if (proposal) {
    return (
      <div className="sheet-backdrop">
        <section className="add-sheet" role="dialog" aria-modal="true" aria-labelledby="routine-proposal-title">
          <header className="sheet-header">
            <div>
              <p className="eyebrow">Review</p>
              <h2 id="routine-proposal-title">Check routine changes</h2>
            </div>
            <button type="button" onClick={closeSheet} aria-label="Close" disabled={applying}>
              <X aria-hidden="true" size={21} />
            </button>
          </header>
          <div className={styles.proposalReview}>
            <div className={styles.proposalSafety}>
              <ShieldCheck aria-hidden="true" size={18} />
              <span>Nothing has changed yet. LifeOS will apply only what you see here.</span>
            </div>
            {proposal.mutations.map((change) => (
              <div className={styles.proposalChange} key={`${change.entityType}:${change.entityId}`}>
                <Repeat2 aria-hidden="true" size={18} />
                <div>
                  <small>{change.before ? "Update routine" : "New routine"}</small>
                  <strong>{(() => {
                    const item = change.after ?? change.before;
                    return item && "title" in item ? item.title : "Routine change";
                  })()}</strong>
                  <p>{change.reason}</p>
                </div>
              </div>
            ))}
            {formError && <p className={styles.formError} role="alert">{formError}</p>}
            <div className="form-actions">
              <button type="button" className="button-secondary" onClick={() => setProposal(null)} disabled={applying}>
                <ArrowLeft aria-hidden="true" size={15} /> Edit details
              </button>
              <span className={styles.spacer} />
              <button type="button" className="button-secondary" onClick={closeSheet} disabled={applying}>Cancel</button>
              {proposal.status === "ready_for_review" && (
                <button type="button" className="button-primary" onClick={() => void handleApply()} disabled={applying}>
                  {applying ? "Applying…" : "Apply changes"}
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !submitting && closeSheet()}>
      <section className="add-sheet" role="dialog" aria-modal="true" aria-labelledby="routine-sheet-title">
        <header className="sheet-header">
          <div>
            <p className="eyebrow">Routine</p>
            <h2 id="routine-sheet-title">{routine ? "Edit routine" : "New routine"}</h2>
          </div>
          <button type="button" onClick={closeSheet} aria-label="Close routine editor" disabled={submitting}>
            <X aria-hidden="true" size={21} />
          </button>
        </header>

        <form
          className="item-form"
          onSubmit={handleSubmit}
          onChange={(event) => persistDraft(event.currentTarget)}
          noValidate
          key={`${routine?.id ?? "new-routine"}-${draftVersion}`}
        >
          <label className="field field-title">
            <span>Title</span>
            <input
              name="title"
              autoFocus
              required
              defaultValue={draftString(draft, "title", routine?.title ?? "")}
              placeholder="Upper body workout"
            />
          </label>

          <label className={styles.activeToggle}>
            <input type="checkbox" name="active" defaultChecked={draftHas(draft, "active", routine?.active ?? true)} />
            <span>
              <strong>Active</strong>
              <small>Only active routines are considered by Plan My Day.</small>
            </span>
          </label>

          <fieldset className={styles.days}>
            <legend>Eligible days</legend>
            <div>
              {DAYS.map((day) => (
                <label key={day.value} title={day.long}>
                  <input
                    type="checkbox"
                    name="daysOfWeek"
                    value={day.value}
                    defaultChecked={selectedDays.has(day.value)}
                  />
                  <span>{day.short}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="form-row form-row-three">
            <label className="field">
              <span>Preferred start</span>
              <input
                type="time"
                name="preferredStart"
                defaultValue={draftString(draft, "preferredStart", routine?.preferredWindow.start ?? "07:00")}
                required
              />
            </label>
            <label className="field">
              <span>Preferred end</span>
              <input
                type="time"
                name="preferredEnd"
                defaultValue={draftString(draft, "preferredEnd", routine?.preferredWindow.end ?? "08:00")}
                required
              />
            </label>
            <label className="field">
              <span>Estimate</span>
              <input
                type="number"
                name="estimatedMinutes"
                min={5}
                step={5}
                defaultValue={draftString(draft, "estimatedMinutes", String(routine?.estimatedMinutes ?? 30))}
                required
              />
            </label>
          </div>

          <fieldset className="scheduling-type">
            <legend>Scheduling type</legend>
            {(["fixed", "flexible", "optional"] as SchedulingType[]).map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="schedulingType"
                  value={type}
                  defaultChecked={selectedSchedulingType === type}
                />
                <span>
                  <i data-type={type} />
                  <strong>{type.charAt(0).toUpperCase() + type.slice(1)}</strong>
                  <small>
                    {type === "fixed" ? "Use preferred window" : type === "flexible" ? "Can shift" : "Skip if full"}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>

          <section className={styles.adaptivePanel} aria-labelledby="adaptive-routine-title">
            <label className={styles.activeToggle}>
              <input type="checkbox" name="adaptiveEnabled" defaultChecked={adaptiveDefault} />
              <span>
                <strong id="adaptive-routine-title"><Sparkles aria-hidden="true" size={14} /> Smart weekly placement</strong>
                <small>Use a weekly target and recovery spacing instead of treating every eligible day as required.</small>
              </span>
            </label>

            <div className={styles.adaptiveFields}>
              <div className="form-row">
                <label className="field">
                  <span>Target per week</span>
                  <input
                    type="number"
                    name="timesPerWeek"
                    min={1}
                    max={7}
                    step={1}
                    defaultValue={draftString(draft, "timesPerWeek", String(routine?.adaptive?.timesPerWeek ?? 3))}
                  />
                </label>
                <label className="field">
                  <span>Recovery hours</span>
                  <input
                    type="number"
                    name="recoveryHours"
                    min={0}
                    max={168}
                    step={1}
                    defaultValue={draftString(draft, "recoveryHours", String(routine?.adaptive?.recoveryHours ?? 24))}
                  />
                </label>
              </div>

              <fieldset className={styles.days}>
                <legend>Prefer these days</legend>
                <div>
                  {DAYS.map((day) => (
                    <label key={`preferred-${day.value}`} title={`Prefer ${day.long}`}>
                      <input
                        type="checkbox"
                        name="preferredDays"
                        value={day.value}
                        defaultChecked={preferredDayDefaults.has(day.value)}
                      />
                      <span>{day.short}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className={`${styles.days} ${styles.avoidDays}`}>
                <legend>Avoid these days</legend>
                <div>
                  {DAYS.map((day) => (
                    <label key={`avoid-${day.value}`} title={`Avoid ${day.long}`}>
                      <input
                        type="checkbox"
                        name="avoidDays"
                        value={day.value}
                        defaultChecked={avoidDayDefaults.has(day.value)}
                      />
                      <span>{day.short}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </section>

          <label className="field">
            <span>Notes <small>optional</small></span>
            <textarea
              name="notes"
              rows={3}
              defaultValue={draftString(draft, "notes", routine?.notes ?? "")}
              placeholder="Context or instructions for this routine"
            />
          </label>

          {formError && <p className={styles.formError} role="alert">{formError}</p>}

          <div className="form-actions">
            <button type="button" className="button-secondary" onClick={closeSheet} disabled={submitting}>Cancel</button>
            <button type="submit" className="button-primary" disabled={submitting}>
              <Repeat2 aria-hidden="true" size={16} />
              {submitting ? "Saving…" : routine ? "Save routine" : "Add routine"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}