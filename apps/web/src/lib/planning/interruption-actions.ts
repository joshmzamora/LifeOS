export type InterruptionAction = "done_early" | "running_late" | "skip" | "move" | "extend" | "need_more_time";

export interface InterruptionAdjustment {
  action: InterruptionAction;
  sessionId: string;
  minutes?: number;
  requestedAt: string;
}

export interface InterruptionImpact {
  preserveCompletedWork: boolean;
  replanRequired: boolean;
  notBefore?: string;
  extraMinutes?: number;
  message: string;
}

export function interruptionImpact(adjustment: InterruptionAdjustment): InterruptionImpact {
  switch (adjustment.action) {
    case "done_early":
      return {
        preserveCompletedWork: true,
        replanRequired: true,
        notBefore: adjustment.requestedAt,
        message: "Free the remaining block and reconsider the rest of the day.",
      };
    case "running_late":
      return {
        preserveCompletedWork: true,
        replanRequired: true,
        notBefore: adjustment.requestedAt,
        extraMinutes: Math.max(5, adjustment.minutes ?? 15),
        message: "Protect the current commitment and push flexible work later.",
      };
    case "extend":
    case "need_more_time":
      return {
        preserveCompletedWork: true,
        replanRequired: true,
        notBefore: adjustment.requestedAt,
        extraMinutes: Math.max(5, adjustment.minutes ?? 15),
        message: "Reserve more time for this work and rebuild downstream flexible blocks.",
      };
    case "skip":
      return {
        preserveCompletedWork: true,
        replanRequired: true,
        notBefore: adjustment.requestedAt,
        message: "Remove this session from today and decide whether it should move or disappear.",
      };
    case "move":
      return {
        preserveCompletedWork: true,
        replanRequired: true,
        notBefore: adjustment.requestedAt,
        message: "Find the next valid slot without disturbing fixed commitments.",
      };
  }
}
