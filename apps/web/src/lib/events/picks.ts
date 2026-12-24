/**
 * Decides what the Events tab shows: what is worth leaving the house for, in what order. Pure, so every
 * rule here is tested in picks.test.ts. Campus calendars are mostly notices for staff and applicants; those
 * are dropped, and the few dates a student needs (last day to drop, a break) are kept apart.
 */
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";

export const KINDS = ["music", "comedy", "sports", "games", "party", "food", "outdoors", "arts", "clubs", "career", "campus", "other"] as const;
export type EventKind = (typeof KINDS)[number];
export const KIND_LABELS: Record<EventKind, string> = {
  music: "Music", comedy: "Comedy", sports: "Sports", games: "Games", party: "Party", food: "Food", outdoors: "Outside",
  arts: "Arts", clubs: "Clubs", career: "Career", campus: "Campus", other: "",
};
/** The chips above the list. Only what someone picks between; search finds every other kind. */
export const FILTERS = ["all", "free", "campus", "music", "sports"] as const;
export type EventFilter = (typeof FILTERS)[number];
export const FILTER_LABELS: Record<EventFilter, string> = { all: "All", free: "Free", campus: "Campus", music: "Music", sports: "Sports" };
/** What people type for a kind whose own events rarely say it. */
const KIND_WORDS: Partial<Record<EventKind, string>> = {
  music: "concert show gig live band", comedy: "stand-up standup comic show", sports: "game", games: "game night", party: "party", outdoors: "outside outdoors", food: "food eat", clubs: "club", career: "career jobs",
};

const DAY = 86_400_000;
const OFF_CAMPUS = new Set(["visit-plano", "downtown-dallas", "grandscape", "stars", "rangers"]);
/** UTD's calendars also list trips, and an assistant can save anything from anywhere. */
export const isOnCampus = (event: UtdEventCandidate) => event.ingestionSource !== "ai" && !event.neutralSite && !(event.miles !== undefined && event.miles > 1.5)
  && !event.sourceIds.some((source) => OFF_CAMPUS.has(source));
/** The Stars and the Rangers play one team several nights in a row, sometimes twice a day. */
const isLeagueGame = (event: UtdEventCandidate) => event.sourceIds.includes("stars") || event.sourceIds.includes("rangers");
/** Comet Calendar's ids are guesses from any word in the event; a source's own page is certain. */
const isFrom = (event: UtdEventCandidate, source: string) => event.sourceIds.includes(source) && !event.externalId.startsWith("localist:");

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" });
const hourFormat = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" });
const weekdayFormat = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" });
/** YYYY-MM-DD in Dallas, whatever the phone's own time zone. */
export const dallasDay = (time: number | string) => dayFormat.format(new Date(time));

