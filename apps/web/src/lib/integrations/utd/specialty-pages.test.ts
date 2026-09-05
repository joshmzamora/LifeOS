import { describe, expect, it } from "vitest";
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
});
