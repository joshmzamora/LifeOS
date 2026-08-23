import type { EventInput } from "@/lib/items/item-operations";

const FALL_2026_END = "2026-12-09T23:59:59-06:00";

function weekly(daysOfWeek: number[]) {
  return {
    frequency: "weekly" as const,
    interval: 1,
    daysOfWeek,
    until: FALL_2026_END,
  };
}

export const JOSH_FALL_2026_CLASS_EVENTS: EventInput[] = [
  {
    title: "ECS 1210 · Foundations of Engineering and CS I",
    start: "2026-08-24T10:00:00-05:00",
    end: "2026-08-24T11:15:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([1, 3]),
    notes: "Section 006 · Location: ECSS 2.303\nFall 2026 · Joel Ramirez.",
  },
  {
    title: "LIT 1311 · Introduction to Literary Studies",
    start: "2026-08-24T14:30:00-05:00",
    end: "2026-08-24T15:45:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([1, 3]),
    notes: "Section 0W1 · No Meeting Room\nFall 2026 · Peter J Ingrao.",
  },
  {
    title: "ENTP 4V00.502 · Innovation & Entrepreneurship Scholars I",
    start: "2026-08-24T17:00:00-05:00",
    end: "2026-08-24T17:50:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([1]),
    notes: "Section 502 · Location: JSOM 2.804\nFall 2026 · Tahir Hussain.",
  },
  {
    title: "ENGR 2300 · Linear Algebra for Engineers",
    start: "2026-08-25T08:30:00-05:00",
    end: "2026-08-25T09:45:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([2, 4]),
    notes: "Section 501 · Location: ECSN 2.126\nFall 2026 · Bogdan Vasile Antohe.",
  },
  {
    title: "PHYS 2325 · Mechanics",
    start: "2026-08-25T14:30:00-05:00",
    end: "2026-08-25T15:45:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([2, 4]),
    notes: "Section 003 · Location: SCI 1.220\nFall 2026 · Mustapha Ishak-Boushaki.",
  },
  {
    title: "ENGR 2300 · Tuesday evening meeting",
    start: "2026-08-25T19:00:00-05:00",
    end: "2026-08-25T19:50:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([2]),
    notes: "Section 501 · Location: ECSN 2.126\nFall 2026 · Bogdan Vasile Antohe.",
  },
  {
    title: "ECS 1100 · Introduction to Engineering and CS",
    start: "2026-08-26T17:30:00-05:00",
    end: "2026-08-26T18:45:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([3]),
    notes: "Section 501 · Location: ECSW 3.315\nFall 2026 · Andrea Castillo, Robert Gregg.",
  },
  {
    title: "PHYS 2125 · Physics Laboratory I",
    start: "2026-08-27T19:00:00-05:00",
    end: "2026-08-27T21:45:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([4]),
    notes: "Section 601 · Location: SCI 1.119\nFall 2026 · Roger Kadala, Amena Khan.",
  },
  {
    title: "HONS 3199 · Honors College",
    start: "2026-08-28T11:00:00-05:00",
    end: "2026-08-28T11:50:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([5]),
    notes: "Section H13 · Location: JO 3.536\nFall 2026 · Katrina Rushing.",
  },
  {
    title: "PHYS 2325 · Friday meeting",
    start: "2026-08-28T15:30:00-05:00",
    end: "2026-08-28T16:20:00-05:00",
    category: "UT Dallas",
    schedulingType: "fixed",
    recurrence: weekly([5]),
    notes: "Section 202 · Location: SCI 1.210\nFall 2026 · Mustapha Ishak-Boushaki.",
  },
];
