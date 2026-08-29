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
        if (lastItem && timeWindow) lastItem.windows.push(timeWindow);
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
    const open = location.open === true;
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
    filters?: unknown;
  };
  const id = text(item.id);
  const name = text(item.name);
  if (!id || !name) return null;
  const labels = Array.isArray(item.filters)
    ? item.filters.flatMap((filter) => {
      if (!filter || typeof filter !== "object" || Array.isArray(filter)) return [];
      const label = text((filter as { name?: unknown }).name);
      return label ? [label] : [];
    })
    : [];
  const description = text(item.desc);
  const calories = text(item.calories);
  return {
    id,
    name,
    ...(description ? { description } : {}),
    ...(calories ? { calories } : {}),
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
