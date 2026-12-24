export type UtdDiningSourceId = "utd-auxiliary" | "dine-on-campus";

export type UtdDiningDayId = "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";

export interface UtdDiningScheduleItem {
  area: string;
  venue: string;
  windows: string[];
  closed: boolean;
}

export interface UtdDiningDaySchedule {
  id: UtdDiningDayId;
  label: string;
  items: UtdDiningScheduleItem[];
}

export interface UtdDiningLocation {
  /** Optional label from older cached dining responses. */
  name?: string;
  id?: string;
  area: string;
  venue: string;
  hours: string;
  open?: boolean;
  statusLabel?: string;
  closingSoon: boolean;
  boost: boolean;
  deliveryRobot: boolean;
  sourceIds: UtdDiningSourceId[];
  menuUrl?: string;
}

export interface UtdDiningMenuItem {
  id: string;
  name: string;
  description?: string;
  calories?: string;
  proteinGrams?: number;
  labels: string[];
}

export interface UtdDiningMenuCategory {
  id: string;
  name: string;
  items: UtdDiningMenuItem[];
}

export interface UtdDiningMenuPeriod {
  id: string;
  name: string;
  categories: UtdDiningMenuCategory[];
}

export type DiningDietFilter = "all" | "vegetarian" | "vegan" | "gluten";

const GLUTEN_CLAIMS = new Set([
  "gluten free", "gluten friendly", "avoiding gluten", "made without gluten", "made without gluten containing ingredients",
]);
/** Allergen names as the provider lists them, such as "Egg", "Shellfish*" or "Contains Milk". */
const MEAT = /^(?:contains )?(?:beef|pork|chicken|poultry|turkey|meat|gelatin|fish|shellfish|crustacean shellfish)$/;
const ANIMAL_PRODUCT = /^(?:contains )?(?:milk|dairy|eggs?|honey)$/;

/**
 * The only source of dietary claims, for badges and filters alike. A claim needs a
 * provider label that states it exactly, and no other label that casts doubt on it.
 * Never match part of a label: "Gluten", "Non-Vegan" and "Vegan Option Available"
 * are not claims. Saved menus keep these raw labels, so old copies follow this too.
 */
export function matchesDiningDiet(item: Pick<UtdDiningMenuItem, "labels">, filter: Exclude<DiningDietFilter, "all">): boolean {
  const labels = item.labels.map((label) => label.toLowerCase().replace(/[-_\s]+/g, " ").trim());
  // A footnote mark must not hide a warning, so doubts ignore punctuation and claims don't.
  const names = labels.map((label) => label.replace(/[^a-z]+/g, " ").trim());
  if (filter === "gluten") {
    return labels.some((label) => GLUTEN_CLAIMS.has(label))
      && !names.some((name) => /gluten|\b(?:wheat|barley|rye|malt)\b/.test(name) && !GLUTEN_CLAIMS.has(name));
  }
  const vegan = labels.includes("vegan")
    && !names.some((name) => (name.includes("vegan") && name !== "vegan") || MEAT.test(name) || ANIMAL_PRODUCT.test(name));
  if (filter === "vegan") return vegan;
  return (vegan || labels.includes("vegetarian"))
    && !names.some((name) => (name.includes("vegetarian") && name !== "vegetarian") || MEAT.test(name));
}

export function filterDiningMenuCategories(
  categories: UtdDiningMenuCategory[],
  query: string,
  dietFilter: DiningDietFilter,
): UtdDiningMenuCategory[] {
  const search = query.trim().toLowerCase();
  return categories.map((category) => ({
    ...category,
    items: category.items.filter((item) => {
      const searchable = `${category.name} ${item.name} ${item.description ?? ""} ${item.labels.join(" ")}`.toLowerCase();
      return (!search || searchable.includes(search))
        && (dietFilter === "all" || matchesDiningDiet(item, dietFilter));
    }),
  })).filter((category) => category.items.length > 0);
}

interface DineOnCampusStatusLocation {
  id?: unknown;
  name?: unknown;
  open?: unknown;
  status?: {
    label?: unknown;
    message?: unknown;
    color?: unknown;
  } | null;
  address?: {
    street?: unknown;
    metadata?: unknown;
    abbreviation?: unknown;
  } | null;
}

