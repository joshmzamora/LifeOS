import type { AtomicLifeOSIntent, LifeChangeProposal } from "@lifeos/commands";

/**
 * Keep coordinator auto-apply narrow: routine proposal-approved mutations remain
 * automatic, and a create-event command may skip review only when the proposal
 * creates event entities exclusively and has no scheduler side effects.
 */
export function shouldAutoApplyCoordinatorProposal(
  proposal: LifeChangeProposal,
  intent: AtomicLifeOSIntent,
): boolean {
  if (proposal.risk.confirmation === "not_required") return true;
  if (intent.kind !== "create_event" || !proposal.risk.reversible || proposal.schedulerActions.length > 0) return false;
  return proposal.mutations.length > 0 && proposal.mutations.every((change) =>
    change.entityType === "event" && change.before === null && change.after !== null);
}

export function coordinatorAppliedSummary(intent: AtomicLifeOSIntent, fallback: string): string {
  if (intent.kind !== "create_event" || !intent.event.title || !intent.event.start) return fallback;
  const start = new Date(intent.event.start);
  if (!Number.isFinite(start.getTime())) return fallback;
  const date = start.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  const startTime = start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const end = intent.event.end ? new Date(intent.event.end) : undefined;
  const endTime = end && Number.isFinite(end.getTime())
    ? end.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : undefined;
  return `Added ${intent.event.title} · ${date} · ${startTime}${endTime ? `–${endTime}` : ""}.`;
}
