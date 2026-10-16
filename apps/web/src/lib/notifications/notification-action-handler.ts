import type {
  ApplyLifeChangeProposalResponse,
  AtomicLifeOSIntent,
  LifeChangeProposal,
  LifeOSCommand,
} from "@lifeos/commands";
import type { LifeOSSnapshot, WorkSession } from "@lifeos/core";
import { planningWindowForDate } from "@/lib/planning/plan-preview-client";
import { planningRulesForPreferences, type LifeOSPreferences } from "@/lib/preferences/preferences";
import {
  createNotificationActionCommand,
  isNotificationActionValidForKind,
  isNotificationActionValidForSession,
  workSessionNotificationVersion,
  type NotificationActionHandoff,
} from "./notification-actions";
import { planAttentionFingerprint } from "./notification-coordinator";

export type NotificationActionResult =
  | { kind: "context"; session: WorkSession; message: string }
  | { kind: "defer"; session: WorkSession; message: string }
  | { kind: "review"; session: WorkSession; proposal: LifeChangeProposal; message: string }
  | { kind: "applied"; session: WorkSession; result: ApplyLifeChangeProposalResponse; message: string }
  | { kind: "stale"; session?: WorkSession; message: string };

export interface NotificationActionDependencies {
  snapshot: LifeOSSnapshot;
  preferences: LifeOSPreferences;
  now?: () => Date;
  propose(command: LifeOSCommand): Promise<LifeChangeProposal>;
  apply(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
}

function taskTitle(snapshot: LifeOSSnapshot, session: WorkSession): string {
  return snapshot.tasks.find((task) => task.id === session.taskId)?.title ?? "this work session";
}

function staleMessage(snapshot: LifeOSSnapshot, session: WorkSession | undefined): string {
  if (!session) return "That notification is out of date because this work session no longer exists.";
  const title = taskTitle(snapshot, session);
  if (session.status === "in_progress") return `${title} is already in progress. Current actions are shown below.`;
  if (session.status === "completed") return `${title} is already complete.`;
  if (session.status === "skipped") return `${title} was already skipped.`;
  if (session.status === "cancelled") return `${title} is no longer on the active schedule.`;
  return `${title} changed after this notification was sent. Current actions are shown below.`;
}

function replanIntent(
  now: Date,
  session: WorkSession,
  preferences: LifeOSPreferences,
): AtomicLifeOSIntent {
  const currentWindow = planningWindowForDate(now);
  const sessionStartMs = Date.parse(session.plannedStart);
  const sessionStart = new Date(sessionStartMs);
  const sessionIsFuture = sessionStartMs >= Date.parse(currentWindow.end);
  const window = sessionIsFuture ? planningWindowForDate(sessionStart) : currentWindow;
  const current = now.toISOString();
  if (Date.parse(current) > Date.parse(window.start) && Date.parse(current) < Date.parse(window.end)) {
    window.start = current;
  }
  return {
    kind: "replan_schedule",
    window,
    rules: planningRulesForPreferences(preferences),
  };
}

function intentForAction(
  handoff: NotificationActionHandoff,
  session: WorkSession,
  now: Date,
  preferences: LifeOSPreferences,
): { intent: AtomicLifeOSIntent; summary: string } | undefined {
  if (handoff.action === "start") return {
    intent: { kind: "start_work_session", workSessionId: handoff.workSessionId },
    summary: "Start this work session from its LifeOS notification.",
  };
  if (handoff.action === "complete") return {
    intent: { kind: "complete_work_session", workSessionId: handoff.workSessionId },
    summary: "Complete this work session from its LifeOS notification.",
  };
  if (handoff.action === "skip") return {
    intent: { kind: "skip_work_session", workSessionId: handoff.workSessionId },
    summary: "Skip this work session from its LifeOS notification.",
  };
  if (handoff.action === "replan") return {
    intent: replanIntent(now, session, preferences),
    summary: "Replan the remaining bounded schedule after notification drift.",
  };
  return undefined;
}

export async function handleNotificationAction(
  handoff: NotificationActionHandoff,
  dependencies: NotificationActionDependencies,
): Promise<NotificationActionResult> {
  const now = (dependencies.now ?? (() => new Date()))();
  const session = dependencies.snapshot.workSessions.find((item) => item.id === handoff.workSessionId);
  if (!session || !isNotificationActionValidForSession(handoff.action, session)) {
    return { kind: "stale", session, message: staleMessage(dependencies.snapshot, session) };
  }
  if (
    handoff.action !== "open"
    && (
      !handoff.notificationIssuedAt
      || !handoff.validUntil
      || now.getTime() >= Date.parse(handoff.validUntil)
      || !isNotificationActionValidForKind(handoff.action, handoff.notificationKind)
      || handoff.workSessionVersion !== workSessionNotificationVersion(session)
      || (
        handoff.notificationKind === "plan_attention"
        && handoff.contextVersion !== planAttentionFingerprint(dependencies.snapshot)
      )
    )
  ) {
    return { kind: "stale", session, message: staleMessage(dependencies.snapshot, session) };
  }
  const title = taskTitle(dependencies.snapshot, session);
  if (handoff.action === "open") return {
    kind: "context",
    session,
    message: `Opened the current LifeOS context for ${title}.`,
  };
  if (handoff.action === "move_later") return {
    kind: "defer",
    session,
    message: `Choose when ${title} can happen. LifeOS will determine the exact placement.`,
  };

  const commandInput = intentForAction(handoff, session, now, dependencies.preferences);
  if (!commandInput) return { kind: "stale", session, message: staleMessage(dependencies.snapshot, session) };
  const proposal = await dependencies.propose(createNotificationActionCommand(
    handoff,
    commandInput.intent,
    commandInput.summary,
    now.toISOString(),
  ));
  if (proposal.risk.confirmation === "required") return {
    kind: "review",
    session,
    proposal,
    message: `Review LifeOS's deterministic change for ${title}.`,
  };
  const result = await dependencies.apply(proposal.id);
  return {
    kind: "applied",
    session,
    result,
    message: result.summary,
  };
}
