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

/** The library page over winter break 2026. */
const LIBRARY_WINTER_HTML = `
<h3><strong>Winter Intersession &#038; Holiday Hours:</strong></h3>

<p>Winter Intersession: December 17–18 | <strong>7 AM–6 PM</strong><br>
Winter Break Closure: December 19–January 3 | <strong>Closed</strong></p>
<h3 id="library-building">Library Building</h3>
<table><thead><tr><th>Day(s)</th><th>Time</th></tr></thead><tbody><tr><td>Sunday</td><td>11 a.m.-8 p.m.</td></tr><tr><td>Monday-Thursday</td><td>7 a.m.-12 a.m.</td></tr><tr><td>Friday</td><td>7 a.m.-8 p.m.</td></tr><tr><td>Saturday</td><td>9 a.m.-6 p.m.</td></tr></tbody></table>
<h3>Special Collections</h3>
<p>Renovation: December 1–February 28 | Closed</p>
`;

const springBlock = (note = "") => `<h2>Facility Hours Spring 2027</h2>${note}
<h3>Activity Center</h3><p>Mon – Thu | 7 a.m. – 1 a.m.<br>Fri | 7 a.m. – 10 p.m.</p>
<h3>Rec Center<br>West</h3><p>Mon – Thu | 7 a.m. – 11 p.m.</p>
<h3>Natatorium</h3><p>Mon – Thurs| 7 a.m. &#8211; 1 p.m. &#038; 4 p.m. &#8211; 10 p.m.<br>Fri | 7 a.m. &#8211; 1 p.m. &amp; 4 p.m. &#8211; 9 p.m.<br>Sat – Sun | 12 p.m. – 8 p.m.</p>`;
const WINTER_ADJUSTED = UREC_DECEMBER_HTML.slice(0, UREC_DECEMBER_HTML.indexOf("<h2>Facility Hours Fall"));
const WINTER_BLOCK = `<h2>Facility Hours Winter 2026</h2><h3>Activity Center</h3><p>Mon – Fri | 9 a.m. – 5 p.m.</p>`;
const hoursOf = (html: string, now: string) =>
  Object.fromEntries(parseUtdRecreationStatuses(html, new Date(now)).map((status) => [status.id, status.hoursToday]));