const DINE_ON_CAMPUS_SITE_SLUG = "utdallasdining";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function decodeHtml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;|&#8211;/gi, "–")
    .replace(/&mdash;|&#8212;/gi, "—")
    .replace(/&#8217;/g, "’");
}

function cleanCell(value: string): string {
  return decodeHtml(value)
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\(\s+([^)]*?)\s+\)/g, "($1)")
    .trim();
}

function section(html: string, heading: string, nextHeading: string): string {
  const start = html.search(new RegExp(`>\\s*${heading}\\s*<`, "i"));
  if (start < 0) return "";
  const tail = html.slice(start);
  const end = tail.search(new RegExp(`>\\s*${nextHeading}\\s*<`, "i"));
  return end > 0 ? tail.slice(0, end) : tail;
}

function tableRows(html: string): string[][] {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)]
      .map((cell) => cleanCell(cell[1]))
      .filter(Boolean),
  ).filter((cells) => cells.length > 0);
}

function tableRowsPreservingEmptyCells(html: string): string[][] {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((row) => [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)]
      .map((cell) => cleanCell(cell[1])))
    .filter((cells) => cells.length > 0);
}

function looksLikeTime(value: string): boolean {
  return /\b\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?)\b/i.test(value) || /\bclosed\b/i.test(value);
}

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function dateOnly(value: string | Date): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
}

export function dineOnCampusMenuUrl(locationName: string, date: string | Date = new Date()): string {
  return `https://dineoncampus.com/${DINE_ON_CAMPUS_SITE_SLUG}/whats-on-the-menu/${slugify(locationName)}/${dateOnly(date)}/every-day`;
}

