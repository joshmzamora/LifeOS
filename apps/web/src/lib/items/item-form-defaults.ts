import { endOfDueDay } from "@/lib/dates/due-day";

function nextHalfHour(date: Date): Date {
  const result = new Date(date);
  result.setSeconds(0, 0);
  result.setMinutes(Math.ceil(result.getMinutes() / 30) * 30);
  if (result.getTime() <= date.getTime()) result.setMinutes(result.getMinutes() + 30);
  return result;
}

function sameLocalDate(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

/** The app can stay open for days, so a remembered day may already be over. */
export function currentOrLaterDay(selected: Date, now = new Date()): Date {
  return selected < now ? now : selected;
}

export function defaultEventTimes(
  initialDate: Date | undefined,
  initialEndDate: Date | undefined,
  now = new Date(),
): { start: Date; end: Date } {
  if (initialDate && initialEndDate) {
    return { start: new Date(initialDate), end: new Date(initialEndDate) };
  }

  if (!initialDate) {
    const start = nextHalfHour(now);
    return { start, end: new Date(start.getTime() + 60 * 60 * 1_000) };
  }

  const selectedDay = new Date(currentOrLaterDay(initialDate, now));
  selectedDay.setHours(0, 0, 0, 0);
  if (!sameLocalDate(selectedDay, now)) {
    const start = new Date(selectedDay);
    start.setHours(9, 0, 0, 0);
    return { start, end: new Date(start.getTime() + 60 * 60 * 1_000) };
  }

  const basis = new Date(selectedDay);
  basis.setHours(now.getHours(), now.getMinutes(), 0, 0);
  let start = nextHalfHour(basis);
  if (!sameLocalDate(start, selectedDay)) {
    start = new Date(selectedDay);
    start.setHours(23, 30, 0, 0);
  }
  return { start, end: new Date(start.getTime() + 60 * 60 * 1_000) };
}

export function timeInputValue(date: Date): string {
  return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
}

export function localDateTime(date: string, time: string): string {
  return new Date(`${date}T${time}:00`).toISOString();
}

export function taskDueFromDateInput(due: string): string | undefined {
  return due ? endOfDueDay(due) : undefined;
}
