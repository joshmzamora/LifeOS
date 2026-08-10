import type { LifeOSSnapshot, WorkSession } from "@lifeos/core";
import { endOfLocalDay, expandEvents, startOfLocalDay } from "../dates/calendar";

export type WhatNowResult =
  | {
      kind: "current_event";
      id: string;
      title: string;
      start: string;
      end: string;
    }
  | {
      kind: "in_progress_session" | "planned_session";
      id: string;
      taskId: string;
      title: string;
      start: string;
      end: string;
    }
  | {
      kind: "next_item";
      itemType: "event" | "workSession";
      id: string;
      taskId?: string;
      title: string;
      start: string;
      end: string;
    }
  | { kind: "open"; message: string };

function sessionResult(
  session: WorkSession,
  tasks: Map<string, string>,
  kind: "in_progress_session" | "planned_session",
): WhatNowResult {
  return {
    kind,
    id: session.id,
    taskId: session.taskId,
    title: tasks.get(session.taskId) ?? "Untitled task",
    start: session.plannedStart,
    end: session.plannedEnd,
  };
}

export function getWhatNow(snapshot: LifeOSSnapshot, now = new Date()): WhatNowResult {
  const nowMs = now.getTime();
  const events = expandEvents(snapshot.events, startOfLocalDay(now), endOfLocalDay(now));
  const currentEvent = events.find((event) => event.start.getTime() <= nowMs && event.end.getTime() > nowMs);
  if (currentEvent) {
    return {
      kind: "current_event",
      id: currentEvent.eventId,
      title: currentEvent.title,
      start: currentEvent.start.toISOString(),
      end: currentEvent.end.toISOString(),
    };
  }

  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task.title]));
  const sessions = snapshot.workSessions
    .filter((session) => session.status === "planned" || session.status === "in_progress")
    .sort((left, right) => left.plannedStart.localeCompare(right.plannedStart) || left.id.localeCompare(right.id));
  const inProgress = sessions.find((session) => session.status === "in_progress");
  if (inProgress) return sessionResult(inProgress, tasks, "in_progress_session");

  const currentPlanned = sessions.find((session) =>
    Date.parse(session.plannedStart) <= nowMs && Date.parse(session.plannedEnd) > nowMs);
  if (currentPlanned) return sessionResult(currentPlanned, tasks, "planned_session");

  const futureEvents = events
    .filter((event) => event.start.getTime() > nowMs)
    .map((event) => ({
      itemType: "event" as const,
      id: event.eventId,
      title: event.title,
      start: event.start.toISOString(),
      end: event.end.toISOString(),
    }));
  const futureSessions = sessions
    .filter((session) => Date.parse(session.plannedStart) > nowMs)
    .map((session) => ({
      itemType: "workSession" as const,
      id: session.id,
      taskId: session.taskId,
      title: tasks.get(session.taskId) ?? "Untitled task",
      start: session.plannedStart,
      end: session.plannedEnd,
    }));
  const next = [...futureEvents, ...futureSessions]
    .sort((left, right) => left.start.localeCompare(right.start) || left.id.localeCompare(right.id))[0];
  return next ? { kind: "next_item", ...next } : { kind: "open", message: "Nothing else is scheduled right now." };
}