export function parseUtdDiningOpenNow(html: string): UtdDiningLocation[] {
  const openNow = section(html, "Now Open", "Full Schedule");
  if (!openNow) return [];
  const output: UtdDiningLocation[] = [];
  let lastArea = "Campus";

  for (const cells of tableRows(openNow)) {
    const joined = cells.join(" ");
    if (/location\s+hours/i.test(joined) || /boost mobile and delivery robot orders available/i.test(joined)) continue;
    const timeStart = cells.findIndex(looksLikeTime);
    if (timeStart < 0) continue;
    const textCells = cells.slice(0, timeStart);
    if (textCells.length === 0) continue;

    let area = lastArea;
    let venue = textCells[textCells.length - 1];
    if (textCells.length >= 2) {
      area = textCells[0];
      venue = textCells.slice(1).join(" ");
      lastArea = area;
    }

    venue = venue
      .replace(/\[?Boost mobile orders available\.?\]?/gi, "")
      .replace(/\[?Delivery robot orders available\.?\]?/gi, "")
      .replace(/\*+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!venue) continue;

    const hours = cells.slice(timeStart).filter((cell) => cell !== "-").join(" – ");
    output.push({
      area,
      venue,
      hours,
      open: !/\bclosed\b/i.test(hours),
      statusLabel: /closing soon/i.test(joined) ? "Closing soon" : "Open",
      closingSoon: /closing soon/i.test(joined),
      boost: /boost mobile/i.test(joined),
      deliveryRobot: /delivery robot/i.test(joined),
      sourceIds: ["utd-auxiliary"],
    });
  }

  const seen = new Set<string>();
  return output.filter((item) => {
    const key = `${item.area}:${item.venue}:${item.hours}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const DINING_DAY_IDS: UtdDiningDayId[] = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

export const UTD_DINING_SCHEDULE_FALLBACK_CHECKED_AT = "2026-08-29";

const FALLBACK_AREAS = [
  "Activity Center Bookstore (ACB)",
  "Andromeda Hall (RHA)",
  "Engineering and Computer Science West (ECSW)",
  "Naveen Jindal School of Management (JSOM)",
  "Parking Structure 3 (PS3)",
  "Sciences Building (SCI)",
  "Student Union (SU)",
] as const;

type FallbackDiningRow = readonly [areaIndex: number, venue: string, ...windows: string[]];

function weekendFallbackRows(sunday: boolean): FallbackDiningRow[] {
  return [
    [0, "Bookstore Coffee Shop"],
    [1, "Comet Pi", "3:00 p.m. – 10:00 p.m."],
    [1, "Dining Hall West", "10:30 a.m. – 3:00 p.m.", "4:30 p.m. – 7:30 p.m."],
    [1, "The Market", "3:00 p.m. – 10:00 p.m."],
    [2, "The Market"],
    [3, "Starbucks"],
    [3, "The Market"],
    [4, "Einstein Bros Bagels"],
    [4, "Taco Bell Cantina", sunday ? "11:00 a.m. – 12:00 a.m." : "11:00 a.m. – 7:00 p.m."],
    [5, "The Market"],
    [6, "Buffalo Wild Wings"],
    sunday ? [6, "Chick-Fil-A"] : [6, "Chick-Fil-A", "11:00 a.m. – 3:00 p.m."],
    [6, "Crave"],
    [6, "Firehouse Subs"],
    [6, "Food Truck Park"],
    [6, "Kalachandji’s Express"],
    [6, "Panda Express"],
    [6, "Starbucks", "10:00 a.m. – 3:00 p.m."],
    [6, "Tea Co"],
    [6, "The Halal Shack"],
    [6, "The Market"],
  ];
}

function weekdayFallbackRows(includeOvernight: boolean): FallbackDiningRow[] {
  const lateHours = includeOvernight
    ? ["12:00 a.m. – 1:00 a.m.", "11:00 a.m. – 12:00 a.m."]
    : ["11:00 a.m. – 12:00 a.m."];
  return [
    [0, "Bookstore Coffee Shop", "8:00 a.m. – 2:00 p.m."],
    [1, "Comet Pi", ...lateHours],
    [1, "Dining Hall West", "7:00 a.m. – 10:00 a.m.", "11:00 a.m. – 3:00 p.m.", "4:30 p.m. – 9:00 p.m."],
    [1, "The Market", ...lateHours],
    [2, "The Market", "10:00 a.m. – 3:00 p.m."],
    [3, "Starbucks", "8:00 a.m. – 6:00 p.m."],
    [3, "The Market", "8:00 a.m. – 9:00 p.m."],
    [4, "Einstein Bros Bagels", "7:30 a.m. – 4:00 p.m."],
    [4, "Taco Bell Cantina", "9:00 a.m. – 12:00 a.m."],
    [5, "The Market", "9:00 a.m. – 3:00 p.m."],
    [6, "Buffalo Wild Wings", "11:00 a.m. – 6:00 p.m."],
    [6, "Chick-Fil-A", "8:00 a.m. – 6:00 p.m."],
    [6, "Crave", "11:00 a.m. – 8:00 p.m."],
    [6, "Firehouse Subs", "11:00 a.m. – 3:00 p.m."],
    [6, "Food Truck Park", "11:00 a.m. – 2:00 p.m."],
    [6, "Kalachandji’s Express", "11:00 a.m. – 8:00 p.m."],
    [6, "Panda Express", "11:00 a.m. – 6:00 p.m."],
    [6, "Starbucks", "8:00 a.m. – 8:00 p.m."],
    [6, "Tea Co", "10:00 a.m. – 5:00 p.m."],
    [6, "The Halal Shack", "11:00 a.m. – 8:00 p.m."],
    [6, "The Market", "9:00 a.m. – 5:00 p.m."],
  ];
}

function fridayFallbackRows(): FallbackDiningRow[] {
  return [
    [0, "Bookstore Coffee Shop", "8:00 a.m. – 2:00 p.m."],
    [1, "Comet Pi", "12:00 a.m. – 1:00 a.m.", "11:00 a.m. – 11:00 p.m."],
    [1, "Dining Hall West", "7:00 a.m. – 10:00 a.m.", "11:00 a.m. – 3:00 p.m.", "4:30 p.m. – 7:30 p.m."],
    [1, "The Market", "12:00 a.m. – 1:00 a.m.", "11:00 a.m. – 11:00 p.m."],
    [2, "The Market"],
    [3, "Starbucks", "8:00 a.m. – 6:00 p.m."],
    [3, "The Market", "11:00 a.m. – 3:00 p.m."],
    [4, "Einstein Bros Bagels", "7:30 a.m. – 4:00 p.m."],
    [4, "Taco Bell Cantina", "9:00 a.m. – 12:00 a.m."],
    [5, "The Market", "9:00 a.m. – 2:00 p.m."],
    [6, "Buffalo Wild Wings", "11:00 a.m. – 4:00 p.m."],
    [6, "Chick-Fil-A", "8:00 a.m. – 5:00 p.m."],
    [6, "Crave", "11:00 a.m. – 5:00 p.m."],
    [6, "Firehouse Subs", "11:00 a.m. – 2:00 p.m."],
    [6, "Food Truck Park"],
    [6, "Kalachandji’s Express", "11:00 a.m. – 3:00 p.m."],
    [6, "Panda Express", "11:00 a.m. – 3:00 p.m."],
    [6, "Starbucks", "8:00 a.m. – 7:00 p.m."],
    [6, "Tea Co", "10:00 a.m. – 3:00 p.m."],
    [6, "The Halal Shack", "11:00 a.m. – 3:00 p.m."],
    [6, "The Market", "9:00 a.m. – 2:00 p.m."],
  ];
}

function fallbackRowsForDay(id: UtdDiningDayId): FallbackDiningRow[] {
  if (id === "saturday") return weekendFallbackRows(false);
  if (id === "sunday") return weekendFallbackRows(true);
  if (id === "friday") return fridayFallbackRows();
  return weekdayFallbackRows(id !== "monday");
}

export function officialUtdDiningScheduleFallback(now = new Date()): UtdDiningDaySchedule[] {
  const dallasParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
  }).formatToParts(now);
  const values = Object.fromEntries(dallasParts.map((part) => [part.type, part.value]));
  const today = values.weekday.toLowerCase() as UtdDiningDayId;
  const todayIndex = DINING_DAY_IDS.indexOf(today);
  const dallasDate = new Date(`${values.year}-${values.month}-${values.day}T12:00:00Z`);

  return Array.from({ length: 7 }, (_, offset) => {
    const id = DINING_DAY_IDS[(todayIndex + offset) % DINING_DAY_IDS.length];
    const date = new Date(dallasDate);
    date.setUTCDate(date.getUTCDate() + offset);
    return {
      id,
      label: new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(date),
      items: fallbackRowsForDay(id).map(([areaIndex, venue, ...windows]) => ({
        area: FALLBACK_AREAS[areaIndex],
        venue,
        windows,
        closed: windows.length === 0,
      })),
    };
  });
}

export function parseUtdDiningSchedule(html: string): UtdDiningDaySchedule[] {
  const schedules: UtdDiningDaySchedule[] = [];
  const dayPattern = DINING_DAY_IDS.join("|");
  const blockPattern = new RegExp(
    `<div\\b[^>]*class=["'][^"']*accordion_three_hold[^"']*["'][^>]*id=["'](${dayPattern})["'][^>]*>([\\s\\S]*?)(?=<div\\b[^>]*class=["'][^"']*accordion_three_hold|$)`,
    "gi",
  );

  for (const match of html.matchAll(blockPattern)) {
    const id = match[1].toLowerCase() as UtdDiningDayId;
    const block = match[2];
    const labelMatch = block.match(new RegExp(`<span\\b[^>]*id=["']link_${id}["'][^>]*>([\\s\\S]*?)<\\/span>`, "i"));
    const tableMatch = block.match(/<table\b[^>]*>([\s\S]*?)<\/table>/i);
    if (!tableMatch) continue;

    const items: UtdDiningScheduleItem[] = [];
    let lastArea = "UT Dallas";
    let lastItem: UtdDiningScheduleItem | null = null;

    for (const cells of tableRowsPreservingEmptyCells(tableMatch[1])) {
      if (/location\s+hours/i.test(cells.join(" ")) || cells.length < 3) continue;
      const [areaCell = "", venueCell = "", startCell = "", separatorCell = "", endCell = ""] = cells;
      if (areaCell) lastArea = areaCell;
      const isClosed = /\bclosed\b/i.test([startCell, separatorCell, endCell].join(" "));
      const timeWindow = isClosed
        ? ""
        : [startCell, endCell].filter(Boolean).join(" – ");

      if (!venueCell) {
        if (lastItem && timeWindow) {
          lastItem.windows.push(timeWindow);
          // A venue's first row can close only its after-midnight window.
          lastItem.closed = false;
        }
        continue;
      }

      const item: UtdDiningScheduleItem = {
        area: lastArea,
        venue: venueCell,
        windows: timeWindow ? [timeWindow] : [],
        closed: isClosed,
      };
      items.push(item);
      lastItem = item;
    }

    schedules.push({
      id,
      label: labelMatch ? cleanCell(labelMatch[1]) : id[0].toUpperCase() + id.slice(1),
      items,
    });
  }

  return schedules;
}

export function normalizeDineOnCampusLocations(
  value: unknown,
  date: string | Date = new Date(),
): UtdDiningLocation[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const response = value as { status?: unknown; locations?: unknown };
  if (text(response.status).toLowerCase() === "failure" || !Array.isArray(response.locations)) return [];

  return response.locations.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const location = candidate as DineOnCampusStatusLocation;
    const id = text(location.id);
    const venue = text(location.name);
    if (!id || !venue) return [];

    const statusLabel = text(location.status?.label);
    const statusMessage = text(location.status?.message);
    // The provider currently sends open: false everywhere; its status label is right.
    const open = location.open === true || statusLabel.toLowerCase() === "open";
    const area = text(location.address?.metadata)
      || text(location.address?.abbreviation)
      || text(location.address?.street)
      || "UT Dallas";
    const combinedStatus = [statusLabel, statusMessage].filter(Boolean).join(" ");

    return [{
      id,
      area,
      venue,
      hours: statusMessage || statusLabel || (open ? "Open" : "Closed"),
      open,
      ...(statusLabel ? { statusLabel } : {}),
      closingSoon: /closing soon|closes soon/i.test(combinedStatus),
      boost: false,
      deliveryRobot: false,
      sourceIds: ["dine-on-campus"] as UtdDiningSourceId[],
      menuUrl: dineOnCampusMenuUrl(venue, date),
    }];
  });
}

function canonical(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|utd|university|of|texas|at|dallas)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalArea(value: string): string {
  return canonical(value.replace(/\([^)]*\)/g, " "));
}

