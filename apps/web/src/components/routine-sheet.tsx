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

  if (proposal) {
    return (
      <RoutineProposalReview
        proposal={proposal}
        applying={applying}
        formError={formError}
        onClose={closeSheet}
        onEdit={() => setProposal(null)}
        onApply={() => void handleApply()}
      />
    );
  }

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
