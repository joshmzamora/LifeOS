import type { Event as LifeOSEvent } from "@lifeos/core";
import { expandEvents } from "@/lib/dates/calendar";
import { getPersonalProfile, resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";
import { WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";

export type ProfileId = "josh" | "joel" | "arav";

type ComparableEvent = {
  title: string;
  start: string;
  end: string;
  category?: string;
  notes?: string;
  recurrence?: unknown;
};

export type DayEvent = {
  key: string;
  title: string;
  start: Date;
  end: Date;
  category?: string;
  notes?: string;
};

export type DaySchedules = Record<ProfileId, DayEvent[]>;

export const PROFILE_IDS: ProfileId[] = ["josh", "joel", "arav"];

export const PROFILE_LABELS: Record<ProfileId, string> = {
  josh: "Josh",
  joel: "Joel",
  arav: "Arav",
};

const PROFILE_EVENTS: Record<ProfileId, ComparableEvent[]> = {
  josh: getPersonalProfile("josh").events,
  joel: getPersonalProfile("joel").events,
  arav: getPersonalProfile("arav").events,
};

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

export function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

export function addDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

export function selectedCalendarDate(): Date {
  const root = weekRoot();
  if (!root) return startOfDay(new Date());

  const tabs = Array.from(
    root.querySelectorAll<HTMLButtonElement>('section[aria-label="Week calendar"] button[class*="dayTab"]'),
  );
  if (tabs.length !== 7) return startOfDay(new Date());

  const selectedIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.dataset.selected === "true" || tab.getAttribute("aria-pressed") === "true"),
  );
  const firstDayNumber = Number(tabs[0]?.querySelector("strong")?.textContent);
  if (!Number.isFinite(firstDayNumber)) return startOfDay(new Date());

  const title = root.querySelector<HTMLElement>("header h1");
  const range = root.querySelector<HTMLElement>('header [class*="range"]');
  const titleText = `${title?.dataset.outlookMobileMonth ?? title?.textContent ?? ""} ${range?.textContent ?? ""}`.toLowerCase();
  const monthIndex = MONTHS.findIndex((month) => titleText.includes(month));

  let year = Number(titleText.match(/\b(20\d{2})\b/)?.[1]);
  if (!Number.isFinite(year)) {
    try {
      const storedAnchor = profileSessionStorage().getItem("lifeos.week-anchor.v1");
      const anchor = storedAnchor ? new Date(storedAnchor) : null;
      if (anchor && Number.isFinite(anchor.getTime())) year = anchor.getFullYear();
    } catch {
      // Fall back to the current year below.
    }
  }
  if (!Number.isFinite(year)) year = new Date().getFullYear();

  const first = new Date(
    year,
    monthIndex >= 0 ? monthIndex : new Date().getMonth(),
    firstDayNumber,
  );
  first.setHours(0, 0, 0, 0);
  return addDays(first, selectedIndex);
}

export function currentProfileId(): ProfileId {
  try {
    const id = resolvePersonalProfile(profileLocalStorage())?.id;
    return PROFILE_IDS.includes(id as ProfileId) ? (id as ProfileId) : "josh";
  } catch {
    return "josh";
  }
}

