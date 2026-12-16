import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { normalizeSpecialtyPage, normalizeStudentEmailArchive } from "./specialty-pages";

const NOW = Date.parse("2026-09-05T12:00:00-05:00");

describe("UTD specialty page parsing", () => {
  it("extracts a dated event card from a public specialty page", () => {
    const html = `
      <section>
        <h2>Upcoming Events</h2>
        <article>
          <a href="/events/cometx">CometX Founder Session</a>
          <p>September 11, 2026 · 4:00 PM - 6:00 PM</p>
          <p>Location: JSOM Executive Education Classroom</p>
        </article>
      </section>
    `;

    const [event] = normalizeSpecialtyPage(html, {
      id: "innovation-events",
      label: "Innovation",
      url: "https://innovation.utdallas.edu/",
      organizer: "Institute for Innovation and Entrepreneurship",
    }, NOW);

    expect(event).toMatchObject({
      title: "CometX Founder Session",
      allDay: false,
      location: "JSOM Executive Education Classroom",
      organizer: "Institute for Innovation and Entrepreneurship",
      url: "https://innovation.utdallas.edu/events/cometx",
      sourceIds: ["innovation-events"],
    });
    expect(new Date(event.start).getDate()).toBe(11);
  });

  it("ignores undated navigation links", () => {
    const events = normalizeSpecialtyPage('<a href="/events">Upcoming Events</a><a href="/about">Learn More</a>', {
      id: "urec-events",
      label: "UREC",
      url: "https://urec.utdallas.edu/programs/events/",
      organizer: "University Recreation",
    }, NOW);
    expect(events).toEqual([]);
  });

  it("turns explicitly dated student email headlines into deadline/event candidates", () => {
    const html = `
      <a href="https://example.utdallas.edu/prelaw">2026 Pre-Law Conference: RSVP by September 16 at 5 p.m.</a>
      <span>09/10/26</span>
      <a href="https://example.utdallas.edu/news">General campus update</a>
      <span>09/10/26</span>
    `;

    const [event] = normalizeStudentEmailArchive(html, NOW);
    expect(event).toMatchObject({
      title: "2026 Pre-Law Conference: RSVP by September 16 at 5 p.m.",
      allDay: false,
      sourceIds: ["student-emails", "student-organizations"],
      organizer: "UT Dallas Student Communications",
    });
    expect(new Date(event.start).getDate()).toBe(16);
  });

  it("maps career announcement headlines into the Career topic", () => {
    const [event] = normalizeStudentEmailArchive(
      '<a href="https://example.utdallas.edu/career">Career Fair Registration Deadline September 20</a>',
      NOW,
    );
    expect(event.sourceIds).toContain("career-events");
  });

  it("does not turn last winter's archived emails into events next winter", () => {
    // Markup and headlines from the public archive, read in December 2026.
    const item = (title: string, posted: string) => (
      `<div class='emailarchiveitem'><div class='emailarchiveitemsubject'><a href='/x'>${title}</a></div><div class='emailarchiveitemdate'>${posted}</div></div>`
    );
    const december = Date.parse("2026-12-15T12:00:00-06:00");
    const events = normalizeStudentEmailArchive([
      item("Spring Career Fair January 20", "12/14/26"),
      item("Kick Off BrainHealth Week with NextGen Event Feb. 23", "02/20/26"),
      item("In-Person Classes, Activities Resume Friday, Jan. 30", "01/30/26"),
    ].join(""), december);
    expect(events.map((event) => event.externalId)).toEqual([
      "student-emails:spring-career-fair-january-20:2027-01-20",
    ]);
  });

  it("uses the published start and end of a time range", () => {
    const urec = { id: "urec-events", label: "UREC", url: "https://urec.utdallas.edu/", organizer: "University Recreation" };
    const times = (when: string) => {
      const [event] = normalizeSpecialtyPage(`<a href="/a">Rec Center Night</a><p>When ${when} Where Rec Center West</p>`, urec, NOW);
      return [event.start, event.end];
    };
    expect(times("September 13 @ 2 &#8211; 5 p.m.")).toEqual(["2026-09-13T19:00:00.000Z", "2026-09-13T22:00:00.000Z"]);
    expect(times("September 13, 2026 · 4:00 PM - 6:00 PM")).toEqual(["2026-09-13T21:00:00.000Z", "2026-09-13T23:00:00.000Z"]);
    expect(times("Sept. 13, 11 - 1 p.m.")).toEqual(["2026-09-13T16:00:00.000Z", "2026-09-13T18:00:00.000Z"]);
    expect(times("Sept. 13 at 10 p.m. to 1 a.m.")).toEqual(["2026-09-14T03:00:00.000Z", "2026-09-14T06:00:00.000Z"]);
    // The day of the month is not the first half of a time range.
    expect(times("September 11 - 4:00 PM")).toEqual(["2026-09-11T21:00:00.000Z", "2026-09-11T22:00:00.000Z"]);
  });

  describe("on the Worker's UTC clock", () => {
    const innovation = { id: "innovation-events", label: "Innovation", url: "https://innovation.utdallas.edu/", organizer: "Innovation" };
    const previousTimezone = process.env.TZ;
    beforeEach(() => { process.env.TZ = "UTC"; });
    afterEach(() => {
      if (previousTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimezone;
    });

    it("reads published times as Dallas time in summer and winter", () => {
      const [fall] = normalizeSpecialtyPage('<a href="/a">Founder Session</a><p>September 11, 2026 at 4:00 PM</p>', innovation, NOW);
      expect(fall.start).toBe("2026-09-11T21:00:00.000Z");
      const [winter] = normalizeStudentEmailArchive('<a href="/b">Career Fair December 2 at 4 p.m.</a>', NOW);
      expect(winter.start).toBe("2026-12-02T22:00:00.000Z");
      expect(winter.externalId).toBe("student-emails:career-fair-december-2-at-4-p-m:2026-12-02");
    });

    it("gives a date-only event exactly its own Dallas day, including the 25-hour day", () => {
      const [fair] = normalizeStudentEmailArchive('<a href="/c">Passport Fair September 12</a>', NOW);
      expect(fair).toMatchObject({ allDay: true, start: "2026-09-12T05:00:00.000Z", end: "2026-09-13T05:00:00.000Z" });
      const [fallBack] = normalizeStudentEmailArchive('<a href="/d">Fall Concert November 1</a>', NOW);
      expect(fallBack).toMatchObject({ start: "2026-11-01T05:00:00.000Z", end: "2026-11-02T06:00:00.000Z" });
    });

    it("keeps an all-day event through its evening and infers the Dallas year on New Year's Eve", () => {
      const evening = Date.parse("2026-12-31T20:00:00-06:00");
      const [party] = normalizeStudentEmailArchive('<a href="/e">New Year Concert December 31</a>', evening);
      expect(party?.start).toBe("2026-12-31T06:00:00.000Z");
    });
  });
});
