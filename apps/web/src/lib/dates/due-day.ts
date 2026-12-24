/**
 * A task is due on a calendar day in Dallas, saved as the last instant of that day, so every device
 * shows the day that was picked. Saved values are never rewritten, only read.
 */
const dallasDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" });
const HOUR_MS = 3_600_000;

export function endOfDueDay(day: string): string {
  const end = Date.parse(`${day}T23:59:59.999Z`);
  // Five hours behind UTC in summer, six in winter.
  const summer = end + 5 * HOUR_MS;
  return new Date(dallasDay.format(summer + 1) === day ? end + 6 * HOUR_MS : summer).toISOString();
}

const days = new Map<number, string>();

/** The day that was picked, as YYYY-MM-DD. */
export function dueDay(due: number): string {
  let day = days.get(due);
  if (day === undefined) {
    // The app used to save the end of the day where the phone was. West of Dallas that is already the
    // next day here, but only an American midnight falls on these exact UTC times.
    const western = new Date(due).toISOString().match(/T0\d:59:59\.999Z$/);
    day = western ? new Date(due - 10 * HOUR_MS).toISOString().slice(0, 10) : dallasDay.format(due);
    if (days.size > 5000) days.clear();
    days.set(due, day);
  }
  return day;
}