const KIND_RULES: Array<[EventKind, RegExp]> = [
  ["comedy", /\b(comedy|comedian|stand-?up|improv)\b|mic drop/i],
  ["games", /\b(trivia|bingo|karaoke|game night|board games?|esports|gaming|putt-?putt|mahjong|escape room|smash bros|arcade)\b/i],
  ["sports", /\b(basketball|soccer|volleyball|baseball|softball|football|hockey|stars vs|rangers vs|game day|watch party|run club|5k|pickleball|intramural|tournament|yoga|climbing|ncaaf|nfl|game central)\b/i],
  ["party", /\b(party|new year'?s eve|nye|block party|bash|homecoming)\b/i],
  ["music", /\b(live music|concert|band|dj|open mic|symphony|orchestra|jazz|recital|trio|quartet|sing-?along|live set)\b/i],
  ["outdoors", /\b(farmers'? market|holiday lights|light display|ice rink|city rink|skating|festival|hike|park|bird count|garden)\b/i],
  ["career", /\b(career|internships?|recruit(?:er|ing|ment)?|employer|job fair|networking|r[eé]sum[eé])\b/i],
  ["arts", /\b(exhibit(?:ion)?|gallery|museum|theatre|theater|ballet|nutcracker|film|movie|screening|art|play|auditions?|paint(?:ing)?|workshop)\b/i],
  ["food", /\b(brunch|dinner|dining|tasting|taco|pizza|happy hour|buffet|s'?mores|macarons|food truck|cocktails?|free lunch)\b/i],
];

const SPORT = /\b(basketball|volleyball|soccer|baseball|softball|tennis|golf)\b/i;

/** Without a year or month at the end, which the date below it says; and a club's "General Meeting" says whose. */
export function titleOf(event: UtdEventCandidate): string {
  const title = event.title.replace(/\s+/g, " ").replace(/\s*(?:\|\s*(?:january|february|march|april|may|june|july|august|september|october|november|december)|[-–,]?\s*\b20\d\d)$/i, "").trim() || event.title;
  // "Comet Men's Basketball" only names the rival in its description.
  const rival = /^comets?\b/i.test(title) && SPORT.test(title) && !/\bvs\b/i.test(title) ? /\bvs\.?\s+((?:(?:St\.|[A-Z][\w&'’-]*)(?:\s(?=[A-Z]))?){1,5})/.exec(event.description?.slice(0, 200) ?? "")?.[1].trim() : undefined;
  if (rival) return `${title} vs ${rival}`;
  return event.organizer && /^(?:first |general |weekly |officer |body |club |interest )*(?:meeting|social)s?$/i.test(title) ? `${event.organizer}: ${title}` : title;
}

export function kindOf(event: UtdEventCandidate): EventKind {
  if (/\bcomedy\b/i.test(event.venue ?? "")) return "comedy";
  if (/\bexhibit(?:ion)?\b/i.test(event.title)) return "arts";
  // A title says what something is. Tags and descriptions also list what else the place offers.
  const named = KIND_RULES.find(([, rule]) => rule.test(event.title));
  if (named) return named[0];
  if (event.tags?.includes("Music & Comedy") || event.tags?.some((tag) => /live music|concert/i.test(tag))) return "music";
  if (isFrom(event, "athletics-events") || isFrom(event, "urec-events") || event.tags?.includes("Sports & Recreation")) return "sports";
  if (event.sourceIds.some((id) => id === "utd-clubs" || id === "acm-utd" || id === "student-organizations")) return "clubs";
  if (event.tags?.some((tag) => /^(sports|sports & recreation)$/i.test(tag))) return "sports";
  if (event.tags?.some((tag) => /arts|galleries/i.test(tag))) return "arts";
  if (event.tags?.some((tag) => /food|dine/i.test(tag))) return "food";
  if (event.sourceIds.includes("career-events")) return "career";
  // Something in town that no rule knows is not a campus event.
  return isOnCampus(event) ? "campus" : "other";
}

const NOTICE = /\b(canvas training|training:|turnitin|blackboard|info(?:rmation)? session|webinar|open house|mba\b|emba|master'?s degree|graduate certificate|dissertation|thesis|clery|re-?admission|orientation|f-1|immigration|driver license|human subjects|faculty|staff council|onboarding|payroll|virtual info|ifriend registration|campus tour|library tour|recreation tour|presentation for new|alumni|induction|hospitality|for new (?:graduate|international) students|cancell?ed|postponed)\b/i;
const FOR_CHILDREN = /\b(kids?|toddler|preschool|storytime|story time|santa'?s portrait|photos? with santa|paw patrol|play street|elf on the shelf|family fun day|family day!|letters to santa|squishy|children'?s|ages? [2-9]\b)/i;
/** A restaurant being open is not an event. */
const ADVERT = /\b(dining at|adds .* for the|happy hour|wild hour|brunch|specials?|reservations|taco tuesday|industry night|locals night|paint your (?:pet|home)|lettering workshop|spoon ring|christmas at|wine down|feast of|(?:course|wine) dinner)\b/i;
/** A holiday menu, which the title sells as a party. */
const HOLIDAY_MENU = /\b(prix[- ]?fixe|holiday specials?|regular menu|(?:three|four|five|3|4|5)[- ]course|a la carte|dinner menu|brunch menu)\b/i;
const HOLIDAY = /\b(new year'?s?|christmas|thanksgiving|valentine'?s|easter|mother'?s day|father'?s day)\b/i;
const isAdvert = (event: UtdEventCandidate) => ADVERT.test(event.title) || (HOLIDAY.test(event.title) && HOLIDAY_MENU.test(`${event.title} ${event.description ?? ""}`));
const ACADEMIC = /\b(last day|classes begin|classes end|final exams?|census day|registration (?:opens|begins)|university closings?|spring break|winter break|fall break|thanksgiving|grades|commencement|reading day|add\/swap|drop a class)\b/i;
const TERM_PART = /\b(1st|2nd|first|second)\s+(?:8|eight)[- ]week|\bsummer\b.*\bsession\b/i;

/** A date a student needs, not something to go to. */
export function isAcademicDate(event: UtdEventCandidate): boolean {
  const academic = isFrom(event, "academic-calendar") || (event.tags?.length === 1 && event.tags[0] === "Academic Calendar");
  return academic && ACADEMIC.test(event.title) && !TERM_PART.test(event.title) && !/re-?admission|conferral/i.test(event.title);
}

/** Notices, children's events and staff training. */
export function isForSomeoneElse(event: UtdEventCandidate): boolean {
  if (event.priority === "skip") return true;
  if (event.priority === "must_attend" || event.priority === "high_value") return false;
  const title = event.title;
  if (isFrom(event, "academic-calendar") || event.tags?.includes("Academic Calendar")) return true;
  // The Comets' away games, and those at neither team's home.
  if (isFrom(event, "athletics-events") && (event.neutralSite || /\sat\s/i.test(title))) return true;
  if (NOTICE.test(title) || FOR_CHILDREN.test(title)) return true;
  const about = event.description ?? "";
  if (/\b(?:photos?|pictures?|movie|breakfast) with santa\b/i.test(about) || (isOnCampus(event) && /\b(?:virtual event|held virtually)\b/i.test(about))) return true;
  const audiences = event.tags?.filter((tag) => /students$|^faculty|^alumni$|^general public$/i.test(tag)) ?? [];
  return isOnCampus(event) && audiences.length > 0 && !audiences.some((tag) => /undergraduate|general public/i.test(tag));
}

/** The lowest price in dollars; 0 for free; nothing when the source doesn't say. */
export function priceOf(event: UtdEventCandidate): number | undefined {
  // "Free" on a happy hour only means there is no ticket.
  if (isAdvert(event)) return undefined;
  const cost = event.cost ?? "";
  if (/\bfree for (?:utd|ut dallas|students|comets?)\b/i.test(cost)) return 0;
  // Fees and other people's prices aren't what a student pays. Some lists write the price first, some last.
  const prices = cost.replace(/(?:\+|\bplus\b|\band\b)\s*\$\s?\d+(?:\.\d+)?(?=[^$;,|]*\bfees?\b)|\+\s*\$\s?\d+(?:\.\d+)?/gi, "").split(/[;,|]/)
    .flatMap((part) => part.trimStart().startsWith("$") ? part.split(/(?=\$)/) : part.match(/[^$]*\$\s?\d+(?:\.\d+)?/g) ?? [])
    .filter((part) => !/\b(?:child(?:ren)?|kids?|youth|toddlers?|seniors?|military|under \d+)\b/i.test(part))
    .flatMap((part) => [...part.matchAll(/\$\s?(\d+(?:\.\d+)?)/g)].map((match) => Number(match[1]))).filter((price) => price > 0);
  if (prices.length) return Math.min(...prices);
  if (event.free || /\bfree\b|no cover/i.test(event.cost ?? "")) return 0;
  return undefined;
}

export function priceLabel(event: UtdEventCandidate): string | null {
  const price = priceOf(event);
  if (price === undefined) return null;
  return price === 0 ? "Free" : `From $${Math.round(price)}`;
}

const FREE_FOOD = /\bfree (?:food|pizza|lunch|dinner|breakfast|snacks?|tacos?|coffee|donuts?|boba)/i;
const FOOD_SERVED = /(?:food|lunch|dinner|pizza|refreshments) (?:will be |is )?(?:provided|served)/i;
/** "Gluten-free food" says nothing about the price. */
const WITHOUT = /\b(?:\w+[-\u2010\u2011]|(?:gluten|dairy|nut|sugar) )free\s+/gi;

export function hasFreeFood(event: UtdEventCandidate): boolean {
  const text = `${event.title} ${event.description?.slice(0, 400) ?? ""}`.replace(WITHOUT, "");
  // "Dinner served" at a paid event or a restaurant is what the money is for.
  return FREE_FOOD.test(text) || (FOOD_SERVED.test(text) && !isAdvert(event) && !((priceOf(event) ?? 0) > 0));
}

const KIND_POINTS: Record<EventKind, number> = {
  music: 16, comedy: 18, sports: 15, games: 17, party: 16, outdoors: 14, clubs: 12, food: 6, arts: 7, career: 6, campus: 5, other: 0,
};

/** Open for weeks: an exhibition, or a term-long listing. */
export function isRunning(event: UtdEventCandidate): boolean {
  const length = Date.parse(event.end) - Date.parse(event.start);
  if (length > 7 * DAY) return true;
  return event.allDay && Boolean(event.lastDay) && Date.parse(event.lastDay!) - Date.parse(event.start) > 7 * DAY;
}

export function pickScore(event: UtdEventCandidate): number {
  const kind = kindOf(event);
  let score = KIND_POINTS[kind];
  const price = priceOf(event);
  if (price === 0) score += 10;
  // A big show can be worth it; a $146 tea can't.
  else if (price !== undefined) score += price > 60 ? ["music", "sports", "comedy"].includes(kind) ? -12 : -40 : price > 30 ? -8 : 0;
  if (hasFreeFood(event)) score += 14;
  if (event.image) score += 4;
  if (isOnCampus(event)) score += 6;
  else if (event.miles !== undefined) score += event.miles <= 12 ? 4 : event.miles > 25 ? -6 : 0;
  // Something that comes back next week can wait; a one-off can't.
  if (event.lastDay) score -= 5;
  if (isLeagueGame(event)) score += 6;
  if (isAdvert(event)) score -= 24;
  const [hour, weekday] = [Number(hourFormat.format(new Date(event.start))), weekdayFormat.format(new Date(event.start))];
  if (event.allDay) score -= 6;
  else if (hour >= 17 || weekday === "Sat" || weekday === "Sun") score += 5;
  if (event.priority === "must_attend") score += 30;
  if (event.priority === "high_value") score += 16;
  return score;
}

/** Best first, but never five in a row from one place or of one kind. */
export function bestFirst(events: UtdEventCandidate[], limit = Infinity): UtdEventCandidate[] {
  const left = events.map((event) => ({ event, kind: kindOf(event), place: event.venue ?? event.organizer ?? event.externalId, score: pickScore(event) }));
  const [kinds, places] = [new Map<string, number>(), new Map<string, number>()];
  const picked: UtdEventCandidate[] = [];
  while (left.length && picked.length < limit) {
    let best = 0;
    const worth = (item: (typeof left)[number]) => item.score - 5 * (kinds.get(item.kind) ?? 0) - 9 * (places.get(item.place) ?? 0);
    for (let index = 1; index < left.length; index += 1) if (worth(left[index]) > worth(left[best])) best = index;
    const [{ event, kind, place }] = left.splice(best, 1);
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    places.set(place, (places.get(place) ?? 0) + 1);
    picked.push(event);
  }
  return picked;
}

export function matchesFilter(event: UtdEventCandidate, filter: EventFilter): boolean {
  if (filter === "all") return true;
  if (filter === "free") return priceOf(event) === 0 || hasFreeFood(event);
  if (filter === "campus") return isOnCampus(event);
  if (filter === "music") return ["music", "party"].includes(kindOf(event));
  return kindOf(event) === filter;
}

/** The Comets' own page and Comet Calendar list the same games. Comet Calendar's card has the photo, the price
 * and the place, and one card can stand for the women's and the men's game, so that one stays. */
function withoutDoubles(events: UtdEventCandidate[]): UtdEventCandidate[] {
  const game = (event: UtdEventCandidate) => `${SPORT.exec(event.title)?.[1].toLowerCase()}|${dallasDay(event.start)}`;
  const listed = new Set(events.filter((event) => event.externalId.startsWith("localist:") && /^comets?\b/i.test(event.title) && SPORT.test(event.title)).map(game));
  return events.filter((event) => !(isFrom(event, "athletics-events") && SPORT.test(event.title) && listed.has(game(event))));
}

const normalized = (title: string) => title.toLowerCase().replace(/\b20\d\d\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** The same thing on another night. Calendars give each night its own id, so an id can't say so. */
export const seriesOf = (event: UtdEventCandidate) => `${normalized(event.title)}|${normalized(event.venue ?? event.organizer ?? "")}`.slice(0, 240);

/** seriesOf without the part after a dash: "Sleeping Beauty – Matinee" is the same show, but on campus a dash also
 * tells two meetings of one club apart. "Not for me" saves this; phones also hold older keys with that part. */
export const showOf = (event: UtdEventCandidate) => isOnCampus(event) ? seriesOf(event) : seriesOf({ ...event, title: event.title.replace(/\s+[-–—]\s.*$/, "") });

/** An id the suite accepts for a plan. */
export const planId = (event: UtdEventCandidate) => event.externalId.replace(/[\s<>"']+/g, "-").slice(0, 200);

export interface EventSections {
  /** The one big card. */
  top: UtdEventCandidate | null;
  /** Still to come today, best first. */
  today: UtdEventCandidate[];
  /** Friday evening to Sunday, best first. */
  weekend: UtdEventCandidate[];
  /** By day, each day best first. */
  later: Array<{ day: string; events: UtdEventCandidate[] }>;
  running: UtdEventCandidate[];
  dates: UtdEventCandidate[];
  /** Everything there is, and how many of those are left out until someone asks for all of them. */
  count: number;
  more: number;
}

interface SectionOptions {
  now: number;
  filter?: EventFilter;
  query?: string;
  /** Shows someone doesn't want to see (showOf, or seriesOf from before). */
  hidden?: ReadonlySet<string>;
  /** Plans already shown under "You're going" (planId). */
  going?: ReadonlySet<string>;
  /** Without the limits of a first look. A filter or a search is one already. */
  all?: boolean;
}

/** Days ahead, today first, that the list covers. */
const HORIZON = 21;
/** A first look: enough to pick from, not a listing. */
const LOOK = { today: 5, weekend: 8, days: 14, day: 2, bigNight: 4, perPlace: 2, score: 12 };

/** The best few, with no more than one from a place. */
function shortest(events: UtdEventCandidate[], limit: number, places: Map<string, number>): UtdEventCandidate[] {
  const [today, picked] = [new Set<string>(), [] as UtdEventCandidate[]];
  for (const event of events) {
    if (picked.length === limit) break;
    if (pickScore(event) < LOOK.score) continue;
    const place = normalized(event.venue ?? event.organizer ?? event.externalId);
    if (today.has(place) || (places.get(place) ?? 0) >= LOOK.perPlace) continue;
    today.add(place);
    places.set(place, (places.get(place) ?? 0) + 1);
    picked.push(event);
  }
  return picked;
}

/** `count` days after a YYYY-MM-DD. Not 24-hour steps: two days a year have 23 or 25. */
export const daysAfter = (day: string, count: number) => new Date(Date.parse(`${day}T12:00:00Z`) + count * DAY).toISOString().slice(0, 10);

/** The Friday, Saturday and Sunday that are still ahead (or happening). */
export function weekendDays(now: number): string[] {
  const days = Array.from({ length: 7 }, (_, index) => daysAfter(dallasDay(now), index)).map((day) => ({ day, name: weekdayFormat.format(new Date(`${day}T18:00:00Z`)) }));
  const end = days.findIndex(({ name }) => name === "Sun");
  return days.slice(0, end + 1).filter(({ name }) => ["Fri", "Sat", "Sun"].includes(name)).map(({ day }) => day);
}

export function buildSections(events: UtdEventCandidate[], { now, filter = "all", query = "", hidden, going, all = false }: SectionOptions): EventSections {
  const today = dallasDay(now);
  const last = daysAfter(today, HORIZON);
  // Keyboards and calendars each pick their own apostrophe.
  const plain = (text: string) => text.toLowerCase().replace(/[‘’ʼ]/g, "'");
  const words = plain(query).split(/\s+/).filter(Boolean);
  const matches = (event: UtdEventCandidate) => {
    const text = plain(`${event.title} ${event.location ?? ""} ${event.organizer ?? ""} ${(event.tags ?? []).join(" ")} ${KIND_LABELS[kindOf(event)]} ${KIND_WORDS[kindOf(event)] ?? ""}`);
    return words.every((word) => text.includes(word));
  };
  const hiddenShows = new Set(hidden?.size ? events.filter((event) => hidden.has(seriesOf(event))).map(showOf) : []);
  const isHidden = (event: UtdEventCandidate) => hidden?.has(seriesOf(event)) || hidden?.has(showOf(event)) || hiddenShows.has(showOf(event));
  /** What is already in the list, with its hosts. */
  const seen = new Map<string, Set<string>>();
  const upcoming = withoutDoubles(events).sort((left, right) => left.start.localeCompare(right.start)).filter((event) => {
    if (!(Date.parse(event.end) > now) || isHidden(event)) return false;
    const day = dallasDay(event.start);
    if (day > last || (words.length > 0 && !matches(event))) return false;
    // Something nightly or weekly is one event here: the next one. Home games share a title and are not.
    // On campus two clubs can each have a General Meeting on one day; a copy that names no host is one of theirs.
    const campus = isOnCampus(event);
    const key = isLeagueGame(event) ? event.externalId : campus ? `${normalized(event.title)}|${day}` : showOf(event);
    const [host, hosts] = [campus ? normalized(event.organizer ?? "") : "", seen.get(key) ?? new Set<string>()];
    if (hosts.has(host) || hosts.has("") || (!host && hosts.size > 0)) return false;
    seen.set(key, hosts.add(host));
    return !going?.has(planId(event));
  });
  // They are no kind of outing, so a chip leaves them out unless it is about campus.
  const dates = words.length || filter === "all" || filter === "campus" ? upcoming.filter(isAcademicDate).slice(0, 4) : [];
  // Searching finds adverts and children's events too; browsing doesn't bring them up.
  const wanted = upcoming.filter((event) => !isAcademicDate(event) && (words.length > 0 || !isForSomeoneElse(event)) && matchesFilter(event, filter));
  const running = wanted.filter((event) => isRunning(event) && (isOnCampus(event) || words.length > 0 || pickScore(event) > 5)).slice(0, 6);
  const things = wanted.filter((event) => !isRunning(event) && (words.length > 0 || pickScore(event) > 4));
  const dayOf = (event: UtdEventCandidate) => { const day = dallasDay(event.start); return day < today ? today : day; };
  const weekend = weekendDays(now);
  const isWeekend = (event: UtdEventCandidate) => {
    const day = dayOf(event);
    return day !== today && weekend.includes(day) && (weekdayFormat.format(new Date(event.start)) !== "Fri" || Number(hourFormat.format(new Date(event.start))) >= 16);
  };
  let forToday = bestFirst(things.filter((event) => dayOf(event) === today));
  let forWeekend = bestFirst(things.filter(isWeekend));
  const rest = things.filter((event) => dayOf(event) !== today && !isWeekend(event));
  // Lead with today when it has something good, else with the best thing coming.
  const lead = forToday.find((event) => pickScore(event) >= 20) ?? bestFirst(things, 1)[0] ?? null;
  forToday = forToday.filter((event) => event !== lead);
  forWeekend = forWeekend.filter((event) => event !== lead);
  const days = [...new Set(rest.map(dayOf))].sort();
  const later = days.map((day) => ({ day, events: bestFirst(rest.filter((event) => event !== lead && dayOf(event) === day)) })).filter(({ events: list }) => list.length);
  const whole = { top: lead, today: forToday, weekend: forWeekend, later, running, dates, count: things.length, more: 0 };
  if (all || filter !== "all" || words.length) return whole;

  const places = new Map<string, number>(lead ? [[normalized(lead.venue ?? lead.organizer ?? lead.externalId), 1]] : []);
  const until = daysAfter(today, LOOK.days);
  const isBigNight = (day: string) => day.endsWith("-12-31") || ["Fri", "Sat"].includes(weekdayFormat.format(new Date(`${day}T18:00:00Z`)));
  const look = {
    ...whole,
    today: shortest(forToday, LOOK.today, places),
    weekend: shortest(forWeekend, LOOK.weekend, places),
    later: later.filter(({ day }) => day <= until).map(({ day, events: list }) => ({ day, events: shortest(list, isBigNight(day) ? LOOK.bigNight : LOOK.day, places) })).filter(({ events: list }) => list.length),
    running: [],
    dates: dates.slice(0, 2),
  };
  const shown = (lead ? 1 : 0) + look.today.length + look.weekend.length + look.later.reduce((sum, { events: list }) => sum + list.length, 0);
  return { ...look, more: things.length - shown + running.length };
}
