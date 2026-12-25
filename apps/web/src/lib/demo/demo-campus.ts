/** Sample campus data in the shape Pod's own server gives. It says nothing about today. */
import type { CampusStatusResponse, DiningResponse } from "@/components/utd-campus-types";
import { officialUtdDiningScheduleFallback, type UtdDiningMenuCategory } from "@/lib/integrations/utd/dining";
import { withScheduledDiningLocations } from "@/lib/integrations/utd/dining-status";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";

const PLACE = "https://calendar.utdallas.edu/";

/** Shown until the real calendar arrives, or when it can't. */
export function sampleEvents(now: Date): UtdEventCandidate[] {
  const list: Array<[title: string, days: number, hour: number, venue: string, cost: string, miles: number, tags: string[], description: string]> = [
    ["Trivia Night", 0, 20, "The Corner Pub", "Free", 2.4, ["games"], "Teams of up to six. Four rounds, one of them all music."],
    ["Live Music on the Lawn", 1, 19, "Town Square", "Free", 3.1, ["music"], "Bring a blanket. Food trucks from six."],
    ["Stand-up Showcase", 1, 20, "The Loft", "$10", 7.2, ["comedy"], "Six comics, ten minutes each."],
    ["Sunday Run Club", 2, 9, "The creek trail", "Free", 5.5, ["outdoors"], "Three miles at any pace, then coffee."],
    ["Board Game Night", 2, 18, "Student Union", "Free", 0, ["games"], "Bring a game or learn one there."],
    ["Free Pizza Study Break", 3, 21, "McDermott Library", "Free", 0, ["food"], "While it lasts."],
    ["Taco Festival", 4, 12, "Main Street", "$5", 6.8, ["food"], "Twenty stands on one street."],
    ["Film Night", 5, 20, "Lecture Hall", "Free", 0, ["arts"], "A short film before the feature."],
    ["Comets Basketball", 6, 19, "Activity Center", "Free with ID", 0, ["sports"], "Doors at six."],
  ];
  return list.map(([title, days, hour, venue, cost, miles, tags, description], index) => {
    const start = new Date(now);
    start.setDate(start.getDate() + days);
    start.setHours(hour, 0, 0, 0);
    if (start <= now) start.setDate(start.getDate() + 1);
    return {
      externalId: `sample-${index}`, title, start: start.toISOString(), end: new Date(start.getTime() + 2 * 3_600_000).toISOString(), allDay: false,
      venue, location: venue, cost, free: cost.startsWith("Free"), miles, tags, description, url: PLACE, sourceIds: [miles ? "visit-plano" : "utd-calendar"],
    };
  });
}

const MENU: Record<string, Array<[station: string, dishes: string]>> = {
  Breakfast: [["Griddle", "Buttermilk pancakes, Scrambled eggs, Turkey sausage, Breakfast potatoes"], ["Bakery", "Banana bread, Cinnamon roll, Blueberry muffin"], ["Fruit and yogurt", "Greek yogurt, Granola, Fresh melon"]],
  Lunch: [["Grill", "Smash burger, Crispy chicken sandwich, Waffle fries, Black bean burger"], ["Global kitchen", "Chicken tikka masala, Vegetable samosa, Basmati rice, Garlic naan"], ["Oven", "Margherita pizza, Pepperoni pizza, Garlic knots"], ["Sweets", "Soft serve, Chocolate chip cookie"]],
  Dinner: [["Grill", "Smash burger, Grilled salmon, Waffle fries, Roasted broccoli"], ["Global kitchen", "Beef bulgogi, Kimchi fried rice, Vegetable dumplings, Miso soup"], ["Oven", "Margherita pizza, Baked ziti, Garlic knots"], ["Sweets", "Soft serve, Peach cobbler, Brownie"]],
};
const MEATLESS = /pancakes|eggs|potatoes|bread|roll|muffin|yogurt|granola|melon|bean|fries|samosa|rice|naan|margherita|knots|serve|cookie|broccoli|dumplings|cobbler|brownie/i;

export function sampleMenu(date: string) {
  return {
    date, unavailable: false, sourceUrl: "https://dineoncampus.com/utdallasdining/whats-on-the-menu", fetchedAt: new Date().toISOString(),
    periods: Object.entries(MENU).map(([name, stations]) => ({
      id: name.toLowerCase(), name,
      categories: stations.map(([station, dishes]): UtdDiningMenuCategory => ({
        id: `${name}-${station}`, name: station,
        items: dishes.split(", ").map((dish) => ({ id: `${name}-${dish}`, name: dish, labels: MEATLESS.test(dish) ? ["Vegetarian"] : [] })),
      })),
    })),
  };
}

export function sampleDining(now: Date): DiningResponse {
  const schedule = officialUtdDiningScheduleFallback(now);
  const locations = withScheduledDiningLocations([], schedule, true, now).map((place) => ({ ...place, name: place.venue, hours: place.open ? `Open until ${place.hours.split(/[–-]/).at(-1)!.trim()}` : place.hours }));
  return {
    locations, schedule, openNow: locations.filter(({ open }) => open === true), scheduleSource: "live", unavailable: false, message: null,
    fetchedAt: now.toISOString(), sourceUrl: "https://dineoncampus.com/utdallasdining/hours-of-operation",
  };
}

export function sampleCampus(now: Date): CampusStatusResponse {
  const hour = now.getHours();
  const place = (id: string, name: string, from: number, to: number) => {
    const clock = (value: number) => `${value % 12 || 12} ${value % 24 < 12 ? "AM" : "PM"}`;
    return { id, name, hoursToday: `${clock(from)} – ${clock(to)}`, open: hour >= from && hour < to, closesAt: clock(to), opensAt: clock(from) };
  };
  return {
    library: place("library", "McDermott Library", 7, 24),
    recreation: [place("rec-center-west", "Rec Center West", 6, 24), place("activity-center", "Activity Center", 6, 23)],
    fetchedAt: now.toISOString(),
    sources: { recreation: { available: true }, library: { available: true } },
  };
}