function profileWorkspaceId(profileId: ProfileId): string | null {
  try {
    const value = profileLocalStorage().getItem(`lifeos.profile-workspace.${profileId}.v1`);
    return value && WORKSPACE_ID_PATTERN.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function emptySchedules(): DaySchedules {
  return { josh: [], joel: [], arav: [] };
}

function normalizeExpandedEvents(events: LifeOSEvent[], date: Date): DayEvent[] {
  const start = startOfDay(date);
  const end = addDays(start, 1);
  return expandEvents(events, start, end)
    .map((event) => ({
      key: event.occurrenceId,
      title: event.title,
      start: event.start,
      end: event.end,
      category: event.category,
      notes: event.notes,
    }))
    .filter((event) => event.end > start && event.start < end)
    .sort((left, right) => left.start.getTime() - right.start.getTime() || left.end.getTime() - right.end.getTime());
}

function recurrenceRecord(event: ComparableEvent): {
  frequency?: string;
  interval?: number;
  daysOfWeek?: number[];
  until?: string;
} | null {
  if (!event.recurrence || typeof event.recurrence !== "object") return null;
  return event.recurrence as {
    frequency?: string;
    interval?: number;
    daysOfWeek?: number[];
    until?: string;
  };
}

function recurringOccurrence(event: ComparableEvent, occurrenceDate: Date): DayEvent | null {
  const templateStart = new Date(event.start);
  const templateEnd = new Date(event.end);
  if (!Number.isFinite(templateStart.getTime()) || !Number.isFinite(templateEnd.getTime())) return null;

  const recurrence = recurrenceRecord(event);
  if (!recurrence) return null;

  const candidateDay = startOfDay(occurrenceDate);
  const firstDay = startOfDay(templateStart);
  if (candidateDay < firstDay) return null;

  const interval = Math.max(1, recurrence.interval ?? 1);
  const diffDays = Math.floor((candidateDay.getTime() - firstDay.getTime()) / 86_400_000);
  if (recurrence.frequency === "weekly") {
    if (recurrence.daysOfWeek && !recurrence.daysOfWeek.includes(candidateDay.getDay())) return null;
    if (Math.floor(diffDays / 7) % interval !== 0) return null;
  } else if (recurrence.frequency === "daily") {
    if (diffDays % interval !== 0) return null;
  } else {
    return null;
  }

  const start = new Date(candidateDay);
  start.setHours(
    templateStart.getHours(),
    templateStart.getMinutes(),
    templateStart.getSeconds(),
    templateStart.getMilliseconds(),
  );
  if (recurrence.until && start.getTime() > Date.parse(recurrence.until)) return null;

  const end = new Date(start.getTime() + Math.max(1, templateEnd.getTime() - templateStart.getTime()));
  return {
    key: `${event.title}-${start.toISOString()}`,
    title: event.title,
    start,
    end,
    category: event.category,
    notes: event.notes,
  };
}

function staticEventsForDay(events: ComparableEvent[], date: Date): DayEvent[] {
  const dayStart = startOfDay(date);
  const dayEnd = addDays(dayStart, 1);
  const result: DayEvent[] = [];

  for (const event of events) {
    if (recurrenceRecord(event)) {
      for (const occurrenceDate of [addDays(dayStart, -1), dayStart]) {
        const occurrence = recurringOccurrence(event, occurrenceDate);
        if (occurrence && occurrence.end > dayStart && occurrence.start < dayEnd) result.push(occurrence);
      }
      continue;
    }

    const start = new Date(event.start);
    const end = new Date(event.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) continue;
    if (end <= dayStart || start >= dayEnd) continue;
    result.push({
      key: `${event.title}-${start.toISOString()}`,
      title: event.title,
      start,
      end,
      category: event.category,
      notes: event.notes,
    });
  }

  return result.sort((left, right) => left.start.getTime() - right.start.getTime() || left.end.getTime() - right.end.getTime());
}

export async function profileEventsForDay(
  profileId: ProfileId,
  date: Date,
  active: boolean,
  onFallback?: () => void,
): Promise<DayEvent[]> {
  try {
    const workspaceId = active ? undefined : profileWorkspaceId(profileId) ?? undefined;
    if (!active && !workspaceId) {
      onFallback?.();
      return staticEventsForDay(PROFILE_EVENTS[profileId], date);
    }
    const snapshot = await new WorkerLifeOSRepository({ workspaceId }).getSnapshot();
    return normalizeExpandedEvents(snapshot.events, date);
  } catch {
    onFallback?.();
    return staticEventsForDay(PROFILE_EVENTS[profileId], date);
  }
}
