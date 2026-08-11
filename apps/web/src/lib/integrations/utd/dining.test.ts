import { describe, expect, it } from "vitest";
import { parseUtdDiningOpenNow } from "./dining";

const HTML = `
<h3>Now Open</h3>
<table>
  <tr><th>Location</th><th></th><th>Hours</th></tr>
  <tr><td>Student Union (SU)</td><td>Chick-Fil-A</td><td>9:00 a.m.</td><td>-</td><td>3:00 p.m.</td></tr>
  <tr><td></td><td>Starbucks *** <span>Delivery robot orders available.</span></td><td>8:00 a.m.</td><td>-</td><td>3:00 p.m.</td></tr>
  <tr><td>Andromeda Hall (RHA)</td><td>Dining Hall West ** <span>Boost mobile orders available.</span></td><td>11:00 a.m.</td><td>-</td><td>2:00 p.m. Closing Soon</td></tr>
</table>
<h3>Full Schedule</h3>
`;

describe("UTD dining parser", () => {
  it("extracts open venues and carries a location across grouped rows", () => {
    const venues = parseUtdDiningOpenNow(HTML);
    expect(venues).toHaveLength(3);
    expect(venues[1]).toMatchObject({
      area: "Student Union (SU)",
      venue: "Starbucks",
      deliveryRobot: true,
    });
  });

  it("preserves ordering and closing-soon signals", () => {
    const venues = parseUtdDiningOpenNow(HTML);
    expect(venues[2]).toMatchObject({
      venue: "Dining Hall West",
      boost: true,
      closingSoon: true,
    });
  });
});
