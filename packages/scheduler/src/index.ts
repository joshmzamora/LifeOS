import type { Event, Routine, Task } from "@lifeos/core";

export interface SchedulerWindow {
  start: string;
  end: string;
}

export interface SchedulerRules {
  dayStartsAt: string;
  dayEndsAt: string;
  minimumBreakMinutes: number;
  workingWindows: Record<number, SchedulerWindow[]>;
}

export interface SchedulerInput {
  window: SchedulerWindow;
  events: Event[];
  tasks: Task[];
  routines: Routine[];
  rules: SchedulerRules;
}

export interface ProposedTimeBlock {
  id: string;
  entityId: string;
  entityType: "task" | "routine";
  start: string;
  end: string;
  reason: string;
}

export interface SchedulePlan {
  generatedAt: string;
  inputFingerprint: string;
  blocks: ProposedTimeBlock[];
  unscheduledEntityIds: string[];
}

export interface DeterministicScheduler {
  createPlan(input: SchedulerInput): SchedulePlan;
}

export const DEFAULT_SCHEDULER_RULES: SchedulerRules = {
  dayStartsAt: "07:00",
  dayEndsAt: "22:00",
  minimumBreakMinutes: 10,
  workingWindows: {},
};

// The first scheduling implementation belongs here. It must be deterministic:
// identical data and rules produce an identical plan, with no AI in the loop.
