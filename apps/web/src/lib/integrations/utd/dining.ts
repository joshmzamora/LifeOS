export interface UtdDiningLocation {
  area: string;
  venue: string;
  hours: string;
  closingSoon: boolean;
  boost: boolean;
  deliveryRobot: boolean;
}

function decodeHtml(value: string): string {
  return value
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

function looksLikeTime(value: string): boolean {
  return /\b\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?)\b/i.test(value) || /\bclosed\b/i.test(value);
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
      closingSoon: /closing soon/i.test(joined),
      boost: /boost mobile/i.test(joined),
      deliveryRobot: /delivery robot/i.test(joined),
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
