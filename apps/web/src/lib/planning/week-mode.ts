import type { LifeOSSnapshot } from "@lifeos/core";
import { summarizeWeekLoad, type DayLoad } from "./week-load";

export type WeekMode = "calendar" | "upcoming" | "workload";

export interface WeekWorkloadSummary {
  days: DayLoad[];
  overloadedDays: number;
  heavyDays: number;
  totalFixedMinutes: number;
  totalPlannedMinutes: number;
  openDeadlines: number;
}

export function createWeekWorkloadSummary(
  snapshot: LifeOSSnapshot,
  anchor: Date,
  weekStartsOn: 0 | 1 = 0,
): WeekWorkloadSummary {
  const days = summarizeWeekLoad(snapshot, anchor, weekStartsOn);
  return {
    days,
    overloadedDays: days.filter((day) => day.load === "overloaded").length,
    heavyDays: days.filter((day) => day.load === "heavy").length,
    totalFixedMinutes: days.reduce((sum, day) => sum + day.fixedMinutes, 0),
    totalPlannedMinutes: days.reduce((sum, day) => sum + day.plannedMinutes, 0),
    openDeadlines: days.reduce((sum, day) => sum + day.dueTasks, 0),
  };
}
