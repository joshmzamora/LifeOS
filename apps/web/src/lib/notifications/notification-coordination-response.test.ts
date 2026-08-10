import { describe, expect, it } from "vitest";
import type { NotificationCoordinatorState } from "./notification-coordinator";
import { publicNotificationCoordinatorState } from "./notification-coordination-response";

describe("public notification coordination state", () => {
  it("returns installation status without exposing push addresses or key material", () => {
    const state: NotificationCoordinatorState = {
      preferences: {
        enabled: true,
        upcomingLeadMinutes: 10,
        driftGraceMinutes: 15,
        timeZone: "America/Chicago",
        morningBriefingEnabled: true,
        morningBriefingTime: "07:30",
        eveningBriefingEnabled: true,
        eveningBriefingTime: "20:30",
      },
      subscriptions: [{
        id: "stored-subscription",
        installationId: "this-phone",
        endpoint: "https://push.example.test/secret-endpoint",
        expirationTime: null,
        keys: { p256dh: "secret-p256dh", auth: "secret-auth" },
        createdAt: "2026-08-10T00:00:00.000Z",
        updatedAt: "2026-08-10T00:00:00.000Z",
        userAgent: "Private device details",
      }],
      deliveries: [],
      health: { consecutiveFailures: 0 },
    };

    const result = publicNotificationCoordinatorState(state, "this-phone");
    expect(result.subscriptionCount).toBe(1);
    expect(result.currentInstallationConnected).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/secret-endpoint|secret-p256dh|secret-auth|Private device details/);
    expect(result).not.toHaveProperty("subscriptions");
  });

  it("does not reveal whether another installation identifier exists", () => {
    const state: NotificationCoordinatorState = {
      preferences: {
        enabled: true,
        upcomingLeadMinutes: 10,
        driftGraceMinutes: 15,
        timeZone: "UTC",
        morningBriefingEnabled: true,
        morningBriefingTime: "07:30",
        eveningBriefingEnabled: true,
        eveningBriefingTime: "20:30",
      },
      subscriptions: [{
        id: "other",
        installationId: "another-device",
        endpoint: "https://push.example.test/other",
        expirationTime: null,
        keys: { p256dh: "key", auth: "auth" },
        createdAt: "2026-08-10T00:00:00.000Z",
        updatedAt: "2026-08-10T00:00:00.000Z",
      }],
      deliveries: [],
      health: { consecutiveFailures: 0 },
    };

    const result = publicNotificationCoordinatorState(state, "unknown-device");
    expect(result).toMatchObject({ subscriptionCount: 1, currentInstallationConnected: false });
    expect(JSON.stringify(result)).not.toContain("another-device");
  });
});
