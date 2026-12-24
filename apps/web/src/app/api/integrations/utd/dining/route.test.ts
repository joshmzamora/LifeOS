import { afterEach, expect, it, vi } from "vitest";
import { isDiningClosedForDay, isDiningOpenNow, liveDiningLocationFor } from "@/lib/integrations/utd/campus-presentation";
import type { UtdDiningDaySchedule, UtdDiningLocation } from "@/lib/integrations/utd/dining";
import { GET } from "./route";

async function load(html: string | null, dineOnCampus: unknown[] = []) {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => input.includes("utdallas.edu")
    ? html === null ? new Response("down", { status: 503 }) : new Response(html)
    : Response.json({ status: "success", locations: dineOnCampus })));
  return await (await GET()).json() as {
    schedule: UtdDiningDaySchedule[]; locations: UtdDiningLocation[]; scheduleSource: string; scheduleCheckedAt: string;
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("labels the built-in schedule as a snapshot when the live page has no readable schedule", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T18:00:00Z"));
  const body = await load("<h3>Now Open</h3><p>Maintenance</p>");
  expect(body.schedule).toHaveLength(7);
  expect(body).toMatchObject({ scheduleSource: "official-snapshot", scheduleCheckedAt: "2026-08-29" });
});

it("labels a schedule read from the live page as live", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T18:00:00Z"));
  const body = await load(`<div class="accordion_three_hold" id="tuesday"><table>
    <tr><td>Andromeda Hall (RHA)</td><td>Dining Hall West</td><td>7:00 a.m.</td><td>-</td><td>9:00 p.m.</td></tr></table></div>`);
  expect(body.schedule).toHaveLength(1);
  expect(body).toMatchObject({ scheduleSource: "live", scheduleCheckedAt: "2026-12-15" });
});

const SU_STARBUCKS = {
  id: "su", name: "Starbucks", open: false,
  status: { label: "open", message: "Open. Closes at 9:00pm." }, address: { metadata: "Student Union" },
};

/** Status as Campus hours reads it for one place in today's schedule. */
function statusOf(body: Awaited<ReturnType<typeof load>>, venue: string, area: string) {
  const item = body.schedule.find((day) => day.id === "tuesday")!.items.find((entry) => entry.venue === venue && entry.area.includes(area))!;
  const live = liveDiningLocationFor(item, body.locations);
  return isDiningOpenNow(item, live, true) ? "open" : isDiningClosedForDay(item, live, true) ? "closed" : "unknown";
}

it("gives each place its own status, including places that already closed today", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T23:00:00Z")); // Tuesday 5 p.m. in Dallas
  // UT Dallas lists only open places under Now Open, and Dine On Campus uses other names for most.
  const body = await load(`
    <h3>Now Open</h3><table>
      <tr><td>Student Union (SU)</td><td>Starbucks</td><td>8:00 a.m.</td><td>-</td><td>9:00 p.m.</td></tr></table>
    <h3>Full Schedule</h3>
    <div class="accordion_three_hold" id="tuesday"><table>
      <tr><td>Naveen Jindal School of Management (JSOM)</td><td>Starbucks</td><td>9:00 a.m.</td><td>-</td><td>1:00 p.m.</td></tr>
      <tr><td>Parking Structure 3 (PS3)</td><td>Einstein Bros Bagels</td><td>7:30 a.m.</td><td>-</td><td>4:00 p.m.</td></tr>
      <tr><td>Student Union (SU)</td><td>Starbucks</td><td>8:00 a.m.</td><td>-</td><td>9:00 p.m.</td></tr></table></div>`, [SU_STARBUCKS]);
  expect(statusOf(body, "Starbucks", "Student Union")).toBe("open");
  expect(statusOf(body, "Starbucks", "JSOM")).toBe("closed");
  expect(statusOf(body, "Einstein Bros Bagels", "PS3")).toBe("closed");
});

it("does not guess a place's status from the built-in snapshot", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T23:00:00Z"));
  const body = await load(null, [SU_STARBUCKS]);
  expect(statusOf(body, "Starbucks", "Student Union")).toBe("open");
  expect(statusOf(body, "Starbucks", "JSOM")).toBe("unknown");
  expect(statusOf(body, "Crave", "Student Union")).toBe("unknown");
});

it.each([["the page is down", null], ["the page has no schedule", "<p>Maintenance</p>"]])("never opens a place from the snapshot when %s", async (_name, html) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T18:00:00Z")); // A Tuesday noon in winter break
  const place = (name: string, label: string, message: string) => ({ id: name, name, open: false, status: { label, message }, address: { metadata: "Student Union" } });
  const body = await load(html, [
    place("Crave", "closed", "Closed. Opens Jan 19 at 11:00am."), place("Dining Hall West", "closed", "Closed."), place("Starbucks", "open", "Open. Closes at 9:00pm."),
  ]);
  const find = (venue: string) => body.locations.find((location) => location.id === venue);
  expect(find("Crave")).toMatchObject({ open: false, hours: "Closed. Opens Jan 19 at 11:00am." });
  expect(find("Dining Hall West")).toMatchObject({ open: false, hours: "Closed." });
  expect(find("Starbucks")).toMatchObject({ open: true, hours: "Open. Closes at 9:00pm." });
});
