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

function intentWallClock(value: string): { date: string; time: string } | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const wallClock = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)));
  if (!Number.isFinite(wallClock.getTime())) return null;
  return {
    date: wallClock.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }),
    time: wallClock.toLocaleTimeString("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }),
  };
}

export function coordinatorAppliedSummary(intent: AtomicLifeOSIntent, fallback: string): string {
  if (intent.kind !== "create_event" || !intent.event.title || !intent.event.start) return fallback;
  const start = intentWallClock(intent.event.start);
  if (!start) return fallback;
  const end = intent.event.end ? intentWallClock(intent.event.end) : null;
  return `Added ${intent.event.title} · ${start.date} · ${start.time}${end ? `–${end.time}` : ""}.`;
}
