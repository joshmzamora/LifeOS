import { coursesForProfile } from "@/lib/personalization/profile-courses";
import { CLASS_MEETINGS, COURSES, type ClassMeeting } from "./tracker-model";

export interface StudySchedule {
  courses: typeof COURSES;
  meetings: ClassMeeting[];
  /** A course with no meeting times, listed under the day. */
  online?: { code: string; detail: string };
}

function clock(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

/** Each profile studies its own classes. Josh's list is curated; the others come from their saved schedule. */
export function studyScheduleFor(profileId: string | null): StudySchedule {
  if (profileId === "josh") {
    return { courses: COURSES, meetings: CLASS_MEETINGS, online: { code: "MATH 2415", detail: "Calculus III · Dallas College online" } };
  }
  const courses = coursesForProfile(profileId);
  return {
    courses: courses.map(({ id, code, title }) => ({ id, code, name: title })),
    meetings: courses.flatMap((course) => course.meetings.flatMap((meeting) => meeting.daysOfWeek.map((day) => ({
      courseId: course.id, day, start: clock(meeting.startTime), end: clock(meeting.endTime), location: "",
    })))).sort((left, right) => left.day - right.day || Date.parse(`2026-01-01 ${left.start}`) - Date.parse(`2026-01-01 ${right.start}`)),
  };
}
