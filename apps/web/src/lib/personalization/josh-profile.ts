import type { EventInput } from "@/lib/items/item-operations";
import type { RoutineInput } from "@/lib/routines/routine-operations";

export interface PersonalLifeOSProfile {
  id: string;
  label: string;
  version: number;
  events: EventInput[];
  routines: RoutineInput[];
}

const FALL_2026_END = "2026-12-09T23:59:59-06:00";
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

function weekly(daysOfWeek: number[]) {
  return {
    frequency: "weekly" as const,
    interval: 1,
    daysOfWeek,
    until: FALL_2026_END,
  };
}

export const JOSH_PROFILE: PersonalLifeOSProfile = {
  id: "josh",
  label: "Josh",
  version: 1,
  events: [
    {
      title: "ECS 1210 · Foundations of Engineering and CS I",
      start: "2026-08-24T10:00:00-05:00",
      end: "2026-08-24T10:50:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1, 3, 5]),
      notes: "Fall 2026 · Professor Kevin Luong.",
    },
    {
      title: "LIT 1311 · Introduction to Literary Studies",
      start: "2026-08-25T10:00:00-05:00",
      end: "2026-08-25T11:15:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([2, 4]),
      notes: "Fall 2026 · Professor Michelle Egan.",
    },
    {
      title: "ENGR 2300 · Linear Algebra for Engineers",
      start: "2026-08-24T11:30:00-05:00",
      end: "2026-08-24T12:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1, 3]),
      notes: "Location: ECSW 1.315\nFall 2026.",
    },
    {
      title: "PHYS 2325 · Mechanics",
      start: "2026-08-25T14:30:00-05:00",
      end: "2026-08-25T15:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([2, 4]),
      notes: "Location: SCI 1.220\nFall 2026 · Professor Mustapha Ishak-Boushaki.",
    },
    {
      title: "ECS 1100 · Introduction to Engineering and CS",
      start: "2026-08-26T17:30:00-05:00",
      end: "2026-08-26T18:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([3]),
      notes: "Location: ECSW 1.315\nFall 2026.",
    },
    {
      title: "PHYS 2125 · Physics Laboratory I",
      start: "2026-08-27T19:00:00-05:00",
      end: "2026-08-27T21:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([4]),
      notes: "Location: SCI 1.119\nFall 2026.",
    },
    {
      title: "HONS 3199 · Honors College",
      start: "2026-08-28T11:00:00-05:00",
      end: "2026-08-28T11:50:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([5]),
      notes: "Location: JO 3.536\nFall 2026 · Katrina Rushing.",
    },
    {
      title: "PHYS 2325 · Friday meeting",
      start: "2026-08-28T15:30:00-05:00",
      end: "2026-08-28T16:20:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([5]),
      notes: "Location: SCI 1.210\nFall 2026.",
    },
    {
      title: "ENTP 4V00.502 · Innovation & Entrepreneurship Scholars I",
      start: "2026-08-24T17:00:00-05:00",
      end: "2026-08-24T17:50:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1]),
      notes: "Location: JSOM 2.804\nFall 2026 · Class #90385.",
    },
  ],
  routines: [
    {
      title: "Lunch",
      active: true,
      daysOfWeek: EVERY_DAY,
      preferredWindow: { start: "11:30", end: "13:30" },
      estimatedMinutes: 45,
      schedulingType: "flexible",
      notes: "Protect a real meal between classes and study blocks.",
    },
    {
      title: "Dinner",
      active: true,
      daysOfWeek: EVERY_DAY,
      preferredWindow: { start: "17:30", end: "19:30" },
      estimatedMinutes: 60,
      schedulingType: "flexible",
      notes: "Move around evening classes when needed.",
    },
    {
      title: "Engineering study · MWF",
      active: true,
      daysOfWeek: [1, 3, 5],
      preferredWindow: { start: "13:00", end: "15:15" },
      estimatedMinutes: 120,
      schedulingType: "flexible",
      notes: "Primary problem-set and assignment block after morning classes.",
    },
    {
      title: "Engineering study · Tue/Thu",
      active: true,
      daysOfWeek: [2, 4],
      preferredWindow: { start: "11:30", end: "14:15" },
      estimatedMinutes: 120,
      schedulingType: "flexible",
      notes: "Use the gap before afternoon physics for focused work.",
    },
    {
      title: "Gym · Upper A",
      active: true,
      daysOfWeek: [1],
      preferredWindow: { start: "15:30", end: "16:50" },
      estimatedMinutes: 75,
      schedulingType: "flexible",
      notes: "Upper-body lifting before the Monday evening block.",
    },
    {
      title: "Gym · Lower A",
      active: true,
      daysOfWeek: [2],
      preferredWindow: { start: "16:00", end: "17:30" },
      estimatedMinutes: 75,
      schedulingType: "flexible",
      notes: "Lower-body lifting after afternoon class.",
    },
    {
      title: "Gym · Upper B",
      active: true,
      daysOfWeek: [4],
      preferredWindow: { start: "16:00", end: "17:30" },
      estimatedMinutes: 75,
      schedulingType: "flexible",
      notes: "Upper-body lifting before Thursday evening lab.",
    },
    {
      title: "Gym · Lower B",
      active: true,
      daysOfWeek: [6],
      preferredWindow: { start: "11:00", end: "12:30" },
      estimatedMinutes: 75,
      schedulingType: "flexible",
      notes: "Weekend lower-body session without competing with class time.",
    },
    {
      title: "Cardio / recovery",
      active: true,
      daysOfWeek: [3, 5],
      preferredWindow: { start: "16:00", end: "17:30" },
      estimatedMinutes: 30,
      schedulingType: "optional",
      notes: "Easy cardio, walking, or recovery on non-lifting days.",
    },
    {
      title: "Weekly review + plan",
      active: true,
      daysOfWeek: [0],
      preferredWindow: { start: "15:00", end: "17:00" },
      estimatedMinutes: 90,
      schedulingType: "flexible",
      notes: "Review the coming week, assignments, exams, and priorities.",
    },
    {
      title: "Prep tomorrow",
      active: true,
      daysOfWeek: [1, 2, 3, 4, 5],
      preferredWindow: { start: "21:15", end: "22:00" },
      estimatedMinutes: 20,
      schedulingType: "optional",
      notes: "Pack, check the next day, and clear small loose ends.",
    },
  ],
};
