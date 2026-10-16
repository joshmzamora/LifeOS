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

export const ARAV_PROFILE: PersonalLifeOSProfile = {
  id: "arav",
  label: "Arav",
  version: 1,
  events: [
    {
      title: "CHEM 1315 · HN1",
      start: "2026-08-24T09:00:00-05:00",
      end: "2026-08-24T09:50:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1, 3, 5]),
      notes: "CHEM-1315-HN1 · SLC 3.102 · John W Sibert · Fall 2026.",
    },
    {
      title: "CHEM 1115 · HN1",
      start: "2026-08-25T08:00:00-05:00",
      end: "2026-08-25T10:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([2]),
      notes: "CHEM-1115-HN1 · SLC 3.210 · John W Sibert · Fall 2026.",
    },
    {
      title: "STAT 3360 · 001",
      start: "2026-08-24T11:30:00-05:00",
      end: "2026-08-24T12:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1, 3]),
      notes: "STAT-3360-001 · HH 2.502 · Yuly Koshevnik · Fall 2026.",
    },
    {
      title: "BLAW 2301 · H01",
      start: "2026-08-25T11:30:00-05:00",
      end: "2026-08-25T12:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([2, 4]),
      notes: "BLAW-2301-H01 · JSOM 1.110 · Matthew Michael Polze · Fall 2026.",
    },
    {
      title: "ECON 2301 · 004",
      start: "2026-08-25T14:30:00-05:00",
      end: "2026-08-25T15:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([2, 4]),
      notes: "ECON-2301-004 · ECSS 2.412 · Maryam Ahmadi · Fall 2026.",
    },
    {
      title: "BUAN 3301 · 006",
      start: "2026-08-24T16:00:00-05:00",
      end: "2026-08-24T18:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([1]),
      notes: "BUAN-3301-006 · SOM 22.106 · Subrahmanyam Aditya Karanam · Fall 2026.",
    },
    {
      title: "Business Seminar",
      start: "2026-08-26T10:00:00-05:00",
      end: "2026-08-26T10:50:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: weekly([3]),
      notes: "Wednesday business seminar · 10:00 AM · Fall 2026. End time set to 10:50 AM because only the start time was provided.",
    },
  ],
  routines: [],
};
