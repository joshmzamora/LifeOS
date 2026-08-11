import { describe, expect, it } from "vitest";
import { parseUtdCometCruiserSchedule } from "./transit";

const HTML = `
<h4>Monday-Thursday</h4>
<h5>Route 883 East</h5>
<li>Service runs 7:00 a.m. - 11:00 p.m.</li>
<li>Departs from Cityline/Bush Train Station every 30 minutes at :00 and :30</li>
<li>Departs from the University Transit Center every 30 minutes at :00 and :30</li>
<h5>Route 883 West</h5>
<li>Service runs 7:00 a.m. - 11:00 p.m.</li>
<li>Departs from the University Transit Center every 12 minutes at :00, :12, :24, :36 and :48</li>
<h4>Friday</h4>
<h5>Route 883 East</h5>
<li>Service runs 7:00 a.m. - 11:00 p.m.</li>
<li>Departs from the University Transit Center every 30 minutes at :00 and :30</li>
<h5>Route 883 West</h5>
<li>Service runs 7:00 a.m. - 11:00 p.m.</li>
<li>Departs from the University Transit Center every 12 minutes at :00, :12, :24, :36 and :48</li>
<h4>Saturday</h4>
<h5>Route 883 East</h5>
<li>Service runs 7:00 a.m. - 11:00 p.m.</li>
<li>Departs from the University Transit Center every 30 minutes at :00 and :30</li>
<h5>Route 883 West</h5>
<li>Service runs 7:00 a.m. - 11:00 p.m.</li>
<li>Departs from the University Transit Center every 20 minutes at :00, :20 and :40</li>
<h4>Sunday</h4>
<h5>Route 883 East</h5>
<li>Service runs 10:00 a.m. - 6:00 p.m.</li>
<li>Departs from the University Transit Center every 30 minutes at :00 and :30</li>
<h5>Route 883 West</h5>
<li>Service runs 10:00 a.m. - 6:00 p.m.</li>
<li>Departs from the University Transit Center every 20 minutes at :00, :20 and :40</li>
`;

describe("UTD Comet Cruiser parser", () => {
  it("extracts weekday East and West schedules", () => {
    const snapshot = parseUtdCometCruiserSchedule(HTML, new Date("2026-08-11T14:05:00Z"));
    expect(snapshot?.dayLabel).toBe("Tuesday");
    expect(snapshot?.routes).toHaveLength(2);
    expect(snapshot?.routes[0]).toMatchObject({ id: "883-east", frequencyMinutes: 30, departureMinutes: [0, 30] });
    expect(snapshot?.routes[1]).toMatchObject({ id: "883-west", frequencyMinutes: 12, departureMinutes: [0, 12, 24, 36, 48] });
  });

  it("calculates upcoming Transit Center departures in Dallas time", () => {
    const snapshot = parseUtdCometCruiserSchedule(HTML, new Date("2026-08-11T14:05:00Z"));
    expect(snapshot?.routes[0].nextDepartures.slice(0, 3)).toEqual(["9:30 AM", "10:00 AM", "10:30 AM"]);
    expect(snapshot?.routes[1].nextDepartures.slice(0, 3)).toEqual(["9:12 AM", "9:24 AM", "9:36 AM"]);
  });

  it("uses weekend schedules", () => {
    const snapshot = parseUtdCometCruiserSchedule(HTML, new Date("2026-08-16T16:05:00Z"));
    expect(snapshot?.dayLabel).toBe("Sunday");
    expect(snapshot?.routes[1]).toMatchObject({ frequencyMinutes: 20, departureMinutes: [0, 20, 40] });
  });

  it("returns null when no usable schedule is published", () => {
    expect(parseUtdCometCruiserSchedule("<p>Service unavailable</p>")).toBeNull();
  });
});