function locationKey(location: UtdDiningLocation): string {
  return `${canonicalArea(location.area)}|${canonical(location.venue)}`;
}

export function mergeUtdDiningLocations(...groups: UtdDiningLocation[][]): UtdDiningLocation[] {
  const merged = new Map<string, UtdDiningLocation>();

  for (const group of groups) {
    for (const location of group) {
      const key = locationKey(location);
      const existing = merged.get(key);
      if (!existing) {
        merged.set(key, { ...location, sourceIds: [...new Set(location.sourceIds)] });
        continue;
      }

      const preferDineOnCampus = location.sourceIds.includes("dine-on-campus");
      const next: UtdDiningLocation = {
        ...existing,
        ...(preferDineOnCampus ? {
          id: location.id ?? existing.id,
          hours: location.hours || existing.hours,
          open: location.open ?? existing.open,
          statusLabel: location.statusLabel ?? existing.statusLabel,
          menuUrl: location.menuUrl ?? existing.menuUrl,
        } : {}),
        closingSoon: existing.closingSoon || location.closingSoon,
        boost: existing.boost || location.boost,
        deliveryRobot: existing.deliveryRobot || location.deliveryRobot,
        sourceIds: [...new Set([...existing.sourceIds, ...location.sourceIds])],
      };
      merged.set(key, next);
    }
  }

  return [...merged.values()];
}

