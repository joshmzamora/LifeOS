import type { EventInput } from "@/lib/items/item-operations";
import type { RoutineInput } from "@/lib/routines/routine-operations";

export interface PersonalLifeOSProfile {
  id: string;
  label: string;
  version: number;
  events: EventInput[];
  routines: RoutineInput[];
  /** Titles LifeOS once added by itself and now removes from the saved calendar, once. */
  retired?: { events: string[]; routines: string[] };
}

const FALL_2026_END = "2026-12-09T23:59:59-06:00";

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
  version: 3,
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
  routines: [],
  retired: {
    events: ["Sleep · target", "OPEN / FLEX · do not prebook"],
    routines: [
      "Morning launch",
      "Lunch",
      "Dinner",
      "Dallas College Calculus III · Online coursework",
      "Dallas College Calculus III · Weekly catch-up",
      "Class lock-in · 15 minute review",
      "Engineering study · MWF",
      "Engineering study · Tue/Thu",
      "Academic rescue / office hours",
      "Engineering / research opportunity block",
      "Career capital",
      "Gym · Upper A",
      "Gym · Lower A",
      "Gym · Upper B",
      "Gym · Lower B",
      "Cardio / recovery",
      "Life admin",
      "Food reset",
      "Weekly review + plan",
      "UTD opportunity scan",
      "Social / campus life",
      "Prep tomorrow",
    ],
  },
};
