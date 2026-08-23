import type { Event as LifeOSEvent } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  normalizeOutlookGraphEvent,
  outlookCalendarIsLifeOSPublished,
  outlookEventIsCurrent,
  outlookExternalIdFromEvent,
  outlookIntegrationCommand,
} from "./outlook";

const CALENDAR = { id: "calendar-1", name: "School" };

function lifeEvent(overrides: Partial<LifeOSEvent> = {}): LifeOSEvent {
  return {
    id: "life-event-1",
    title: "Statics lecture",
    start: "2026-08-24T15:00:00.000Z",
    end: "2026-08-24T16:15:00.000Z",
    category: "Outlook",
    schedulingType: "fixed",
    notes: "Outlook event ID: immutable-123\nOutlook calendar: School",
    createdAt: "2026-08-18T12:00:00.000Z",
    updatedAt: "2026-08-18T12:00:00.000Z",
    ...overrides,
  };
}

describe("Outlook calendar normalization", () => {
  it("normalizes a Microsoft Graph event returned in UTC", () => {
    const event = normalizeOutlookGraphEvent({
      id: "immutable-123",
      subject: "Statics lecture",
      start: { dateTime: "2026-08-24T15:00:00.0000000", timeZone: "UTC" },
      end: { dateTime: "2026-08-24T16:15:00.0000000", timeZone: "UTC" },
      isAllDay: false,
      isCancelled: false,
      location: { displayName: "ECSW 1.315" },
      webLink: "https://outlook.office.com/calendar/item/example",
    }, CALENDAR);

    expect(event).toEqual({
      externalId: "immutable-123",
      calendarId: "calendar-1",
      calendarName: "School",
      title: "Statics lecture",
      start: "2026-08-24T15:00:00.000Z",
      end: "2026-08-24T16:15:00.000Z",
      allDay: false,
      location: "ECSW 1.315",
      webLink: "https://outlook.office.com/calendar/item/example",
    });
  });

  it("ignores cancelled and invalid events", () => {
    expect(normalizeOutlookGraphEvent({
      id: "cancelled",
      subject: "Cancelled",
      start: { dateTime: "2026-08-24T15:00:00", timeZone: "UTC" },
      end: { dateTime: "2026-08-24T16:00:00", timeZone: "UTC" },
      isCancelled: true,
    }, CALENDAR)).toBeNull();
  });

  it("recognizes LifeOS-published calendars so they are not imported back into LifeOS", () => {
    expect(outlookCalendarIsLifeOSPublished("LifeOS - Josh")).toBe(true);
    expect(outlookCalendarIsLifeOSPublished(" lifeos - Joel ")).toBe(true);
    expect(outlookCalendarIsLifeOSPublished("School")).toBe(false);
  });
});

describe("Outlook LifeOS import identity", () => {
  it("reads the immutable Outlook ID from a previously imported LifeOS event", () => {
    expect(outlookExternalIdFromEvent(lifeEvent())).toBe("immutable-123");
  });

  it("skips an imported event when the planning fields are already current", () => {
    expect(outlookEventIsCurrent(lifeEvent(), {
      externalId: "immutable-123",
      calendarId: "calendar-1",
      calendarName: "School",
      title: "Statics lecture",
      start: "2026-08-24T15:00:00.000Z",
      end: "2026-08-24T16:15:00.000Z",
      allDay: false,
    })).toBe(true);
  });

  it("creates fixed events and updates existing imported events through normal commands", () => {
    const candidate = {
      externalId: "immutable-123",
      calendarId: "calendar-1",
      calendarName: "School",
      title: "Statics lecture",
      start: "2026-08-24T15:00:00.000Z",
      end: "2026-08-24T16:15:00.000Z",
      allDay: false,
    };
    const created = outlookIntegrationCommand(candidate, undefined, "2026-08-18T13:00:00.000Z");
    const updated = outlookIntegrationCommand(candidate, lifeEvent(), "2026-08-18T13:05:00.000Z");

    expect(created.intent.kind).toBe("create_event");
    if (created.intent.kind === "create_event") {
      expect(created.intent.event.schedulingType).toBe("fixed");
      expect(created.intent.event.notes).toContain("Outlook event ID: immutable-123");
    }
    expect(updated.intent.kind).toBe("update_event");
    if (updated.intent.kind === "update_event") {
      expect(updated.intent.eventId).toBe("life-event-1");
      expect(updated.intent.patch.schedulingType).toBe("fixed");
      expect(updated.intent.patch.notes).toBeUndefined();
    }
  });
});