function normalizeMenuItem(value: unknown): UtdDiningMenuItem | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as {
    id?: unknown;
    name?: unknown;
    desc?: unknown;
    calories?: unknown;
    proteinGrams?: unknown;
    protein?: unknown;
    filters?: unknown;
  };
  const id = text(item.id);
  const name = text(item.name);
  if (!id || !name) return null;
  const filters = Array.isArray(item.filters)
    ? item.filters.flatMap((filter) => {
      if (!filter || typeof filter !== "object" || Array.isArray(filter)) return [];
      const { name: label, type } = filter as { name?: unknown; type?: unknown };
      return text(label) ? [{ label: text(label), allergen: type === "allergen" }] : [];
    })
    : [];
  // The provider lists allergens first, but dish rows show only the first few tags.
  const labels = [...filters.filter((filter) => !filter.allergen), ...filters.filter((filter) => filter.allergen)]
    .map((filter) => filter.label);
  const description = text(item.desc);
  // Never infer protein from calories or assume a unit for a bare protein field.
  const grams = typeof item.protein === "string" ? /^(\d+(?:\.\d+)?)\s*g$/i.exec(item.protein.trim()) : null;
  const protein = grams ? Number(grams[1]) : item.proteinGrams;
  const calories = typeof item.calories === "number" && Number.isFinite(item.calories)
    ? String(item.calories)
    : text(item.calories);
  return {
    id,
    name,
    ...(description ? { description } : {}),
    ...(calories ? { calories } : {}),
    ...(typeof protein === "number" && Number.isFinite(protein) && protein >= 0 ? { proteinGrams: protein } : {}),
    labels,
  };
}

