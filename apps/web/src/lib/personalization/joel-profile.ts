import type { PersonalLifeOSProfile } from "./josh-profile";

const FALL_2026_END = "2026-12-09T23:59:59-06:00";

function weekly(daysOfWeek: number[]) {
  return {
    frequency: "weekly" as const,
    interval: 1,
    daysOfWeek,
    until: FALL_2026_END,
  };
}

export const JOEL_PROFILE: PersonalLifeOSProfile = {
  id: "joel",
  label: "Joel",
  version: 2,
  events: [
    {
      title: "CHEM 1311 · General Chemistry I",
      start: "2026-08-24T09:00:00-05:00",
      end: "2026-08-24T09:50:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1, 3, 5]),
      notes: "CHEM-1311-001 · SCI 1.220 · Yu Huang · Fall 2026.",
    },
    {
      title: "PSY 2301 · Introduction to Psychology",
      start: "2026-08-25T08:30:00-05:00",
      end: "2026-08-25T09:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([2, 4]),
      notes: "PSY-2301-003 FN · 2.102 · Noah J Sasson · Fall 2026.",
    },
    {
      title: "NSC 3361 · Neuroscience",
      start: "2026-08-24T10:00:00-05:00",
      end: "2026-08-24T11:15:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1, 3]),
      notes: "NSC-3361-003 CRA · 12.110 · Lena Nguyen · Fall 2026.",
    },
    {
      title: "CHEM 1111 · General Chemistry Laboratory I",
      start: "2026-08-25T12:00:00-05:00",
      end: "2026-08-25T13:30:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([2]),
      notes: "CHEM-1111-120 SLC · 3.210 · Fall 2026.",
    },
    {
      title: "BBSU 1100 · Wednesday meeting",
      start: "2026-08-26T12:00:00-05:00",
      end: "2026-08-26T12:50:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([3]),
      notes: "BBSU-1100-326 SLC · 2.304 · Mariaa Annette Christma · Fall 2026.",
    },
    {
      title: "GOVT 2306 · State and Local Government",
      start: "2026-08-24T13:00:00-05:00",
      end: "2026-08-24T14:15:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1, 3]),
      notes: "GOVT-2306-HN1 AD · 2.238 · Douglas C Dow · Fall 2026.",
    },
    {
      title: "BBSU 1100 · Monday meeting",
      start: "2026-08-24T16:00:00-05:00",
      end: "2026-08-24T16:50:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1]),
      notes: "BBSU-1100-013 CR · 1.202 · Mariaa Annette Christma · Fall 2026.",
    },
  ],
  routines: [],
};
