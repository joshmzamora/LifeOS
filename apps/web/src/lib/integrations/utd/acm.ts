import type { UtdEventCandidate } from "./localist";

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function normalizeAcmUtdEvents(
  value: unknown,
  now = Date.now(),
  cutoff = now + 120 * 24 * 60 * 60 * 1_000,
): UtdEventCandidate[] {
  const root = record(value);
  const events = Array.isArray(root?.events) ? root.events : [];
  const normalized = events.flatMap((raw): UtdEventCandidate[] => {
    const item = record(raw);
    if (!item) return [];
    const id = text(item.id);
    const title = text(item.title);
    const startMs = Date.parse(text(item.start));
    if (!id || !title || !Number.isFinite(startMs) || startMs > cutoff) return [];
    // ACM publishes no end time, so every meeting counts as one hour.
    const endMs = startMs + 60 * 60 * 1_000;
    if (endMs < now) return [];
    const location = text(item.location);
    const description = text(item.description).slice(0, 600);

    return [{
      externalId: `acm-utd:${id}`,
      title,
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      allDay: false,
      ...(location ? { location } : {}),
      ...(description ? { description } : {}),
      organizer: "ACM UTD",
      url: "https://acmutd.co/events",
      sourceIds: ["acm-utd", "ecs-events", "student-organizations"],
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
