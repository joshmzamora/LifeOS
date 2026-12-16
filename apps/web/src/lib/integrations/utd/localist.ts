import { DEFAULT_TIME_ZONE, zonedDate, zonedParts } from "@/lib/planning/calendar-availability";
import { UTD_INTEGRATIONS } from "./registry";

export type UpcomingEventPriority = "must_attend" | "high_value" | "optional" | "skip";

export interface UtdEventCandidate {
  externalId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  description?: string;
  organizer?: string;
  url: string;
  sourceIds: string[];
  priority?: UpcomingEventPriority;
  priorityReason?: string;
  ingestionSource?: "official" | "ai" | "manual";
}

type LocalistEventInstance = {
  id?: number | string;
  start?: string;
  end?: string | null;
  all_day?: boolean;
};

type LocalistEvent = {
  id?: number | string;
  title?: string;
  url?: string;
  localist_url?: string;
  description_text?: string;
  description?: string;
  location_name?: string;
  room_number?: string;
  address?: string;
  event_instances?: Array<{ event_instance?: LocalistEventInstance }>;
  [key: string]: unknown;
};

const CLASSIFIER_IDS = new Map(
  UTD_INTEGRATIONS
    .filter((item) => item.eventClassifier)
    .map((item) => [item.eventClassifier as string, item.id]),
);

const CLASSIFIERS: Array<[string, RegExp]> = [
  ["academic", /academic calendar|registrar|registration|census|withdraw|drop a class|add\/swap|final exam|grades available|classes begin|commencement/i],
  ["ecs", /engineering|computer science|jonsson|\becs\b|\bece\b|mechanical engineering|biomedical engineering|systems engineering/i],
  ["honors", /\bhonors\b|hobson wildenthal|collegium v|national merit/i],
  ["career", /career center|career and professional|career fair|job fair|internship|recruit|employer|comet trek|12twenty/i],
  ["student-orgs", /student organization|\bsoc\b|student org|organization fair|club fair/i],
  ["urec", /university recreation|\burec\b|intramural|fitness|rec center|activity center|sports & recreation/i],
  ["library", /mcdermott library|library events|\blibrary\b|nebula gallery/i],
  ["health", /student health|health & wellness|wellness center|counseling|recovery|health center/i],
  ["bass", /harry w\. bass jr\.|bass school|arts, humanities, and technology|arts_humanities_and_technology/i],
  ["arts", /arts & performances|arts & culture|performance|concert|gallery|theatre|theater|museum|athenaeum/i],
  ["research", /\bresearch\b|seminar series|research day|research showcase|symposium/i],
  ["innovation", /entrepreneurship|innovation|startup|pitch competition|venture|founder/i],
  ["athletics", /athletics|comets|basketball|soccer|volleyball|baseball|softball|track and field|cross country|tennis|golf/i],
];

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stripHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/** One Dallas calendar day later. Adding 24 hours would miss midnight on daylight-saving days. */
export function nextCampusDay(start: number): number {
  const parts = zonedParts(new Date(start), DEFAULT_TIME_ZONE);
  return zonedDate({ ...parts, day: parts.day + 1 }, DEFAULT_TIME_ZONE).getTime();
}

function fallbackEnd(start: number, allDay: boolean): number {
  return allDay ? nextCampusDay(start) : start + 60 * 60 * 1_000;
}

function localistInstanceEnd(instance: LocalistEventInstance): number {
  const start = Date.parse(instance.start ?? "");
  if (!Number.isFinite(start)) return Number.NEGATIVE_INFINITY;
  const parsedEnd = instance.end ? Date.parse(instance.end) : Number.NaN;
  return Number.isFinite(parsedEnd) && parsedEnd > start
    ? parsedEnd
    : fallbackEnd(start, instance.all_day === true);
}

export function classifyUtdLocalistEvent(event: LocalistEvent): string[] {
  const haystack = JSON.stringify(event);
  const ids = new Set<string>();
  const allId = CLASSIFIER_IDS.get("all");
  if (allId) ids.add(allId);
  for (const [classifier, pattern] of CLASSIFIERS) {
    if (!pattern.test(haystack)) continue;
    const id = CLASSIFIER_IDS.get(classifier);
    if (id) ids.add(id);
  }
  return [...ids];
}

export function normalizeUtdLocalistEvent(event: LocalistEvent, now = Date.now()): UtdEventCandidate | null {
  const instances = (event.event_instances ?? [])
    .map((wrapper) => wrapper.event_instance)
    .filter((instance): instance is LocalistEventInstance => Boolean(instance?.start) && Number.isFinite(Date.parse(instance?.start ?? "")))
    .sort((left, right) => Date.parse(left.start ?? "") - Date.parse(right.start ?? ""));
  const instance = instances.find((item) => localistInstanceEnd(item) >= now)
    ?? instances[instances.length - 1];
  if (!instance?.start || !event.id || !text(event.title)) return null;

  const start = new Date(instance.start);
  if (!Number.isFinite(start.getTime())) return null;
  const end = new Date(localistInstanceEnd(instance));
  const url = text(event.localist_url) || text(event.url) || `https://calendar.utdallas.edu/event/${event.id}`;
  const location = [text(event.location_name), text(event.room_number), text(event.address)].filter(Boolean).join(" · ");
  const description = stripHtml(text(event.description_text) || text(event.description)).slice(0, 600);
  const instanceId = instance.id ?? start.toISOString();

  return {
    externalId: `localist:${event.id}:${instanceId}`,
    title: text(event.title),
    start: start.toISOString(),
    end: end.toISOString(),
    allDay: instance.all_day === true,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    url,
    sourceIds: classifyUtdLocalistEvent(event),
    ingestionSource: "official",
  };
}

export function normalizeUtdLocalistResponse(value: unknown, now = Date.now()): UtdEventCandidate[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const events = (value as { events?: unknown }).events;
  if (!Array.isArray(events)) return [];
  const normalized = events
    .map((wrapper) => wrapper && typeof wrapper === "object" && !Array.isArray(wrapper)
      ? normalizeUtdLocalistEvent((wrapper as { event?: LocalistEvent }).event ?? {}, now)
      : null)
    .filter((item): item is UtdEventCandidate => Boolean(item));
  const seen = new Set<string>();
  return normalized.filter((item) => {
    if (seen.has(item.externalId)) return false;
    seen.add(item.externalId);
    return true;
  }).sort((left, right) => left.start.localeCompare(right.start));
}
