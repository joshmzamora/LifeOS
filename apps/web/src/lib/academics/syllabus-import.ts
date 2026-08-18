import type { SyllabusMilestone } from "./academic-record";

export type SyllabusImportKind = SyllabusMilestone["kind"];

export interface SyllabusImportOptions {
  courseId: string;
  defaultYear?: number;
  sourceLabel?: string;
  sourceUrl?: string;
}

export interface SyllabusDateCandidate {
  id: string;
  courseId: string;
  title: string;
  kind: SyllabusImportKind;
  date: string;
  time?: string;
  confidence: number;
  sourceLine: string;
  sourceLineNumber: number;
  sourceLabel?: string;
  sourceUrl?: string;
}

export interface SyllabusSectionHints {
  sectionCode?: string;
  professor?: string;
  location?: string;
}

export interface SyllabusImportReview {
  candidates: SyllabusDateCandidate[];
  section: SyllabusSectionHints;
  warnings: string[];
}

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const MONTH_NAME_PATTERN = /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i;
const NUMERIC_DATE_PATTERN = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/;
const ISO_DATE_PATTERN = /\b(\d{4})-(\d{2})-(\d{2})\b/;
const TWELVE_HOUR_TIME_PATTERN = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i;
const TWENTY_FOUR_HOUR_TIME_PATTERN = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function validDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function normalizedYear(raw: string | undefined, fallback: number | undefined): number | null {
  if (!raw) return fallback ?? null;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) return null;
  return parsed < 100 ? 2000 + parsed : parsed;
}

function extractDate(line: string, defaultYear?: number): { date: string; matched: string } | null {
  const iso = ISO_DATE_PATTERN.exec(line);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (!validDate(year, month, day)) return null;
    return { date: `${year}-${pad(month)}-${pad(day)}`, matched: iso[0] };
  }

  const named = MONTH_NAME_PATTERN.exec(line);
  if (named) {
    const month = MONTHS[named[1].toLowerCase().replace(".", "")];
    const day = Number(named[2]);
    const year = normalizedYear(named[3], defaultYear);
    if (!month || year === null || !validDate(year, month, day)) return null;
    return { date: `${year}-${pad(month)}-${pad(day)}`, matched: named[0] };
  }

  const numeric = NUMERIC_DATE_PATTERN.exec(line);
  if (numeric) {
    const month = Number(numeric[1]);
    const day = Number(numeric[2]);
    const year = normalizedYear(numeric[3], defaultYear);
    if (year === null || !validDate(year, month, day)) return null;
    return { date: `${year}-${pad(month)}-${pad(day)}`, matched: numeric[0] };
  }

  return null;
}

function extractTime(line: string): string | undefined {
  const twelveHour = TWELVE_HOUR_TIME_PATTERN.exec(line);
  if (twelveHour) {
    let hour = Number(twelveHour[1]);
    const minute = Number(twelveHour[2] ?? "0");
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return undefined;
    const period = twelveHour[3].toLowerCase().startsWith("p") ? "pm" : "am";
    if (period === "am" && hour === 12) hour = 0;
    if (period === "pm" && hour !== 12) hour += 12;
    return `${pad(hour)}:${pad(minute)}`;
  }

  const twentyFourHour = TWENTY_FOUR_HOUR_TIME_PATTERN.exec(line);
  if (!twentyFourHour) return undefined;
  return `${pad(Number(twentyFourHour[1]))}:${pad(Number(twentyFourHour[2]))}`;
}

function classify(line: string): SyllabusImportKind {
  const normalized = line.toLowerCase();
  if (/\b(final|midterm|exam|test)\b/.test(normalized)) return "exam";
  if (/\b(project|presentation|capstone)\b/.test(normalized)) return "project";
  if (/\blab(?:oratory)?\b/.test(normalized)) return "lab";
  if (/\b(reading|chapter|read)\b/.test(normalized)) return "reading";
  if (/\b(homework|assignment|quiz|problem\s*set|worksheet|paper|essay)\b/.test(normalized)) return "assignment";
  return "other";
}

