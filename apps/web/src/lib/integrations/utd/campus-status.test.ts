import { describe, expect, it } from "vitest";
import {
  parseUtdLibraryStatus,
  parseUtdParkingGarages,
  parseUtdRecreationStatuses,
} from "./campus-status";

const PARKING_HTML = `
<h2>PS1</h2>
<p>Last Checked 8:07:06 a.m. <a>Check Again</a></p>
<table>
<tr><th>Level</th><th>Option</th><th>Available Spaces</th></tr>
<tr><td>5</td><td>Gold Permit</td><td>106</td></tr>
<tr><td>4</td><td>Orange Permit</td><td>117</td></tr>
<tr><td>2</td><td>Pay-By-Space</td><td>8</td></tr>
</table>
<h2>PS3</h2>
<p>Last Checked 8:07:07 a.m. <a>Check Again</a></p>
<table>
<tr><th>Level</th><th>Option</th><th>Available Spaces</th></tr>
<tr><td>4</td><td>Gold Permit</td><td>122</td></tr>
<tr><td>3</td><td>Orange Permit</td><td>168</td></tr>
</table>
<h2>PS4</h2>
<p>Last Checked 8:07:09 a.m. <a>Check Again</a></p>
<table>
<tr><th>Level</th><th>Option</th><th>Available Spaces</th></tr>
<tr><td>5</td><td>Gold Permit</td><td>250</td></tr>
<tr><td>4</td><td>Orange Permit</td><td>204</td></tr>
</table>`;

const LIBRARY_HTML = `
<h3>Summer Hours</h3>
<p>Monday – Thursday 7 a.m. – 11 p.m.</p>
<p>Friday 7 a.m. – 8 p.m.</p>
<p>Saturday and Sunday 11 a.m. – 8 p.m.</p>
<h3>Library Building</h3>
<table>
<tr><td>Sunday</td><td>11 a.m.-8 p.m.</td></tr>
<tr><td>Monday-Thursday</td><td>7 a.m.-2 a.m.</td></tr>
<tr><td>Friday</td><td>7 a.m.-8 p.m.</td></tr>
<tr><td>Saturday</td><td>11 a.m.-8 p.m.</td></tr>
</table>
`;

const UREC_HTML = `
<h2>Facility Hours Summer 2026</h2>
<h3>Activity Center</h3>
<p>Mon – Thu | 7 a.m. – 12 a.m.</p>
<p>Fri | 7 a.m. – 10 p.m.</p>
<p>Sat | 8 a.m. – 10 p.m.</p>
<p>Sun | Noon – 12 a.m.</p>
<h3>Rec Center West</h3>
<p>Mon – Sat | 10 a.m. – 8 p.m.</p>
<p>Sun | Noon – 8 p.m.</p>
<h3>Natatorium</h3>
<p>Mon – Fri | 10 a.m. – 7 p.m.</p>
<p>Sat – Sun | 1 p.m. – 7 p.m.</p>
`;

const UREC_MULTI_SEASON_HTML = `${UREC_HTML}
<h2>Facility Hours Fall 2026</h2>
<h3>Activity Center</h3>
<p>Mon – Thu | 7 a.m. – 12 a.m.</p>
<p>Fri | 7 a.m. – 11 p.m.</p>
<p>Sat | 9 a.m. – 11 p.m.</p>
<p>Sun | Noon – 12 a.m.</p>
<h3>Rec Center West</h3>
<p>Mon – Thu | 7 a.m. – 11 p.m.</p>
<p>Fri | 7 a.m. – 10 p.m.</p>
<p>Sat – Sun | 10 a.m. – 10 p.m.</p>
<h3>Natatorium</h3>
<p>Mon – Fri | 10 a.m. – 8 p.m.</p>
<p>Sat – Sun | Noon – 6 p.m.</p>
`;

/** The UREC homepage in December 2026. */
const UREC_DECEMBER_HTML = `
<h2>Upcoming Adjusted Hours</h2>
<h3>Activity Center</h3>
<p>Dec. 12 &#8211; Jan. 10th | Closed<br>Mon, Jan 11 | 7 a.m. &#8211; 10 p.m.<br>Sun, Jan 17 | Noon &#8211; 8 p.m.</p>
<h3>Rec Center West</h3>
<p>Dec. 12 | 10 a.m. &#8211; 8 p.m.<br>Dec. 13 | Noon &#8211; 8 p.m.<br>Dec. 14 &#8211; 16 | 10 a.m. &#8211; 8 p.m.<br>Dec. 17 &#8211; Jan. 10th | Closed</p>
<h3>Natatorium</h3>
<p>Dec. 12 &#8211; Jan. 19th | Closed</p>
<h2>Facility Hours Fall 2026</h2>
<h3>Activity Center</h3>
<p>Mon – Thu | 7 a.m. – 12 a.m.</p>
<p>Fri | 7 a.m. – 11 p.m.</p>
<h3>Rec Center West</h3>
<p>Mon – Thu | 7 a.m. – 11 p.m.</p>
<p>Fri | 7 a.m. – 10 p.m.</p>
<h3>Natatorium</h3>
<p>Mon – Fri | 10 a.m. – 8 p.m.</p>
`;

