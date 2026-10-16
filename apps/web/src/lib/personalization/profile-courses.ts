import type { AcademicCourse } from "../academics/course-model";
import { JOSH_FALL_2026_COURSES } from "./josh-courses";
import { getPersonalProfile } from "./personal-profile";

export function coursesForProfile(profileId: string | null): AcademicCourse[] {
  if (profileId === "josh") return JOSH_FALL_2026_COURSES;
  if (!profileId) return [];
  return getPersonalProfile(profileId).events.filter(event => event.category === "UT Dallas").map((event, index) => {
    const [code, ...title] = event.title.split(" · ");
    // Read the wall time from the schedule, independent of the device time zone.
    const time = (value: string) => value.slice(11, 16);
    const section = event.notes?.match(/^([A-Z]{2,6}-[A-Z0-9]{4}-[A-Z0-9]+)/)?.[1] ?? event.title;
    const id = `${profileId}-${section.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-f26`;
    return {
      id, code, title: title.join(" · ") || code, institution: "UT Dallas", term: "Fall 2026",
      meetings: [{ id: `${id}-${index}`, daysOfWeek: event.recurrence?.daysOfWeek ?? [], startTime: time(event.start), endTime: time(event.end) }],
    };
  });
}
