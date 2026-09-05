import type { UtdEventCandidate } from "./localist";

const CLUBS_EVENTS_URL = "https://clubs.utdnebula.com/api/trpc/event.findByFilters";
const CLUBS_PUBLIC_URL = "https://clubs.utdnebula.com/events";

type UnknownRecord = Record<string, unknown>;

interface NebulaClub {
  name?: unknown;
}

interface NebulaEvent {
  id?: unknown;
  name?: unknown;
  description?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  location?: unknown;
  club?: NebulaClub | null;
}

function record(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function unwrapTrpcPayload(value: unknown): unknown {
  const first = Array.isArray(value) ? value[0] : value;
  const root = record(first);
  const result = record(root?.result);
  const data = record(result?.data);
  const json = data?.json ?? data;
  const jsonRecord = record(json);
  return jsonRecord?.data ?? json;
}

export function normalizeUtdClubsResponse(value: unknown, now = Date.now(), cutoff = Number.POSITIVE_INFINITY): UtdEventCandidate[] {
  const payload = unwrapTrpcPayload(value);
  const payloadRecord = record(payload);
  const rawEvents = Array.isArray(payloadRecord?.data)
    ? payloadRecord.data
    : Array.isArray(payload)
      ? payload
      : [];

  const normalized = rawEvents.flatMap((raw): UtdEventCandidate[] => {
    const event = record(raw) as NebulaEvent | null;
    if (!event) return [];
    const id = text(event.id);
    const title = text(event.name);
    const startMs = Date.parse(text(event.startTime));
    const endMs = Date.parse(text(event.endTime));
    if (!id || !title || !Number.isFinite(startMs) || startMs > cutoff) return [];
    const resolvedEnd = Number.isFinite(endMs) && endMs > startMs ? endMs : startMs + 60 * 60 * 1_000;
    if (resolvedEnd < now) return [];

    const clubName = text(event.club?.name);
    const description = text(event.description);
    const location = text(event.location);
    const details = [clubName ? `Hosted by ${clubName}` : "", description].filter(Boolean).join(" · ").slice(0, 600);

    return [{
      externalId: `utd-clubs:${id}`,
      title,
      start: new Date(startMs).toISOString(),
      end: new Date(resolvedEnd).toISOString(),
      allDay: false,
      ...(location ? { location } : {}),
      ...(details ? { description: details } : {}),
      url: `${CLUBS_PUBLIC_URL}/${encodeURIComponent(id)}`,
      sourceIds: ["utd-clubs", "student-organizations"],
    }];
  });

  const seen = new Set<string>();
  return normalized
    .filter((event) => {
      if (seen.has(event.externalId)) return false;
      seen.add(event.externalId);
      return true;
    })
    .sort((left, right) => left.start.localeCompare(right.start));
}

export function buildUtdClubsRequestUrl(size = 100): string {
  const input = {
    0: {
      json: {
        filters: {
          sort: "upcoming",
          page: 1,
          size: Math.max(1, Math.min(100, Math.round(size))),
          clubs: "all",
          hideRegistered: false,
          past: false,
          tags: [],
          location: [],
          locationExclude: [],
        },
      },
    },
  };
  const url = new URL(CLUBS_EVENTS_URL);
  url.searchParams.set("batch", "1");
  url.searchParams.set("input", JSON.stringify(input));
  return url.toString();
}
