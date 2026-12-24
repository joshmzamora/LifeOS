import { describe, expect, it } from "vitest";
import {
  dineOnCampusMenuUrl,
  filterDiningMenuCategories,
  matchesDiningDiet,
  mergeDiningMenuPeriods,
  mergeUtdDiningLocations,
  normalizeDineOnCampusLocations,
  normalizeDineOnCampusMenu,
  officialUtdDiningScheduleFallback,
  parseUtdDiningOpenNow,
  parseUtdDiningSchedule,
  preferredDiningMenuPeriodId,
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

const FULL_SCHEDULE_HTML = `
<div class="accordion_three_hold" id="saturday">
  <h4><span id="link_saturday">Saturday, Aug&#160;29</span></h4>
  <div><table summary="Saturday Schedule">
    <tr><th>Location</th><th></th><th colspan="3">Hours</th></tr>
    <tr><td>Activity Center Bookstore &#040;<a>ACB</a>&#041;</td><td>Bookstore Coffee Shop</td><td colspan="3"><em>closed</em></td></tr>
    <tr><td>Andromeda Hall &#040;<a>RHA</a>&#041;</td><td>Comet Pi</td><td>3:00 p.m.</td><td>&#045;</td><td>10:00 p.m.</td></tr>
    <tr><td>&#160;</td><td>Dining Hall West</td><td>10:30 a.m.</td><td>&#045;</td><td>3:00 p.m.</td></tr>
    <tr><td>&#160;</td><td>&#160;</td><td>4:30 p.m.</td><td>&#045;</td><td>7:30 p.m.</td></tr>
    <tr><td>&#160;</td><td>The Market</td><td>3:00 p.m.</td><td>&#045;</td><td>10:00 p.m.</td></tr>
    <tr><td>Student Union &#040;<a>SU</a>&#041;</td><td>Kalachandji&#8217;s Express</td><td colspan="3"><em>closed</em></td></tr>
  </table></div>
</div>
<div class="accordion_three_hold" id="sunday">
  <h4><span id="link_sunday">Sunday, Aug&#160;30</span></h4>
  <div><table summary="Sunday Schedule">
    <tr><th>Location</th><th></th><th colspan="3">Hours</th></tr>
    <tr><td>Andromeda Hall &#040;<a>RHA</a>&#041;</td><td>Dining Hall West</td><td>10:30 a.m.</td><td>&#045;</td><td>7:30 p.m.</td></tr>
  </table></div>
</div>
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

  it("extracts daily schedules with closed venues and split service windows", () => {
    const schedules = parseUtdDiningSchedule(FULL_SCHEDULE_HTML);
    expect(schedules).toHaveLength(2);
    expect(schedules[0]).toMatchObject({ id: "saturday", label: "Saturday, Aug 29" });
    expect(schedules[0].items[0]).toEqual({
      area: "Activity Center Bookstore (ACB)",
      venue: "Bookstore Coffee Shop",
      windows: [],
      closed: true,
    });
    expect(schedules[0].items[2]).toEqual({
      area: "Andromeda Hall (RHA)",
      venue: "Dining Hall West",
      windows: ["10:30 a.m. – 3:00 p.m.", "4:30 p.m. – 7:30 p.m."],
      closed: false,
    });
    expect(schedules[0].items[4].venue).toBe("Kalachandji’s Express");
    expect(schedules[1].items[0].area).toBe("Andromeda Hall (RHA)");
  });

  it("keeps a venue open when only its after-midnight row is closed", () => {
    // UTD lists Comet Pi and the Andromeda Market this way over winter break.
    const [thursday] = parseUtdDiningSchedule(`
      <div class="accordion_three_hold" id="thursday"><table>
        <tr><td>Andromeda Hall (RHA)</td><td>Comet Pi</td><td colspan="3"><em>closed</em></td></tr>
        <tr><td>&#160;</td><td>&#160;</td><td>11:00&#160;a.m.</td><td>&#045;</td><td>9:00&#160;p.m.</td></tr>
        <tr><td>&#160;</td><td>Dining Hall West</td><td colspan="3"><em>closed</em></td></tr>
      </table></div>`);
    expect(thursday.items).toEqual([
      { area: "Andromeda Hall (RHA)", venue: "Comet Pi", windows: ["11:00 a.m. – 9:00 p.m."], closed: false },
      { area: "Andromeda Hall (RHA)", venue: "Dining Hall West", windows: [], closed: true },
    ]);
  });

  it("keeps an official dated schedule available when the UTD certificate chain is rejected upstream", () => {
    const schedules = officialUtdDiningScheduleFallback(new Date("2026-08-29T17:00:00Z"));
    expect(schedules).toHaveLength(7);
    expect(schedules.every((day) => day.items.length === 21)).toBe(true);
    expect(schedules[0]).toMatchObject({ id: "saturday", label: "Saturday, Aug 29" });
    expect(schedules[0].items.find((item) => item.venue === "Dining Hall West")).toEqual({
      area: "Andromeda Hall (RHA)",
      venue: "Dining Hall West",
      windows: ["10:30 a.m. – 3:00 p.m.", "4:30 p.m. – 7:30 p.m."],
      closed: false,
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

  it("trusts an open status label when the provider's open flag is false", () => {
    // Every location reports open: false, even while its own status says open.
    const locations = normalizeDineOnCampusLocations({ status: "success", locations: [
      { id: "taco", name: "Taco Bell Cantina", open: false, status: { label: "open", message: "Open. Closes at 12:00am." } },
      { id: "crave", name: "Crave", open: false, status: { label: "closed", message: "Closed. Opens tomorrow at 11:00am." } },
    ] });
    expect(locations.map((location) => location.open)).toEqual([true, false]);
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

  it("only shows protein when the menu identifies grams", () => {
    const item = (protein: unknown) => normalizeDineOnCampusMenu({ menu: { periods: { id: "p", name: "Breakfast", categories: [
      { id: "grill", name: "Grill", items: [{ id: "eggs", name: "Eggs", protein, filters: [] }] },
    ] } } })[0].categories[0].items[0];
    expect(item("12 g").proteinGrams).toBe(12);
    expect(item(12).proteinGrams).toBeUndefined();
    expect(item("15%").proteinGrams).toBeUndefined();
  });

  it("keeps calories the provider sends as numbers", () => {
    const item = (calories: unknown) => normalizeDineOnCampusMenu({ menu: { periods: { id: "p", name: "Breakfast", categories: [
      { id: "grill", name: "Grill", items: [{ id: "eggs", name: "Scrambled Eggs", calories, filters: [] }] },
    ] } } })[0].categories[0].items[0];
    expect(item(210).calories).toBe("210");
    expect(item(0).calories).toBe("0");
    expect(item(null).calories).toBeUndefined();
  });

  it("puts diet labels ahead of allergens so the short tag list shows them", () => {
    // The provider lists allergens first, and a dish row has room for three tags.
    const [period] = normalizeDineOnCampusMenu({ menu: { periods: { id: "p", name: "Breakfast", categories: [
      { id: "grill", name: "Grill", items: [{ id: "sausage", name: "Vegan Sausage", filters: [
        { name: "Celery*", type: "allergen" }, { name: "Garlic", type: "allergen" }, { name: "Soy", type: "allergen" },
        { name: "Vegan", type: "label" }, { name: "Vegetarian", type: "label" },
      ] }] },
    ] } } });
    expect(period.categories[0].items[0].labels).toEqual(["Vegan", "Vegetarian", "Celery*", "Garlic", "Soy"]);
  });

  it("filters dietary options only from affirmative provider labels", () => {
    const items = [
      { id: "chicken", name: "Chicken", description: "Vegetarian sides, contains gluten", labels: [] },
      { id: "plant", name: "Plant bowl", labels: ["Vegan"] },
      { id: "rice", name: "Rice", labels: ["Gluten-Friendly"] },
      { id: "fake", name: "Fake meat", labels: ["Non-Vegetarian"] },
      { id: "cheese", name: "Cheese", labels: ["Vegetarian"] },
    ];
    expect(items.filter((item) => matchesDiningDiet(item, "vegetarian")).map((item) => item.id))
      .toEqual(["plant", "cheese"]);
    expect(items.filter((item) => matchesDiningDiet(item, "vegan")).map((item) => item.id))
      .toEqual(["plant"]);
    expect(items.filter((item) => matchesDiningDiet(item, "gluten")).map((item) => item.id))
      .toEqual(["rice"]);
  });

  it.each([
    // Not a claim, whatever word it contains.
    ["Gluten", ""], ["Contains Gluten", ""], ["Gluten*", ""], ["Not Gluten Free", ""], ["May Contain Gluten", ""], ["Wheat", ""],
    ["Non-Vegan", ""], ["Not Vegan", ""], ["Vegan Option Available", ""], ["Non-Vegetarian", ""],
    ["Milk|Egg", ""], ["Halal", ""], ["Climate Friendly", ""],
    // A claim another label contradicts.
    ["Avoiding Gluten|Gluten", ""], ["Gluten Free|Contains Gluten", ""], ["Gluten-Friendly|Wheat*", ""], ["Gluten Free|Not Gluten Free", ""],
    ["Vegan|Non-Vegan", ""], ["Vegan|Vegetarian|Milk", "vegetarian"], ["Vegetarian|Fish", ""],
    // Claims the provider makes.
    ["Gluten Free", "gluten"], ["Gluten-Friendly", "gluten"], ["gluten_free", "gluten"], ["Avoiding Gluten", "gluten"],
    ["Made Without Gluten", "gluten"], ["Avoiding Gluten|Milk|Egg", "gluten"],
    ["Vegan", "vegetarian vegan"], ["Vegan|Vegetarian|Soy", "vegetarian vegan"], ["Vegan|Gluten", "vegetarian vegan"],
    ["Vegetarian", "vegetarian"], ["Not Vegan|Vegetarian|Milk", "vegetarian"], ["Vegan|Avoiding Gluten", "vegetarian vegan gluten"],
  ])("reads the dietary claims in %s as: %s", (labels, expected) => {
    // From the provider, where a tag can be an allergen, and as a saved menu, which keeps only names.
    const [period] = normalizeDineOnCampusMenu({ menu: { periods: { id: "p", name: "Lunch", categories: [
      { id: "grill", name: "Grill", items: [{ id: "dish", name: "Dish", filters: labels.split("|").map((name) => ({ name, type: "allergen" })) }] },
    ] } } });
    for (const item of [period.categories[0].items[0], { labels: labels.split("|") }]) {
      expect((["vegetarian", "vegan", "gluten"] as const).filter((diet) => matchesDiningDiet(item, diet)).join(" ")).toBe(expected);
    }
  });

  it("searches station names as well as dishes and combines search with dietary filters", () => {
    const categories = [{
      id: "grill",
      name: "Grill",
      items: [
        { id: "chicken", name: "Chicken", labels: [] },
        { id: "plant", name: "Plant bowl", labels: ["Vegan"] },
      ],
    }];
    expect(filterDiningMenuCategories(categories, "grill", "all")[0].items).toHaveLength(2);
    expect(filterDiningMenuCategories(categories, "grill", "vegan")[0].items.map((item) => item.id))
      .toEqual(["plant"]);
    expect(filterDiningMenuCategories(categories, "plant", "all")[0].items.map((item) => item.id))
      .toEqual(["plant"]);
    expect(filterDiningMenuCategories(categories, "pizza", "all")).toEqual([]);
    expect(categories[0].items).toHaveLength(2);
  });

  it("merges menu period details without duplicating repeated items", () => {
    const first = normalizeDineOnCampusMenu(MENU);
    const second = normalizeDineOnCampusMenu(MENU);
    const merged = mergeDiningMenuPeriods(first, second);
    expect(merged).toHaveLength(1);
    expect(merged[0].categories[0].items).toHaveLength(1);
  });

  it("selects the current Dallas meal period instead of always showing breakfast", () => {
    const periods = ["Breakfast", "Lunch", "Dinner"].map((name) => ({
      id: name.toLowerCase(),
      name,
      categories: [],
    }));

    expect(preferredDiningMenuPeriodId(periods, "2026-09-04", new Date("2026-09-04T14:00:00Z"))).toBe("breakfast");
    expect(preferredDiningMenuPeriodId(periods, "2026-09-04", new Date("2026-09-04T17:30:00Z"))).toBe("lunch");
    expect(preferredDiningMenuPeriodId(periods, "2026-09-04", new Date("2026-09-04T23:35:00Z"))).toBe("dinner");
    expect(preferredDiningMenuPeriodId(periods, "2026-09-05", new Date("2026-09-04T23:35:00Z"))).toBe("breakfast");
  });
});
