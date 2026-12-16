"use client";

import { ChevronDown, Minus, Plus } from "lucide-react";
import type {
  OutlookCalendarConnectionState,
  OutlookCalendarEvent,
} from "@/lib/integrations/outlook/outlook-calendar-access";
import type { StudySchedule } from "@/lib/trackers/study-schedule";
import { formatTrackerNumber as formatNumber } from "@/lib/trackers/tracker-model";

interface TrackerStudyPanelProps {
  schedule: StudySchedule;
  outlook: OutlookCalendarConnectionState;
  selectedCalendarIds: string[];
  outlookError: string;
  outlookEvents: OutlookCalendarEvent[];
  selectedCourseId: string;
  studyToday: Record<string, number>;
  studyTotal: number;
  weekday: number;
  onOpenOutlook(): void;
  onSelectedCourseId(value: string): void;
  onChangeStudy(courseId: string, delta: number): void;
}

function formatEventTime(event: OutlookCalendarEvent): { start: string; end: string } {
  if (event.allDay) return { start: "All day", end: "" };
  const formatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  return { start: formatter.format(new Date(event.start)), end: formatter.format(new Date(event.end)) };
}

export function TrackerStudyPanel({
  schedule,
  outlook,
  selectedCalendarIds,
  outlookError,
  outlookEvents,
  selectedCourseId,
  studyToday,
  studyTotal,
  weekday,
  onOpenOutlook,
  onSelectedCourseId,
  onChangeStudy,
}: TrackerStudyPanelProps) {
  const { courses, meetings, online } = schedule;
  const fallbackMeetings = meetings.filter((meeting) => meeting.day === weekday);
  const useLiveOutlook = outlook.connected && selectedCalendarIds.length > 0 && !outlookError;

  return (
    <section className="study-panel">
      <div className="section-title-row">
        <div><h2>Study</h2><p>{useLiveOutlook ? "Using your selected Outlook calendars." : "Using your Fall 2026 schedule."}</p></div>
        <div className="study-title-actions">
          <strong>{formatNumber(studyTotal)} hr today</strong>
          <button className="outlook-source-button" type="button" onClick={onOpenOutlook}>
            {outlook.connected ? `Outlook · ${selectedCalendarIds.length}` : "Connect Outlook"}
          </button>
        </div>
      </div>

      {outlookError && <div className="outlook-inline-error">Outlook unavailable. Using Fall 2026 fallback. <button type="button" onClick={onOpenOutlook}>Details</button></div>}

      <div className="study-layout">
        <div className="study-schedule">
          <h3>{useLiveOutlook ? "Today from Outlook" : "Today's classes"}</h3>
          {useLiveOutlook ? (
            outlookEvents.length > 0 ? (
              <div className="class-list">
                {outlookEvents.map((event) => {
                  const time = formatEventTime(event);
                  return (
                    <div className="class-row" key={`${event.calendarId}-${event.id}`}>
                      <div className="class-time">{time.start}{time.end && <span>{time.end}</span>}</div>
                      <div className="class-details"><strong>{event.title}</strong><span>{event.calendarName}</span></div>
                      <span className="class-location">{event.location || ""}</span>
                    </div>
                  );
                })}
              </div>
            ) : <p className="study-empty-note">No events today in the selected Outlook calendars.</p>
          ) : fallbackMeetings.length > 0 ? (
            <div className="class-list">
              {fallbackMeetings.map((meeting, index) => {
                const course = courses.find((item) => item.id === meeting.courseId);
                if (!course) return null;
                return (
                  <div className="class-row" key={`${meeting.courseId}-${meeting.start}-${index}`}>
                    <div className="class-time">{meeting.start}<span>{meeting.end}</span></div>
                    <div className="class-details"><strong>{course.code}</strong><span>{meeting.label ?? course.name}</span></div>
                    <span className="class-location">{meeting.location}</span>
                  </div>
                );
              })}
            </div>
          ) : <p className="study-empty-note">No scheduled UTD classes today.</p>}
          {!useLiveOutlook && online && <div className="online-course-note"><strong>{online.code}</strong><span>{online.detail}</span></div>}
        </div>

        <div className="study-log">
          <h3>Log study time</h3>
          <label className="study-course-select"><span>Course</span><span className="tracker-select-wrap"><select value={selectedCourseId} onChange={(event) => onSelectedCourseId(event.target.value)}>{courses.map((course) => <option value={course.id} key={course.id}>{course.code} · {course.name}</option>)}</select><ChevronDown size={15} aria-hidden="true" /></span></label>
          <div className="study-log-control"><button type="button" onClick={() => onChangeStudy(selectedCourseId, -0.5)}><Minus size={16} aria-hidden="true" /> 30m</button><strong>{formatNumber(studyToday[selectedCourseId] ?? 0)} hr</strong><button type="button" onClick={() => onChangeStudy(selectedCourseId, 0.5)}><Plus size={16} aria-hidden="true" /> 30m</button></div>
          {studyTotal > 0 && <div className="study-breakdown">{courses.filter((course) => (studyToday[course.id] ?? 0) > 0).map((course) => <div key={course.id}><span>{course.code}</span><strong>{formatNumber(studyToday[course.id])} hr</strong></div>)}</div>}
        </div>
      </div>
    </section>
  );
}
