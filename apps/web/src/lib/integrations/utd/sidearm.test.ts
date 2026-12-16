import { describe, expect, it } from "vitest";
import type { UtdEventCandidate } from "./localist";
import { mergeUtdEventSources, normalizeUtdAthleticsPage } from "./sidearm";

const NOW = Date.parse("2026-09-04T12:00:00Z");

describe("UTD Athletics normalization", () => {
  it("extracts future games from Sidearm component data", () => {
    const html = `
      <script>var obj = {"type":"events","data":[
        {"id":9313,"date_utc":"2026-09-05T04:30:00Z","location":"Waipahu, Hawaii","location_indicator":"A","sport":{"title":"Men's Soccer"},"opponent":{"title":"Hawaii Pacific"},"schedule":{"url":"https://utdcomets.com/schedule.aspx?schedule=339"}},
        {"id":9000,"date_utc":"2026-09-01T14:00:00Z","sport":{"title":"Volleyball"},"opponent":{"title":"Example"}}
      ]};</script>
    `;

    const [event] = normalizeUtdAthleticsPage(html, NOW);
    expect(event).toMatchObject({
      externalId: "sidearm:9313",
      title: "Men's Soccer at Hawaii Pacific",
      location: "Waipahu, Hawaii",
      sourceIds: ["athletics-events"],
    });
    expect(Date.parse(event.end) - Date.parse(event.start)).toBe(2 * 60 * 60 * 1_000);
  });

  it("merges matching events while keeping the richest metadata", () => {
    const localist: UtdEventCandidate = {
      externalId: "localist:1:1",
      title: "Men's Soccer at Hawaii Pacific",
      start: "2026-09-05T04:30:00.000Z",
      end: "2026-09-05T06:30:00.000Z",
      allDay: false,
      description: "Match",
      location: "Away",
      url: "https://calendar.utdallas.edu/event/1",
      sourceIds: ["comet-calendar"],
    };
    const sidearm: UtdEventCandidate = {
      ...localist,
      externalId: "sidearm:9313",
      description: "Hawaii Invitational opening match",
      location: "Waipahu, Hawaii",
      organizer: "UT Dallas Athletics",
      sourceIds: ["athletics-events"],
    };

    expect(mergeUtdEventSources([localist], [sidearm])).toEqual([expect.objectContaining({
      externalId: "localist:1:1",
      description: "Hawaii Invitational opening match",
      location: "Waipahu, Hawaii",
      organizer: "UT Dallas Athletics",
      sourceIds: ["comet-calendar", "athletics-events"],
    })]);
  });

  it("keeps an all-day tournament on its own day when daylight saving time starts", () => {
    const [event] = normalizeUtdAthleticsPage(
      '<script>var obj = {"type":"events","data":[{"id":1,"date_utc":"2027-03-14T06:00:00Z","allday":true,"sport":{"title":"Golf"}}]};</script>',
      NOW,
    );
    expect(event.end).toBe("2027-03-15T05:00:00.000Z");
  });
});
