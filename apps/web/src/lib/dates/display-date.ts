/** Calendar-day labels avoid duration arithmetic across daylight-saving changes. */
export function displayDate(date: Date, now = new Date()): string {
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (date.toDateString() === now.toDateString()) return "Today";
  if (date.toDateString() === tomorrow.toDateString()) return "Tomorrow";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" as const } : {}) });
}