function normalizeCategories(value: unknown): UtdDiningMenuCategory[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const category = candidate as { id?: unknown; name?: unknown; items?: unknown };
    const name = text(category.name) || `Menu ${index + 1}`;
    const id = text(category.id) || slugify(name) || String(index);
    const items = Array.isArray(category.items)
      ? category.items.map(normalizeMenuItem).filter((item): item is UtdDiningMenuItem => Boolean(item))
      : [];
    return items.length > 0 ? [{ id, name, items }] : [];
  });
}

export function normalizeDineOnCampusMenu(value: unknown): UtdDiningMenuPeriod[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const response = value as { menu?: unknown };
  if (!response.menu || typeof response.menu !== "object" || Array.isArray(response.menu)) return [];
  const menu = response.menu as { periods?: unknown };
  const periods = menu.periods;

  if (Array.isArray(periods)) {
    return periods.flatMap((candidate, index) => {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
      const period = candidate as { id?: unknown; name?: unknown; categories?: unknown };
      const categories = normalizeCategories(period.categories);
      if (categories.length === 0) return [];
      const name = text(period.name) || `Period ${index + 1}`;
      return [{ id: text(period.id) || slugify(name) || String(index), name, categories }];
    });
  }

  if (periods && typeof periods === "object") {
    const period = periods as { id?: unknown; name?: unknown; categories?: unknown };
    const categories = normalizeCategories(period.categories);
    if (categories.length === 0) return [];
    const name = text(period.name) || "Every Day";
    return [{ id: text(period.id) || slugify(name) || "every-day", name, categories }];
  }

  return [];
}

export function mergeDiningMenuPeriods(...groups: UtdDiningMenuPeriod[][]): UtdDiningMenuPeriod[] {
  const periods = new Map<string, UtdDiningMenuPeriod>();
  for (const group of groups) {
    for (const period of group) {
      const key = canonical(period.name) || period.id;
      const existing = periods.get(key);
      if (!existing) {
        periods.set(key, period);
        continue;
      }
      const categories = new Map(existing.categories.map((category) => [canonical(category.name) || category.id, category]));
      for (const category of period.categories) {
        const categoryKey = canonical(category.name) || category.id;
        const current = categories.get(categoryKey);
        if (!current) {
          categories.set(categoryKey, category);
          continue;
        }
        const items = new Map(current.items.map((item) => [item.id, item]));
        category.items.forEach((item) => items.set(item.id, item));
        categories.set(categoryKey, { ...current, items: [...items.values()] });
      }
      periods.set(key, { ...existing, categories: [...categories.values()] });
    }
  }
  return [...periods.values()];
}

function localDateInDallas(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function minutesInDallas(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Number(values.hour) * 60 + Number(values.minute);
}

export function preferredDiningMenuPeriodId(
  periods: UtdDiningMenuPeriod[],
  date?: string,
  now = new Date(),
): string | null {
  if (periods.length === 0) return null;
  if (date && date !== localDateInDallas(now)) return periods[0].id;

  const minutes = minutesInDallas(now);
  const pattern = minutes >= 16 * 60
    ? /\b(dinner|supper|evening)\b/i
    : minutes >= 10 * 60 + 30
      ? /\b(lunch|brunch|midday)\b/i
      : /\b(breakfast|morning)\b/i;
  const matchingPeriod = periods.find((period) => pattern.test(period.name));
  if (matchingPeriod) return matchingPeriod.id;

  return minutes >= 16 * 60 ? periods[periods.length - 1].id : periods[0].id;
}
