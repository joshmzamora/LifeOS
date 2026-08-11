export interface UtdCourseBookClass {
  id: string;
  term: string | null;
  status: string | null;
  section: string;
  title: string | null;
  instructor: string | null;
  schedule: string | null;
  sourceUrl: string;
}

const COURSEBOOK_BASE = "https://coursebook.utdallas.edu";

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;|&#8211;/gi, "–")
    .replace(/&mdash;|&#8212;/gi, "—");
}

function cleanCell(value: string): string {
  return decodeHtml(value)
    .replace(/<br\s*\/?>/gi, " · ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tableRows(html: string): string[][] {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((row) => [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => cleanCell(cell[1])).filter(Boolean))
    .filter((cells) => cells.length > 0);
}

function normalizeQuery(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function courseBookSearchUrl(query: string): string {
  const normalized = normalizeQuery(query);
  return normalized ? `${COURSEBOOK_BASE}/search/now/${encodeURIComponent(normalized)}` : `${COURSEBOOK_BASE}/search`;
}

function sectionFromCells(cells: string[]): { index: number; value: string } | null {
  for (let index = 0; index < cells.length; index += 1) {
    const match = cells[index].match(/\b([A-Z]{2,5})\s*(\d{4}[A-Z]?)\.([0-9A-Z]{2,4})\b/i);
    if (match) return { index, value: `${match[1].toUpperCase()} ${match[2].toUpperCase()}.${match[3].toLowerCase()}` };
  }
  return null;
}

function looksLikeTerm(value: string): boolean {
  return /^\d{2}[FUS]$/i.test(value) || /^(fall|spring|summer)\s+20\d{2}$/i.test(value);
}

function looksLikeStatus(value: string): boolean {
  return /^(open|full|closed|cancelled|canceled)$/i.test(value);
}

function looksLikeSchedule(value: string): boolean {
  return /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(value)
    || /\b\d{1,2}:\d{2}\s*(?:am|pm)\b/i.test(value)
    || /\b(?:no meeting room|independent study|common exam|internship)\b/i.test(value);
}

export function parseCourseBookResults(html: string, query: string): UtdCourseBookClass[] {
  const sourceUrl = courseBookSearchUrl(query);
  const output: UtdCourseBookClass[] = [];

  for (const cells of tableRows(html)) {
    const section = sectionFromCells(cells);
    if (!section) continue;
    const before = cells.slice(0, section.index);
    const after = cells.slice(section.index + 1);
    const term = before.find(looksLikeTerm) ?? cells.find(looksLikeTerm) ?? null;
    const status = before.find(looksLikeStatus) ?? cells.find(looksLikeStatus) ?? null;
    const scheduleIndex = after.findIndex(looksLikeSchedule);
    const schedule = scheduleIndex >= 0 ? after[scheduleIndex] : null;
    const descriptive = after.filter((cell, index) => index !== scheduleIndex && !looksLikeStatus(cell) && !looksLikeTerm(cell));
    const title = descriptive[0] && !/^\d+[a-z0-9]*$/i.test(descriptive[0]) ? descriptive[0] : null;
    const instructor = descriptive.find((cell, index) => index > 0 && /[a-z]{2,}\s+[a-z]{2,}/i.test(cell) && !/semester credit|syllabus|class detail|more/i.test(cell)) ?? null;
    const id = `${term ?? "term"}:${section.value}`.toLowerCase().replace(/\s+/g, "-");

    output.push({ id, term, status, section: section.value, title, instructor, schedule, sourceUrl });
  }

  const seen = new Set<string>();
  return output.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}
