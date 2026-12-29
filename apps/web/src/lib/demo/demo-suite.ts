/** The demo's roommates and what they did. Invented people, the app's own chores and rules. */
import { bestFirst, planId, titleOf } from "@/lib/events/picks";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { PROFILES } from "@/lib/hooks/use-mobile-profiles-surface";
import { parsePlan, type SuiteSnapshot, type XpEvent } from "@/lib/storage/shared-suite";
import { CHORE_PROFILES } from "@/lib/todos/chore-model";
import { FISH_GOAL, HOOP_GOAL } from "@/lib/suite/orca";
import { SUITE_EPOCH_MONDAY, SUITE_PEOPLE, SUITE_PERSON_LABELS, WEEKLY_TEMPLATES, addWeekKey, generateInstances, mondayKeyOf, suitePeriodWindow, type SuitePersonId } from "@/lib/suite/suite-model";

/** Who is holding the demo. The app's three places stay; only the names on them change. */
export const VISITOR: SuitePersonId = "josh";
const HOUSEMATE: SuitePersonId = "joel";
const OTHER: SuitePersonId = "arav";
const NAMES: Record<SuitePersonId, string> = { [VISITOR]: "Sam", [HOUSEMATE]: "Kai", [OTHER]: "Leo" } as Record<SuitePersonId, string>;

/** The website never says who lives in the real suite. */
export function castSuite(): void {
  Object.assign(SUITE_PERSON_LABELS, NAMES);
  for (const profile of [...PROFILES, ...CHORE_PROFILES]) profile.label = NAMES[profile.id];
  for (const profile of PROFILES) profile.initial = NAMES[profile.id].charAt(0);
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Enough weeks that Tide is grown, does a backflip, and is one goal short of something new. */
const WEEKS = 13;

/**
 * Three fish are in this week. The visitor's two chores and the one a roommate finishes while they watch
 * make six, which meets the goal and brings Tide something new.
 */
export function demoSuite(now: Date): SuiteSnapshot {
  const monday = mondayKeyOf(now);
  // 06:00Z is Monday midnight CST (1:00 AM CDT); clamping avoids future timestamps right after CDT midnight.
  const weekStart = Math.min(Date.parse(`${monday}T06:00:00Z`), now.getTime());
  const { weekMondays, monthKeys } = suitePeriodWindow(now);
  const instances = generateInstances(weekMondays, monthKeys, SUITE_EPOCH_MONDAY);
  const xpEvents: XpEvent[] = [];

  for (let back = WEEKS; back > 0; back--) {
    const start = weekStart - back * 7 * DAY;
    WEEKLY_TEMPLATES.slice(0, FISH_GOAL).forEach((template, index) => {
      const at = new Date(start + (index + .7) * DAY).toISOString();
      const instance = instances.find(({ id }) => id === `weekly:${addWeekKey(monday, -back)}:${template.id}`);
      const actor = instance?.assignee ?? SUITE_PEOPLE[index % 3];
      if (instance) Object.assign(instance, { completedBy: actor, completedAt: at });
      xpEvents.push({ id: `demo:chore:${back}:${index}`, actor, kind: "chore", refId: instance?.id ?? `demo:${back}:${index}`, templateId: template.id, xp: template.xp, at });
    });
    // One quiet week, so exactly one goal is missing.
    for (let index = 0; index < (back === WEEKS ? HOOP_GOAL - 1 : HOOP_GOAL); index++) {
      xpEvents.push({ id: `demo:gym:${back}:${index}`, actor: SUITE_PEOPLE[index % 3], kind: "gym", refId: `demo:workout:${back}:${index}`, xp: 35, at: new Date(start + (index + .8) * DAY).toISOString() });
    }
  }

  // Since Monday, however early in the week it is.
  const since = now.getTime() - weekStart;
  const earlier = (part: number) => new Date(weekStart + since * part).toISOString();
  const week = instances.filter(({ periodKey, cadence }) => cadence === "weekly" && periodKey === monday);
  const done = [...week.filter(({ assignee }) => assignee === OTHER), ...week.filter(({ assignee }) => assignee === HOUSEMATE).slice(0, 1)];
  done.forEach((instance, index) => {
    const at = earlier((index + 1) / (done.length + 2));
    Object.assign(instance, { completedBy: instance.assignee, completedAt: at });
    xpEvents.push({ id: `demo:chore:now:${index}`, actor: instance.assignee, kind: "chore", refId: instance.id, templateId: instance.templateId, xp: instance.xp, at });
  });
  [OTHER, HOUSEMATE, VISITOR, OTHER].forEach((actor, index) => {
    xpEvents.push({ id: `demo:gym:now:${index}`, actor, kind: "gym", refId: `demo:workout:now:${index}`, xp: 35, at: earlier((index + 1) / 6) });
  });

  return {
    revision: 1, epochMonday: SUITE_EPOCH_MONDAY, instances, xpEvents,
    chores: [{ id: "demo-soap", title: "Buy dish soap", assignee: null, repeat: "once", completedBy: null, completedAt: null }],
  };
}

/** The chore a roommate finishes while the visitor watches. */
export const nextFromRoommate = (suite: SuiteSnapshot, now: Date) =>
  suite.instances.find((item) => item.cadence === "weekly" && item.periodKey === mondayKeyOf(now) && item.assignee === HOUSEMATE && !item.completedBy);

/** Something Kai is going to, taken from the calendar the visitor sees. */
export function roommatePlan(events: UtdEventCandidate[], now: Date) {
  // These can be real events, so an invented roommate goes to something for everyone.
  const soon = bestFirst(events.filter((event) => !event.allDay && !/happy hour|beer|wine|cocktail|brew|bar\b/i.test(titleOf(event)) && Date.parse(event.start) > now.getTime() + 3 * HOUR && Date.parse(event.start) < now.getTime() + 8 * DAY));
  // Not the very best one: that is the big card at the top.
  for (const event of soon.slice(2, 8)) {
    const plan = parsePlan({ ...event, id: planId(event), source: event.sourceIds[0] });
    if (plan) return { plan, actor: HOUSEMATE };
  }
  return null;
}