describe("UTD campus status parsers", () => {
  it.each([
    ["2026-12-17T05:30:00Z", "7:00 AM – 12:00 AM", true], // Wed 11:30 p.m., the last regular night
    ["2026-12-17T06:30:00Z", "7:00 AM – 6:00 PM", false], // Thu 12:30 a.m.
    ["2026-12-17T23:00:00Z", "7:00 AM – 6:00 PM", true], // Thu 5 p.m.
    ["2026-12-18T01:00:00Z", "7:00 AM – 6:00 PM", false], // Thu 7 p.m.
    ["2026-12-19T18:00:00Z", "Closed", false],
    ["2026-12-25T18:00:00Z", "Closed", false],
    ["2027-01-01T18:00:00Z", "Closed", false],
    ["2027-01-04T05:30:00Z", "Closed", false], // Sun Jan 3, 11:30 p.m.
    ["2027-01-04T18:00:00Z", "7:00 AM – 12:00 AM", true],
    ["2027-01-25T18:00:00Z", "7:00 AM – 12:00 AM", true],
  ])("follows the library's winter break at %s", (now, hoursToday, open) => {
    expect(parseUtdLibraryStatus(LIBRARY_WINTER_HTML, new Date(now))).toMatchObject({ hoursToday, open });
  });

  it("uses spring hours in January once nothing else covers it", () => {
    // The page's note about the fall start can outlive the fall heading.
    const page = WINTER_ADJUSTED + springBlock("<p>Fall hours will begin August 24th 2026</p>");
    expect(hoursOf(page, "2027-01-05T18:00:00Z")["activity-center"]).toBe("Closed");
    expect(hoursOf(page, "2027-01-19T18:00:00Z")).toEqual({
      "activity-center": "7:00 AM – 1:00 AM", "rec-center-west": "7:00 AM – 11:00 PM", natatorium: "Closed",
    });
    expect(hoursOf(page, "2027-01-25T18:00:00Z").natatorium).toBe("7:00 AM – 1:00 PM · 4:00 PM – 10:00 PM");
    // Monday closes at 1 a.m. on Tuesday.
    expect(parseUtdRecreationStatuses(page, new Date("2027-01-26T06:30:00Z"))[0]).toMatchObject({ open: true, closesAt: "1:00 AM" });
    // Fall hours left up are not January's.
    expect(hoursOf(UREC_DECEMBER_HTML, "2027-01-25T18:00:00Z")).toEqual({});
  });

  it("keeps winter hours until spring starts, whichever is listed first", () => {
    const starts = springBlock("<p>Spring hours will begin January 19th 2027</p>");
    for (const page of [springBlock() + WINTER_BLOCK, starts + WINTER_BLOCK, WINTER_BLOCK + starts]) {
      expect(hoursOf(page, "2027-01-05T18:00:00Z")).toEqual({ "activity-center": "9:00 AM – 5:00 PM" });
    }
    expect(hoursOf(WINTER_BLOCK + starts, "2027-01-19T18:00:00Z")["activity-center"]).toBe("7:00 AM – 1:00 AM");
    expect(hoursOf(starts, "2027-01-18T18:00:00Z")).toEqual({});
  });

  it.each([
    ["14:00", { open: true, closesAt: "1:00 PM" }], // 8 a.m.
    ["20:00", { open: false, opensAt: "4:00 PM" }], // 2 p.m.
    ["23:00", { open: true, closesAt: "10:00 PM" }], // 5 p.m.
    ["12:00", { open: false, opensAt: "7:00 AM" }], // 6 a.m.
  ])("follows a day with two sessions at %s UTC", (time, expected) => {
    const pool = (html: string) => parseUtdRecreationStatuses(html, new Date(`2027-02-02T${time}:00Z`)).find((status) => status.id === "natatorium");
    expect(pool(springBlock())).toMatchObject({ hoursToday: "7:00 AM – 1:00 PM · 4:00 PM – 10:00 PM", ...expected });
    // Dated hours can list two sessions as well.
    const dated = `<h2>Adjusted Hours</h2><h3>Natatorium</h3><p>Tues, Feb 2 | 7 a.m. – 1 p.m. & 4 p.m. – 10 p.m.</p>`;
    expect(pool(dated + springBlock().replace("Mon – Thurs|", "Wed |"))).toMatchObject(expected);
  });

  it("closes a two-session day for the night", () => {
    const pool = parseUtdRecreationStatuses(springBlock(), new Date("2027-02-03T05:00:00Z")).find((status) => status.id === "natatorium");
    expect(pool).toMatchObject({ open: false });
    expect(pool?.opensAt).toBeUndefined();
  });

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

  it("prefers single-day Rec Center West Jan 4-10 hours over the broader winter closure range above them", () => {
    const urecDec29Html = `
      <h2>Upcoming Adjusted Hours</h2>
      <h3>Activity Center</h3>
      <p>Dec. 12 &#8211; Jan. 10th | Closed<br>Mon, Jan 11 | 7 a.m. &#8211; 10 p.m.</p>
      <h3>Rec Center West</h3>
      <p>
        Dec. 17 &#8211; Jan. 10th | Closed<br>
        Mon, Jan 4 | 10 a.m. &#8211; 8 p.m.<br>
        Tues, Jan 5 | 10 a.m. &#8211; 8 p.m.<br>
        Wed, Jan 6 | 10 a.m. &#8211; 8 p.m.<br>
        Thur, Jan 7 | 10 a.m. &#8211; 8 p.m.<br>
        Fri, Jan 8 | 10 a.m. &#8211; 8 p.m.<br>
        Sat, Jan 9 | 10 a.m. &#8211; 8 p.m.<br>
        Sun, Jan 10 | Noon &#8211; 8 p.m.<br>
        Mon, Jan 11 | 10 a.m. &#8211; 8 p.m.
      </p>
      <h2>Facility Hours Fall 2026</h2>
      <h3>Activity Center</h3>
      <p>Mon – Thu | 7 a.m. – 1 a.m.</p>
      <h3>Rec Center West</h3>
      <p>Mon – Thu | 7 a.m. – 1 a.m.</p>
    `;
    // Jan 3 stays closed inside Dec 17 - Jan 10.
    expect(hoursOf(urecDec29Html, "2027-01-03T18:00:00Z")["rec-center-west"]).toBe("Closed");
    // Jan 4-10 single-day lines override the wider closure range.
    expect(parseUtdRecreationStatuses(urecDec29Html, new Date("2027-01-04T18:00:00Z")).find((status) => status.id === "rec-center-west"))
      .toMatchObject({ hoursToday: "10:00 AM – 8:00 PM", open: true, closesAt: "8:00 PM" });
    expect(parseUtdRecreationStatuses(urecDec29Html, new Date("2027-01-10T17:00:00Z")).find((status) => status.id === "rec-center-west"))
      .toMatchObject({ hoursToday: "12:00 PM – 8:00 PM", open: false, opensAt: "12:00 PM" });
    // Activity Center remains closed on Jan 4 and reopens Jan 11.
    expect(hoursOf(urecDec29Html, "2027-01-04T18:00:00Z")["activity-center"]).toBe("Closed");
    expect(hoursOf(urecDec29Html, "2027-01-11T18:00:00Z")["activity-center"]).toBe("7:00 AM – 10:00 PM");
  });
});
