import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

async function load(html: string) {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => input.includes("utdallas.edu")
    ? new Response(html)
    : Response.json({ status: "success", locations: [] })));
  return await (await GET()).json() as { schedule: Array<{ id: string }>; scheduleSource: string; scheduleCheckedAt: string };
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
