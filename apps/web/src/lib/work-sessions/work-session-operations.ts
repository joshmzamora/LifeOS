import { plannedWorkSessionMinutes, type WorkSession } from "@lifeos/core";

export function startWorkSessionEntity(session: WorkSession, startedAt: string): WorkSession {
  if (session.status === "in_progress") return session;
  if (session.status !== "planned") {
    throw new RangeError(`A ${session.status} work session cannot be started.`);
  }
  return {
    ...session,
    status: "in_progress",
    actual: { ...session.actual, startedAt },
    updatedAt: startedAt,
  };
}

export function completeWorkSessionEntity(
  session: WorkSession,
  completedAt: string,
  actualMinutes?: number,
): WorkSession {
  if (session.status === "completed") return session;
  if (session.status !== "planned" && session.status !== "in_progress") {
    throw new RangeError(`A ${session.status} work session cannot be completed.`);
  }
  const started = session.actual?.startedAt ? Date.parse(session.actual.startedAt) : Number.NaN;
  const completed = Date.parse(completedAt);
  const elapsed = Number.isFinite(started) && Number.isFinite(completed) && completed >= started
    ? Math.max(1, Math.round((completed - started) / 60_000))
    : plannedWorkSessionMinutes(session);
  return {
    ...session,
    status: "completed",
    actual: {
      ...session.actual,
      completedAt,
      actualMinutes: actualMinutes ?? elapsed,
    },
    updatedAt: completedAt,
  };
}

export function skipWorkSessionEntity(
  session: WorkSession,
  skippedAt: string,
  reason?: string,
): WorkSession {
  if (session.status === "skipped") return session;
  if (session.status !== "planned") {
    throw new RangeError(`A ${session.status} work session cannot be skipped.`);
  }
  return {
    ...session,
    status: "skipped",
    statusReason: reason?.trim() || "Skipped by the user.",
    updatedAt: skippedAt,
  };
}

export function cancelWorkSessionEntity(
  session: WorkSession,
  cancelledAt: string,
  reason: string,
): WorkSession {
  if (session.status !== "planned") return session;
  return {
    ...session,
    status: "cancelled",
    statusReason: reason,
    updatedAt: cancelledAt,
  };
}

export function moveWorkSessionEntity(
  session: WorkSession,
  placement: {
    start: string;
    end: string;
    planFingerprint: string;
    planningWindow: WorkSession["planningWindow"];
    timeZone?: string;
    schedulerReason: string;
    provenance: WorkSession["provenance"];
  },
  updatedAt: string,
): WorkSession {
  if (session.status !== "planned") {
    throw new RangeError(`A ${session.status} work session cannot be moved.`);
  }
  return {
    ...session,
    plannedStart: placement.start,
    plannedEnd: placement.end,
    planFingerprint: placement.planFingerprint,
    planningWindow: placement.planningWindow,
    timeZone: placement.timeZone ?? session.timeZone,
    schedulerReason: placement.schedulerReason,
    provenance: placement.provenance,
    statusReason: undefined,
    updatedAt,
  };
}
