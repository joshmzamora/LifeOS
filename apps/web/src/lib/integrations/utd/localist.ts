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

function localistInstanceEnd(instance: LocalistEventInstance): number {
  const start = Date.parse(instance.start ?? "");
  if (!Number.isFinite(start)) return Number.NEGATIVE_INFINITY;
  const parsedEnd = instance.end ? Date.parse(instance.end) : Number.NaN;
  return Number.isFinite(parsedEnd) && parsedEnd > start
    ? parsedEnd
    : start + (instance.all_day === true ? 24 : 1) * 60 * 60 * 1_000;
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
  const instance = instances.find((candidate) => localistInstanceEnd(candidate) >= now) ?? instances.at(-1);
  if (!instance?.start) return null;

  const title = stripHtml(text(event.title));
  const url = text(event.localist_url) || text(event.url);
  if (!title || !url) return null;

  const startMs = Date.parse(instance.start);
  const parsedEnd = instance.end ? Date.parse(instance.end) : Number.NaN;
  const allDay = instance.all_day === true;
  const endMs = Number.isFinite(parsedEnd) && parsedEnd > startMs
    ? parsedEnd
    : startMs + (allDay ? 24 : 1) * 60 * 60 * 1_000;
  const rawId = text(event.id) || text(instance.id) || `${title}-${instance.start}`;
  const room = text(event.room_number);
  const locationName = text(event.location_name);
  const address = text(event.address);
  const location = [locationName, room, address].filter(Boolean).join(" · ");
  const description = stripHtml(text(event.description_text) || text(event.description));

  return {
    externalId: `localist:${rawId}:${instance.start}`,
    title,
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
    allDay,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    url,
    sourceIds: classifyUtdLocalistEvent(event),
    ingestionSource: "official",
  };
}

export function normalizeUtdLocalistResponse(payload: unknown, now = Date.now()): UtdEventCandidate[] {
  if (!payload || typeof payload !== "object") return [];
  const candidate = payload as { events?: Array<{ event?: LocalistEvent }> };
  if (!Array.isArray(candidate.events)) return [];
  return candidate.events
    .map((wrapper) => wrapper?.event ? normalizeUtdLocalistEvent(wrapper.event, now) : null)
    .filter((event): event is UtdEventCandidate => Boolean(event));
}
