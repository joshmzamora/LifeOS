import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  EMPTY_PUBLIC_NOTIFICATION_COORDINATOR_STATE,
  type PublicNotificationCoordinatorState,
} from "@/lib/notifications/notification-coordination-response";
import {
  CoordinatorSettings,
  notificationStatusView,
  notificationTimeZoneView,
} from "./coordinator-settings";

describe("coordinator settings", () => {
  it("presents an understandable safe default and an optional replaceable model", () => {
    const html = renderToStaticMarkup(createElement(CoordinatorSettings));

    expect(html).toContain("Built-in understanding");
    expect(html).toContain("Recommended");
    expect(html).toContain("Connected model");
    expect(html).toContain("local, network, or hosted model");
    expect(html).toContain("LifeOS stays in control");
    expect(html).toContain("Changing or removing an interpreter never changes your LifeOS data");
    expect(html).toContain("Save coordinator setup");
    expect(html).toContain("Connected installations");
    expect(html).toContain("Morning outlook");
    expect(html).toContain("Evening recap");
    expect(html).toContain("Enable on this device");
    expect(html).toContain("Send test notification");
    expect(html).toContain("When you enable this device, reminders will use");
  });

  it("does not render connection secrets or imply that a model owns reminders", () => {
    const html = renderToStaticMarkup(createElement(CoordinatorSettings));

    expect(html).not.toContain("API key");
    expect(html).not.toContain("workspace recovery key");
    expect(html).toContain("without asking a model");
    expect(html).toContain("Checking background coordination");
  });

  it("shows the local setup zone before connection and the authoritative zone afterward", () => {
    expect(notificationTimeZoneView(0, "UTC", "America/Chicago")).toEqual({
      intro: "When you enable this device, reminders will use ",
      timeZone: "America/Chicago",
      outro: ". Open LifeOS after traveling to refresh the time zone.",
    });
    expect(notificationTimeZoneView(1, "America/New_York", "America/Chicago")).toEqual({
      intro: "Times follow ",
      timeZone: "America/New_York",
      outro: ", based on the connected LifeOS installation opened most recently. Open this installation after traveling to refresh the time zone.",
    });
  });

  it("explains off, degraded, and operational background states", () => {
    const off = notificationStatusView(true, false, EMPTY_PUBLIC_NOTIFICATION_COORDINATOR_STATE);
    expect(off.label).toBe("Background coordination is off");

    const enabled: PublicNotificationCoordinatorState = {
      ...EMPTY_PUBLIC_NOTIFICATION_COORDINATOR_STATE,
      preferences: { ...EMPTY_PUBLIC_NOTIFICATION_COORDINATOR_STATE.preferences, enabled: true },
    };
    expect(notificationStatusView(true, false, enabled).label).toBe("Background coordination needs attention");

    const operational: PublicNotificationCoordinatorState = {
      ...enabled,
      subscriptionCount: 1,
      currentInstallationConnected: true,
    };
    expect(notificationStatusView(true, true, operational)).toMatchObject({
      label: "Watching in the background",
      tone: "active",
    });
    expect(notificationStatusView(false, false, enabled).label).toBe("Delivery needs setup");
    expect(notificationStatusView(true, true, operational, true).label).toBe("Status unavailable");
    expect(notificationStatusView(true, true, operational, false, "denied").label).toBe("Notifications are blocked on this device");
    expect(notificationStatusView(true, true, operational, false, "unsupported").label).toBe("Notifications are not available here");
    expect(notificationStatusView(true, true, operational, false, "granted", false).label).toBe("This device is disconnected");

    const retrying: PublicNotificationCoordinatorState = {
      ...operational,
      health: { consecutiveFailures: 1 },
      deliveries: [{
        id: "retrying",
        kind: "session_missed",
        workSessionId: "session",
        scheduledFor: "2026-08-10T14:00:00.000Z",
        status: "pending",
        attemptCount: 1,
        nextAttemptAt: "2026-08-10T14:01:00.000Z",
        error: "Push service unavailable.",
      }],
    };
    expect(notificationStatusView(true, true, retrying)).toMatchObject({
      label: "Retrying a notification",
      description: expect.stringContaining("another automatic attempt scheduled"),
      tone: "warning",
    });

    const exhausted: PublicNotificationCoordinatorState = {
      ...operational,
      health: { consecutiveFailures: 4 },
      deliveries: [{
        id: "failed",
        kind: "session_missed",
        workSessionId: "session",
        scheduledFor: "2026-08-10T14:00:00.000Z",
        status: "failed",
        attemptCount: 4,
        failedAt: "2026-08-10T14:21:00.000Z",
        error: "Push service unavailable.",
      }],
    };
    expect(notificationStatusView(true, true, exhausted)).toMatchObject({
      label: "Notification delivery needs a check",
      description: expect.stringContaining("exhausted its automatic retries"),
      tone: "warning",
    });
  });
});