function cleanTitle(line: string, dateMatch: string): string {
  let title = line
    .replace(dateMatch, " ")
    .replace(TWELVE_HOUR_TIME_PATTERN, " ")
    .replace(TWENTY_FOUR_HOUR_TIME_PATTERN, " ")
    .replace(/\b(?:due|on|at)\b\s*[:\-]?/gi, " ")
    .replace(/^[\s:|–—-]+|[\s:|–—-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!title) title = "Syllabus item";
  return title.slice(0, 140);
}

function stableId(lineNumber: number, date: string, kind: SyllabusImportKind, title: string): string {
  const input = `${lineNumber}|${date}|${kind}|${title.toLowerCase()}`;
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `syllabus-${lineNumber}-${(hash >>> 0).toString(36)}`;
}

function confidenceFor(kind: SyllabusImportKind, time: string | undefined): number {
  if (kind === "other") return time ? 0.72 : 0.64;
  return time ? 0.98 : 0.92;
}

function fieldHint(lines: string[], patterns: RegExp[]): string | undefined {
  for (const line of lines) {
    for (const pattern of patterns) {
      const match = pattern.exec(line);
      if (match?.[1]?.trim()) return match[1].trim().slice(0, 120);
    }
  }
  return undefined;
}

function sectionHints(lines: string[]): SyllabusSectionHints {
  return {
    sectionCode: fieldHint(lines, [
      /\bsection(?:\s*(?:number|no\.?|#))?\s*[:\-]\s*([^|;,]+)/i,
      /\b(?:course\s*)?section\s+([A-Za-z0-9.-]{1,30})\b/i,
    ]),
    professor: fieldHint(lines, [
      /\b(?:professor|instructor|faculty)\s*[:\-]\s*([^|;,]+)/i,
    ]),
    location: fieldHint(lines, [
      /\b(?:location|classroom|room)\s*[:\-]\s*([^|;,]+)/i,
    ]),
  };
}

function looksDateLike(line: string): boolean {
  return /\b\d{1,2}\/\d{1,2}\b/.test(line)
    || /\b\d{4}-\d{2}-\d{2}\b/.test(line)
    || MONTH_NAME_PATTERN.test(line);
}

function hasExplicitYear(line: string): boolean {
  if (ISO_DATE_PATTERN.test(line)) return true;
  const named = MONTH_NAME_PATTERN.exec(line);
  if (named?.[3]) return true;
  const numeric = NUMERIC_DATE_PATTERN.exec(line);
  return Boolean(numeric?.[3]);
}

export function parseSyllabusText(text: string, options: SyllabusImportOptions): SyllabusImportReview {
  const rawLines = text.split(/\r?\n/);
  const lines = rawLines.map((line) => line.trim()).filter(Boolean);
  const candidates: SyllabusDateCandidate[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();

  rawLines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) return;
    const extracted = extractDate(line, options.defaultYear);
    if (!extracted) {
      if (looksDateLike(line)) {
        const missingYear = options.defaultYear === undefined && !hasExplicitYear(line);
        warnings.push(`Line ${index + 1}: date could not be resolved${missingYear ? " without a year" : ""}.`);
      }
      return;
    }

    const kind = classify(line);
    const time = extractTime(line);
    const title = cleanTitle(line, extracted.matched);
    const dedupeKey = `${extracted.date}|${time ?? ""}|${kind}|${title.toLowerCase()}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    candidates.push({
      id: stableId(index + 1, extracted.date, kind, title),
      courseId: options.courseId,
      title,
      kind,
      date: extracted.date,
      ...(time ? { time } : {}),
      confidence: confidenceFor(kind, time),
      sourceLine: line,
      sourceLineNumber: index + 1,
      ...(options.sourceLabel ? { sourceLabel: options.sourceLabel } : {}),
      ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
    });
  });

  return {
    candidates: candidates.sort((a, b) => a.date.localeCompare(b.date)
      || (a.time ?? "").localeCompare(b.time ?? "")
      || a.sourceLineNumber - b.sourceLineNumber),
    section: sectionHints(lines),
    warnings: [...new Set(warnings)],
  };
}

export function approvedSyllabusCandidates(
  review: SyllabusImportReview,
  approvedIds: Iterable<string>,
): SyllabusDateCandidate[] {
  const approved = new Set(approvedIds);
  return review.candidates.filter((candidate) => approved.has(candidate.id));
}