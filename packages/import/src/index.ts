import type { RecurrenceRule, SchedulingType } from "@lifeos/core";

export type ImportSourceType = "screenshot" | "pdf" | "ics" | "manual" | "ai";

export interface ScheduleImportItem {
  id: string;
  title: string;
  type: "event" | "task" | "routine";
  recurrence?: RecurrenceRule;
  start?: string;
  end?: string;
  schedulingType: SchedulingType;
}

export interface ScheduleImportProposal {
  id: string;
  sourceType: ImportSourceType;
  createdAt: string;
  status: "draft" | "ready_for_review" | "accepted" | "rejected";
  items: ScheduleImportItem[];
  warnings: string[];
}

export interface ImportAdapter {
  readonly sourceType: ImportSourceType;
  createProposal(input: unknown): Promise<ScheduleImportProposal>;
}

// Import adapters only propose changes. A separate confirmation step must write
// accepted items to the LifeOS repository.
