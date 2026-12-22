// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { loadEvents } from "./home-cards";

const event = (id: string) => ({
  externalId: id, title: `Event ${id}`, start: "2027-01-05T15:00:00.000Z", end: "2027-01-05T16:00:00.000Z",
  allDay: false, url: `https://example.com/${id}`, sourceIds: [],
});
const titles = async () => (await loadEvents()).map(({ title }) => title).sort();

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("shows part of the campus calendar only when no full list is saved", async () => {
  vi.useFakeTimers();
  const partial = { events: [event("club")], incomplete: true };
  const answers: object[] = [partial, { events: [event("campus"), event("club")] }, partial];
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(answers.shift())));
  expect(await titles()).toEqual(["Event club"]);
  expect(await titles()).toEqual(["Event campus", "Event club"]);
  await vi.advanceTimersByTimeAsync(20 * 60_000);
  expect(await titles()).toEqual(["Event campus", "Event club"]);
  expect(answers).toEqual([]);
});
