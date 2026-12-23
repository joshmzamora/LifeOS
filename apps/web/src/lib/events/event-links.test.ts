import { expect, it } from "vitest";
import { GET } from "@/app/api/events/ics/route";
import { appleCalendarPath, canExport, googleCalendarUrl } from "./event-links";
import { descriptionText, fullWhenText, metaText, whenText } from "./event-text";

const NOW = Date.parse("2026-12-22T18:00:00Z");
const entry = { title: "Trivia, free; yes", start: "2026-12-23T01:00:00.000Z", end: "2026-12-23T03:00:00.000Z", url: "https://a.b/c?x=1", place: "Legacy Hall · Plano" };
const event = { externalId: "1", sourceIds: ["visit-plano"], allDay: false, venue: "Legacy Hall", miles: 7.96, cost: "$25.50", ...entry };

it("hands an event to Apple Calendar as a file and to Google as a link", async () => {
  const response = GET(new Request(`https://pod.example${appleCalendarPath(entry)}`));
  expect(response.headers.get("content-type")).toContain("text/calendar");
  const file = await response.text();
  for (const line of ["DTSTART:20261223T010000Z", "SUMMARY:Trivia\\, free\\; yes", "LOCATION:Legacy Hall\\, Plano", "URL:https://a.b/c?x=1"]) expect(file).toContain(line);
  expect(new URL(googleCalendarUrl(entry)).searchParams.get("dates")).toBe("20261223T010000Z/20261223T030000Z");
  const day = { ...entry, allDay: true, start: "2026-12-31T06:00:00.000Z", end: "2027-01-01T06:00:00.000Z" };
  expect(new URL(googleCalendarUrl(day)).searchParams.get("dates")).toBe("20261231/20270101");
  expect(await GET(new Request(`https://pod.example${appleCalendarPath(day)}`)).text()).toContain("DTEND;VALUE=DATE:20270101");
  // WordPress ends its last day one second early.
  expect(new URL(googleCalendarUrl({ ...day, end: "2027-01-03T05:59:59.000Z" })).searchParams.get("dates")).toBe("20261231/20270103");
  expect([canExport(entry), canExport({ ...entry, url: "http://a.b" })]).toEqual([true, false]);
});

it("refuses anything that isn't an event, and never lets one line become two", async () => {
  for (const bad of [{ url: "javascript:alert(1)" }, { title: " " }, { end: entry.start }]) expect(GET(new Request(`https://pod.example${appleCalendarPath({ ...entry, ...bad })}`)).status).toBe(400);
  const file = await GET(new Request(`https://pod.example${appleCalendarPath({ ...entry, title: "A\r\nATTACH:https://evil" })}`)).text();
  expect(file).not.toMatch(/^ATTACH/m);
});

it("says when and where in Dallas time", () => {
  expect(whenText(event, NOW)).toBe("Tonight · 7 PM");
  expect(whenText(event, Date.parse("2026-12-23T01:30:00Z"))).toBe("Now · until 9 PM");
  expect(whenText(event, NOW - 86_400_000)).toBe("Tomorrow · 7 PM");
  expect(whenText(event, NOW - 3 * 86_400_000)).toBe("Tue · 7 PM");
  expect(whenText(event, NOW - 20 * 86_400_000)).toBe("Dec 22 · 7 PM");
  expect(whenText({ ...event, allDay: true, start: "2026-12-22T06:00:00Z", end: "2026-12-23T06:00:00Z" }, NOW)).toBe("Today · All day");
  expect(whenText({ ...event, start: "2026-12-01T06:00:00Z", end: "2027-01-10T06:00:00Z" }, NOW)).toBe("Until Jan 9");
  expect(fullWhenText(event)).toBe("Tuesday, December 22, 7 PM – 9 PM");
  expect(metaText(event)).toBe("Legacy Hall · 8 mi · From $26");
  expect(descriptionText(`${"word ".repeat(119)}cutof`)).toMatch(/word…$/);
});
