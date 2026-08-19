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
