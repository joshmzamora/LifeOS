import type { CoordinatorPendingClarification } from "./types";
import * as base from "./browser-command-interpreter-base";

export { continueCoordinatorUnderstanding, resolveCoordinatorUnderstanding } from "./browser-command-interpreter-base";

const MONTHS: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const MONTH_PATTERN = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const CLOCK_PATTERN = "\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)";

function startOfLocalDay(value: Date): Date {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function validLocalDate(year: number, month: number, day: number): Date | undefined {
  const value = new Date(year, month, day);
  if (value.getFullYear() !== year || value.getMonth() !== month || value.getDate() !== day) return undefined;
  return value;
}

function futureMonthDate(month: number, day: number, now: Date, explicitYear?: number): Date | undefined {
  if (explicitYear) return validLocalDate(explicitYear, month, day);
  const thisYear = validLocalDate(now.getFullYear(), month, day);
  if (thisYear && startOfLocalDay(thisYear).getTime() >= startOfLocalDay(now).getTime()) return thisYear;
  return validLocalDate(now.getFullYear() + 1, month, day);
}

function explicitMonthDate(text: string, now: Date): { date: Date; match: string } | undefined {
  const monthFirst = new RegExp(`\\b(${MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, "i").exec(text);
  if (monthFirst) {
    const month = MONTHS[monthFirst[1].toLowerCase()];
    const date = futureMonthDate(month, Number(monthFirst[2]), now, monthFirst[3] ? Number(monthFirst[3]) : undefined);
    if (date) return { date, match: monthFirst[0] };
  }

  const numeric = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/.exec(text);
  if (numeric) {
    let year = numeric[3] ? Number(numeric[3]) : undefined;
    if (year !== undefined && year < 100) year += 2000;
    const date = futureMonthDate(Number(numeric[1]) - 1, Number(numeric[2]), now, year);
    if (date) return { date, match: numeric[0] };
  }
  return undefined;
}

function trailingDayAfterClock(text: string, now: Date): { date: Date; match: string } | undefined {
  const match = new RegExp(`(?:${CLOCK_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*$`, "i").exec(text.trim());
  if (!match) return undefined;
  const day = Number(match[1]);
  if (day < 1 || day > 31) return undefined;

  const current = validLocalDate(now.getFullYear(), now.getMonth(), day);
  if (current && startOfLocalDay(current).getTime() >= startOfLocalDay(now).getTime()) return { date: current, match: match[1] };
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const next = validLocalDate(nextMonth.getFullYear(), nextMonth.getMonth(), day);
  return next ? { date: next, match: match[1] } : undefined;
}

function relativeDatePhrase(date: Date, now: Date): string {
  const delta = Math.round((startOfLocalDay(date).getTime() - startOfLocalDay(now).getTime()) / 86_400_000);
  if (delta === 0) return "today";
  if (delta === 1) return "tomorrow";
  return `in ${delta} days`;
}

function normalizeEventDateText(text: string, now: Date): { text: string; changed: boolean } {
  const explicit = explicitMonthDate(text, now);
  if (explicit) {
    return { text: text.replace(explicit.match, relativeDatePhrase(explicit.date, now)), changed: true };
  }
  const trailing = trailingDayAfterClock(text, now);
  if (!trailing) return { text, changed: false };
  return {
    text: text.replace(new RegExp(`\\s+${trailing.match}(?:st|nd|rd|th)?\\s*$`, "i"), ` ${relativeDatePhrase(trailing.date, now)}`),
    changed: true,
  };
}

function titleCase(value: string): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (!clean || clean !== clean.toLowerCase()) return clean;
  const small = new Set(["a", "an", "and", "at", "for", "in", "of", "on", "or", "the", "to"]);
  return clean.split(" ").map((word, index) => index > 0 && small.has(word)
    ? word
    : `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`).join(" ");
}

function cleanEventTitle(text: string): string | undefined {
  let value = text
    .replace(/^(?:please\s+)?(?:add|schedule|put)\s+(?:(?:an?|the)\s+)?(?:event\s+)?/i, "")
    .replace(new RegExp(`\\b(?:${MONTH_PATTERN})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?\\b`, "gi"), " ")
    .replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, " ")
    .replace(new RegExp(`\\b(?:at\\s+)?${CLOCK_PATTERN}\\b`, "gi"), " ")
    .replace(/\b(?:on\s+)?(?:(?:this|next)\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?:\s+\d{1,2}(?:st|nd|rd|th)?)?\b/gi, " ")
    .replace(/\b(?:today|tomorrow|tonight)\b/gi, " ")
    .replace(/\bin\s+\d+\s+days?\b/gi, " ")
    .replace(/\bfor\s+(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight)\s*(?:hours?|hrs?|minutes?|mins?)\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/\b(?:on|at)\s*$/i, "")
    .trim();

  if (new RegExp(`${CLOCK_PATTERN}\\s+\\d{1,2}(?:st|nd|rd|th)?\\s*$`, "i").test(text.trim())) {
    value = value.replace(/\s*\b\d{1,2}(?:st|nd|rd|th)?\s*$/i, "").trim();
  }
  return value ? titleCase(value) : undefined;
}

function titleCorrection(text: string): string | undefined {
  const called = /\bit(?:'|’)?s\s+(?:called|named)\s+(.+?)(?=\s+(?:not|instead of)\b|[,.;!?]|$)/i.exec(text)
    ?? /\bit\s+is\s+(?:called|named)\s+(.+?)(?=\s+(?:not|instead of)\b|[,.;!?]|$)/i.exec(text)
    ?? /\b(?:title|name)\s+(?:is|should be)\s+(.+?)(?=\s+(?:not|instead of)\b|[,.;!?]|$)/i.exec(text);
  return called?.[1]?.trim() ? titleCase(called[1].trim()) : undefined;
}

function correctedPending(
  pending: CoordinatorPendingClarification | undefined,
  text: string,
): CoordinatorPendingClarification | undefined {
  if (!pending || pending.understanding.kind !== "create_event") return pending;
  const correction = titleCorrection(text);
  if (!correction) return pending;
  return {
    ...pending,
    understanding: {
      ...pending.understanding,
      title: correction,
    },
  };
}

export function deterministicUnderstanding(text: string, now = new Date()) {
  const normalized = normalizeEventDateText(text, now);
  const understanding = base.deterministicUnderstanding(normalized.text, now);
  if (understanding.kind !== "create_event") return understanding;
  const title = cleanEventTitle(text);
  return title ? { ...understanding, title } : understanding;
}

export async function interpretCoordinatorInput(
  options: Parameters<typeof base.interpretCoordinatorInput>[0],
): Promise<Awaited<ReturnType<typeof base.interpretCoordinatorInput>>> {
  const now = options.now ?? new Date();
  const normalized = normalizeEventDateText(options.text, now);
  const pending = correctedPending(options.pending, options.text);
  const correction = titleCorrection(options.text);

  // For ordinary inputs, preserve the established model-aware coordinator path.
  if (!normalized.changed && !correction) return base.interpretCoordinatorInput(options);

  const cumulativeText = pending
    ? [pending.originalText, normalized.text].filter(Boolean).join(" ")
    : normalized.text;
  const understanding = pending
    ? base.continueCoordinatorUnderstanding(pending.understanding, normalized.text, now, pending.originalText)
    : deterministicUnderstanding(options.text, now);

  return base.resolveCoordinatorUnderstanding(
    understanding,
    cumulativeText,
    options.snapshot,
    options.preferences,
    now,
    "deterministic date-aware",
    {
      conversationId: pending?.conversationId ?? options.conversationId,
      originalText: cumulativeText,
      referencedWorkSessionId: options.referencedWorkSessionId,
    },
  );
}
