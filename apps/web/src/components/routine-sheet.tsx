"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal } from "@lifeos/commands";
import type { AdaptiveRoutinePolicy, Routine, SchedulingType } from "@lifeos/core";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { NewRoutineInput } from "@/lib/hooks/use-lifeos-store";
import {
  clearFormDraft,
  formDraftFromData,
  isStandaloneLifeOS,
  readFormDraft,
  routineDraftStorageKey,
  writeFormDraft,
  type FormDraft,
} from "@/lib/pwa/editor-recovery";
import { RoutineDetailsForm } from "./routine-details-form";
import { RoutineProposalReview } from "./routine-proposal-review";

interface RoutineSheetProps {
  open: boolean;
  routine?: Routine | null;
  onClose(): void;
  onPropose(input: NewRoutineInput): Promise<LifeChangeProposal>;
  onApplyProposal(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  onProposalApplied(result: ApplyLifeChangeProposalResponse): void;
}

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
    return (
    <RoutineDetailsForm
      routine={routine}
      draft={draft}
      draftVersion={draftVersion}
      submitting={submitting}
      formError={formError}
      onClose={closeSheet}
      onPersistDraft={persistDraft}
      onSubmit={handleSubmit}
    />
  );

}