describe("UTD campus status parsers", () => {
  it("normalizes PS1, PS3 and PS4 live space totals and permit groups", () => {
    const garages = parseUtdParkingGarages(PARKING_HTML);
    expect(garages.map((garage) => [garage.id, garage.available])).toEqual([
      ["PS1", 231],
      ["PS3", 290],
      ["PS4", 454],
    ]);
    expect(garages[0].lastChecked).toBe("8:07:06 a.m.");
    expect(garages[0].spaces[1]).toEqual({ level: "4", permit: "Orange Permit", available: 117 });
  });

  it("prefers a seasonal McDermott schedule while that season is current", () => {
    const status = parseUtdLibraryStatus(LIBRARY_HTML, new Date("2026-08-11T14:00:00Z"));
    expect(status).toMatchObject({
      name: "McDermott Library",
      hoursToday: "7:00 AM – 11:00 PM",
      open: true,
      closesAt: "11:00 PM",
    });
  });

  it("falls back to regular McDermott building hours after a stale seasonal override", () => {
    const status = parseUtdLibraryStatus(LIBRARY_HTML, new Date("2026-09-08T20:00:00Z"));
    expect(status).toMatchObject({
      name: "McDermott Library",
      hoursToday: "7:00 AM – 2:00 AM",
      open: true,
      closesAt: "2:00 AM",
    });
  });

  it("calculates open-now state for the main UREC facilities", () => {
    const statuses = parseUtdRecreationStatuses(UREC_HTML, new Date("2026-08-11T14:00:00Z"));
    expect(statuses).toHaveLength(3);
    expect(statuses[0]).toMatchObject({
      id: "activity-center",
      open: true,
      hoursToday: "7:00 AM – 12:00 AM",
      closesAt: "12:00 AM",
    });
    expect(statuses[1]).toMatchObject({ id: "rec-center-west", open: false, opensAt: "10:00 AM" });
  });

  it("selects the current UREC season when old and new schedules coexist", () => {
    const statuses = parseUtdRecreationStatuses(UREC_MULTI_SEASON_HTML, new Date("2026-09-05T17:00:00Z"));
    expect(statuses).toHaveLength(3);
    expect(statuses[0]).toMatchObject({
      id: "activity-center",
      hoursToday: "9:00 AM – 11:00 PM",
      open: true,
      closesAt: "11:00 PM",
    });
    expect(statuses[1]).toMatchObject({
      id: "rec-center-west",
      hoursToday: "10:00 AM – 10:00 PM",
    });
  });

  it.each([
    // Regular fall hours still apply in early December.
    ["2026-12-03T18:00:00Z", "7:00 AM – 12:00 AM", true, "7:00 AM – 11:00 PM", true],
    ["2026-12-15T18:00:00Z", "Closed", false, "10:00 AM – 8:00 PM", true],
    ["2026-12-22T18:00:00Z", "Closed", false, "Closed", false],
    ["2027-01-05T18:00:00Z", "Closed", false, "Closed", false],
  ])("follows dated UREC adjustments at %s", (now, activityHours, activityOpen, westHours, westOpen) => {
    const statuses = parseUtdRecreationStatuses(UREC_DECEMBER_HTML, new Date(now));
    expect(statuses.find((status) => status.id === "activity-center")).toMatchObject({ hoursToday: activityHours, open: activityOpen });
    expect(statuses.find((status) => status.id === "rec-center-west")).toMatchObject({ hoursToday: westHours, open: westOpen });
  });

  it("reads single-day UREC adjustments and drops a facility with no hours for today", () => {
    const statuses = parseUtdRecreationStatuses(UREC_DECEMBER_HTML, new Date("2027-01-17T17:00:00Z"));
    expect(statuses.map((status) => [status.id, status.hoursToday, status.opensAt])).toEqual([
      ["activity-center", "12:00 PM – 8:00 PM", "12:00 PM"],
      ["natatorium", "Closed", undefined],
    ]);
  });

  it("does not present a stale seasonal UREC schedule as current hours", () => {
    expect(parseUtdRecreationStatuses(UREC_HTML, new Date("2026-09-05T17:00:00Z"))).toEqual([]);
  });
});
