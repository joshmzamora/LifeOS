import { describe, expect, it } from "vitest";
import {
  dineOnCampusMenuUrl,
  mergeDiningMenuPeriods,
  mergeUtdDiningLocations,
  normalizeDineOnCampusLocations,
  normalizeDineOnCampusMenu,
  parseUtdDiningOpenNow,
} from "./dining";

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

const DINE_ON_CAMPUS = {
  status: "success",
  records: 2,
  locations: [
    {
      id: "5b50c589f3eeb609b36a87eb",
      name: "Comet Pi - The Market DHW",
      open: true,
      status: { label: "open", message: "Open until 8:00 PM", color: "green" },
      address: { metadata: "Dining Hall West" },
    },
    {
      id: "market-su",
      name: "The Market",
      open: false,
      status: { label: "closed", message: "Closed until 10:00 AM", color: "red" },
      address: { metadata: "Student Union" },
    },
  ],
};

const MENU = {
  status: "success",
  menu: {
    periods: {
      id: "every-day",
      name: "Every Day",
      categories: [
        {
          id: "pizza",
          name: "Pizza",
          items: [
            {
              id: "cheese",
              name: "Cheese Pizza",
              desc: "Whole-milk mozzarella and tomato sauce",
              calories: "290",
              filters: [{ name: "Vegetarian" }],
            },
          ],
        },
      ],
    },
  },
};

describe("UTD dining parser", () => {
  it("extracts open venues and carries a location across grouped rows", () => {
    const venues = parseUtdDiningOpenNow(HTML);
    expect(venues).toHaveLength(3);
    expect(venues[1]).toMatchObject({
      area: "Student Union (SU)",
      venue: "Starbucks",
      deliveryRobot: true,
      sourceIds: ["utd-auxiliary"],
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

  it("normalizes live Dine On Campus location status and menu links", () => {
    const locations = normalizeDineOnCampusLocations(DINE_ON_CAMPUS, "2026-08-11");
    expect(locations).toHaveLength(2);
    expect(locations[0]).toMatchObject({
      id: "5b50c589f3eeb609b36a87eb",
      venue: "Comet Pi - The Market DHW",
      area: "Dining Hall West",
      open: true,
      hours: "Open until 8:00 PM",
      sourceIds: ["dine-on-campus"],
      menuUrl: "https://dineoncampus.com/utdallasdining/whats-on-the-menu/comet-pi-the-market-dhw/2026-08-11/every-day",
    });
    expect(locations[1].open).toBe(false);
  });

  it("builds the exact Dine On Campus route shape for a location and date", () => {
    expect(dineOnCampusMenuUrl("Comet Pi - The Market DHW", "2026-08-11"))
      .toBe("https://dineoncampus.com/utdallasdining/whats-on-the-menu/comet-pi-the-market-dhw/2026-08-11/every-day");
  });

  it("merges duplicate locations while retaining source-specific capabilities", () => {
    const auxiliary = parseUtdDiningOpenNow(HTML);
    const dine = normalizeDineOnCampusLocations({
      status: "success",
      locations: [{
        id: "starbucks-su",
        name: "Starbucks",
        open: true,
        status: { label: "open", message: "Open until 3:00 PM" },
        address: { metadata: "Student Union (SU)" },
      }],
    }, "2026-08-11");
    const merged = mergeUtdDiningLocations(auxiliary, dine);
    const starbucks = merged.find((item) => item.venue === "Starbucks");
    expect(starbucks).toMatchObject({
      id: "starbucks-su",
      hours: "Open until 3:00 PM",
      deliveryRobot: true,
    });
    expect(starbucks?.sourceIds).toEqual(expect.arrayContaining(["utd-auxiliary", "dine-on-campus"]));
  });

  it("normalizes Dine On Campus period/category/item menu data", () => {
    const periods = normalizeDineOnCampusMenu(MENU);
    expect(periods).toHaveLength(1);
    expect(periods[0]).toMatchObject({
      id: "every-day",
      name: "Every Day",
      categories: [{
        id: "pizza",
        name: "Pizza",
        items: [{
          id: "cheese",
          name: "Cheese Pizza",
          calories: "290",
          labels: ["Vegetarian"],
        }],
      }],
    });
  });

  it("merges menu period details without duplicating repeated items", () => {
    const first = normalizeDineOnCampusMenu(MENU);
    const second = normalizeDineOnCampusMenu(MENU);
    const merged = mergeDiningMenuPeriods(first, second);
    expect(merged).toHaveLength(1);
    expect(merged[0].categories[0].items).toHaveLength(1);
  });
});
