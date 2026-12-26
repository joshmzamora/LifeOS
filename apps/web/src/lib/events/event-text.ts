/** How an event reads on screen. Times are Dallas times, whatever the phone's own zone is. */
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { dallasDay, daysAfter, isRunning, priceLabel } from "@/lib/events/picks";

const zone = { timeZone: "America/Chicago" } as const;
const clock = new Intl.DateTimeFormat("en-US", { ...zone, hour: "numeric", minute: "2-digit" });
const hourOfDay = new Intl.DateTimeFormat("en-US", { ...zone, hour: "numeric", hourCycle: "h23" });
const weekday = new Intl.DateTimeFormat("en-US", { ...zone, weekday: "short" });
const date = new Intl.DateTimeFormat("en-US", { ...zone, month: "short", day: "numeric" });
const long = new Intl.DateTimeFormat("en-US", { ...zone, weekday: "long", month: "long", day: "numeric" });
const DAY = 86_400_000;

export const clockText = (time: string) => clock.format(new Date(time)).replace(":00", "");
/** Noon keeps a plain date on its own day in every zone. */
const fromDay = (day: string) => new Date(`${day}T18:00:00Z`);

export function dayHeading(day: string, now: number): string {
  if (day === dallasDay(now)) return "Today";
  if (day === daysAfter(dallasDay(now), 1)) return "Tomorrow";
  return long.format(fromDay(day));
}

/** "Tonight · 7 PM", "Sat · 9 AM", "Jan 9 · All day", "From Jan 2", "Now · until 10 PM". */
export function whenText(event: UtdEventCandidate, now: number): string {
  const [start, end] = [Date.parse(event.start), Date.parse(event.end)];
  if (isRunning(event) && start > now) return `From ${dallasDay(start) === dallasDay(now) ? clockText(event.start) : date.format(new Date(start))}`;
  if (isRunning(event)) return `Until ${date.format(event.lastDay ? fromDay(event.lastDay) : new Date(end - 1))}`;
  if (start <= now && end > now && !event.allDay) return dallasDay(end) === dallasDay(now) || end - now < DAY / 2 ? `Now · until ${clockText(event.end)}` : "Now";
  const day = dallasDay(start);
  const today = day <= dallasDay(now);
  const evening = Number(hourOfDay.format(new Date(start))) >= 17;
  const name = today ? evening && !event.allDay ? "Tonight" : "Today"
    : day === daysAfter(dallasDay(now), 1) ? "Tomorrow"
      : start - now < 6 * DAY ? weekday.format(new Date(start)) : date.format(new Date(start));
  return `${name} · ${event.allDay ? "All day" : clockText(event.start)}`;
}

/** The full line of the event's own sheet. */
export function fullWhenText(event: UtdEventCandidate, now = Date.now()): string {
  const start = new Date(event.start);
  // An end at midnight belongs to the day before.
  const last = new Date(Date.parse(event.end) - 1);
  if (isRunning(event)) {
    const until = long.format(event.lastDay ? fromDay(event.lastDay) : last);
    return start.getTime() > now ? `${long.format(start)} – ${until}` : `Until ${until}`;
  }
  if (event.allDay) return `${long.format(start)}${last > start && dallasDay(last.getTime()) !== dallasDay(event.start) ? ` – ${long.format(last)}` : ""}, all day`;
  const sameDay = dallasDay(event.start) === dallasDay(event.end) || Date.parse(event.end) - start.getTime() < DAY / 2;
  return `${long.format(start)}, ${clockText(event.start)} – ${sameDay ? "" : `${weekday.format(new Date(event.end))} `}${clockText(event.end)}`;
}

export const repeatText = (event: UtdEventCandidate) => event.lastDay && !isRunning(event) ? `On until ${date.format(fromDay(event.lastDay))}` : null;

export const milesText = (event: UtdEventCandidate) =>
  event.miles === undefined ? null : event.miles < 0.6 ? "On campus" : `${event.miles < 10 ? event.miles.toFixed(1).replace(".0", "") : Math.round(event.miles)} mi`;

export const placeText = (event: UtdEventCandidate) => event.venue ?? event.location?.split(" · ")[0] ?? event.organizer;
export const metaText = (event: UtdEventCandidate) => [placeText(event), milesText(event), priceLabel(event)].filter(Boolean).join(" · ");
/** A line of facts breaks between them, never inside one such as "8 mi" or "From $15". Long ones may still break. */
export const factLine = (text: string) => text.split(" · ").map((fact) => fact.length <= 12 ? fact.replaceAll(" ", "\u00a0") : fact).join("\u00a0· ");
/** Some club pages send their markup as text. Feeds are cut at 600 characters; end on a whole word. */
export const descriptionText = (text: string) => (text.length < 600 ? text : `${text.replace(/\s+\S*$/, "")}…`)
  .replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<\/?[a-z][^<>]*(?:>|$)/gi, "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
