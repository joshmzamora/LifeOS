import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import {
  classifyBrowserPushEndpoint,
  isValidWebPushAuthSecret,
  isValidWebPushP256dh,
  sanitizeStoredWebPushSubscriptions,
  validateWebPushSubscription,
  type BrowserPushService,
} from "./web-push-subscription-validation";

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

const P256DH = base64Url(Uint8Array.from([0x04, ...Array.from({ length: 64 }, (_, index) => index + 1)]));
const AUTH = base64Url(Uint8Array.from({ length: 16 }, (_, index) => 0xa0 + index));

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/chrome-subscription-token",
    expirationTime: null,
    keys: { p256dh: P256DH, auth: AUTH },
    ...overrides,
  };
}

describe("browser Web Push subscription validation", () => {
  it.each<[string, BrowserPushService]>([
    ["https://fcm.googleapis.com/fcm/send/chrome-token", "google_fcm"],
    ["https://updates.push.services.mozilla.com/wpush/v2/firefox-token", "mozilla_autopush"],
    ["https://web.push.apple.com/safari-token", "apple_web_push"],
    ["https://regional.push.apple.com/ios-token", "apple_web_push"],
    ["https://wns2-db5p.notify.windows.com/w/?token=edge-token", "microsoft_wns"],
    ["https://channel.wns.windows.com/w/?token=edge-token", "microsoft_wns"],
  ])("allows the recognized browser service endpoint %s", (endpoint, service) => {
    expect(classifyBrowserPushEndpoint(endpoint)).toBe(service);
    expect(validateWebPushSubscription(subscription({ endpoint }))).toMatchObject({
      ok: true,
      value: { endpoint, pushService: service },
    });
  });

  it("allows the standard HTTPS port while canonicalizing the endpoint", () => {
    expect(validateWebPushSubscription(subscription({
      endpoint: "https://fcm.googleapis.com:443/fcm/send/token",
    }))).toMatchObject({
      ok: true,
      value: { endpoint: "https://fcm.googleapis.com/fcm/send/token" },
    });
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/token",
    "https://user:password@fcm.googleapis.com/fcm/send/token",
    "https://fcm.googleapis.com:8443/fcm/send/token",
    "https://fcm.googleapis.com/fcm/send/token#fragment",
    "https://localhost/push/token",
    "https://localhost.localdomain/push/token",
    "https://127.0.0.1/push/token",
    "https://[::1]/push/token",
    "https://10.0.0.4/push/token",
    "https://172.16.0.4/push/token",
    "https://192.168.1.4/push/token",
    "https://push.example.com/subscription/token",
    "https://fcm.googleapis.com.attacker.example/fcm/send/token",
    "https://updates.push.services.mozilla.com.attacker.example/wpush/v2/token",
    "https://push.apple.com.attacker.example/token",
    "https://notify.windows.com.attacker.example/w/?token=value",
    "not a URL",
  ])("rejects an unsafe or unknown endpoint: %s", (endpoint) => {
    expect(classifyBrowserPushEndpoint(endpoint)).toBeUndefined();
    expect(validateWebPushSubscription(subscription({ endpoint }))).toMatchObject({ ok: false });
  });

  it("validates the exact Web Push encryption key shapes", () => {
    expect(isValidWebPushP256dh(P256DH)).toBe(true);
    expect(isValidWebPushAuthSecret(AUTH)).toBe(true);

    expect(isValidWebPushP256dh(base64Url(Uint8Array.from({ length: 64 }, () => 0x04)))).toBe(false);
    expect(isValidWebPushP256dh(base64Url(Uint8Array.from({ length: 66 }, () => 0x04)))).toBe(false);
    expect(isValidWebPushP256dh(base64Url(Uint8Array.from([0x03, ...new Uint8Array(64)])))).toBe(false);
    expect(isValidWebPushP256dh(`${P256DH}=`)).toBe(false);
    expect(isValidWebPushP256dh(`${P256DH.slice(0, -1)}/`)).toBe(false);
    expect(isValidWebPushP256dh("A".repeat(100_000))).toBe(false);

    expect(isValidWebPushAuthSecret(base64Url(new Uint8Array(15)))).toBe(false);
    expect(isValidWebPushAuthSecret(base64Url(new Uint8Array(17)))).toBe(false);
    expect(isValidWebPushAuthSecret(`${AUTH}=`)).toBe(false);
    expect(isValidWebPushAuthSecret("A".repeat(100_000))).toBe(false);
  });

  it("returns precise validation failures for malformed subscription fields", () => {
    expect(validateWebPushSubscription(null)).toMatchObject({ ok: false, code: "invalid_subscription" });
    expect(validateWebPushSubscription(subscription({ expirationTime: Number.POSITIVE_INFINITY }))).toMatchObject({
      ok: false,
      code: "invalid_expiration",
    });
    expect(validateWebPushSubscription(subscription({ keys: { p256dh: base64Url(new Uint8Array(65)), auth: AUTH } })))
      .toMatchObject({ ok: false, code: "invalid_p256dh" });
    expect(validateWebPushSubscription(subscription({ keys: { p256dh: P256DH, auth: base64Url(new Uint8Array(15)) } })))
      .toMatchObject({ ok: false, code: "invalid_auth" });
    expect(validateWebPushSubscription(subscription({ endpoint: "https://push.example.com/token" })))
      .toMatchObject({ ok: false, code: "unsupported_push_service" });
    expect(validateWebPushSubscription(subscription({ endpoint: "http://fcm.googleapis.com/fcm/send/token" })))
      .toMatchObject({ ok: false, code: "invalid_endpoint" });
  });

  it("rejects non-canonical base64url encodings with non-zero trailing bits", () => {
    const nonCanonicalAuth = `${AUTH.slice(0, -1)}B`;
    expect(Buffer.from(nonCanonicalAuth, "base64url")).toHaveLength(16);
    expect(isValidWebPushAuthSecret(nonCanonicalAuth)).toBe(false);
  });

  it("removes unsafe legacy endpoints and deterministically keeps the five newest valid installations", () => {
    const stored = [
      ...Array.from({ length: 7 }, (_, index) => ({
        id: `subscription-${index}`,
        installationId: `installation-${index}`,
        endpoint: `https://fcm.googleapis.com/fcm/send/token-${index}`,
        expirationTime: null,
        keys: { p256dh: P256DH, auth: AUTH },
        createdAt: `2026-08-0${index + 1}T12:00:00.000Z`,
        updatedAt: `2026-08-0${index + 1}T12:00:00.000Z`,
      })),
      {
        id: "unsafe-endpoint",
        endpoint: "https://attacker.example/push",
        expirationTime: null,
        keys: { p256dh: P256DH, auth: AUTH },
        createdAt: "2026-08-10T12:00:00.000Z",
        updatedAt: "2026-08-10T12:00:00.000Z",
      },
      {
        id: "unsafe-key",
        endpoint: "https://web.push.apple.com/token",
        expirationTime: null,
        keys: { p256dh: "not-a-key", auth: AUTH },
        createdAt: "2026-08-11T12:00:00.000Z",
        updatedAt: "2026-08-11T12:00:00.000Z",
      },
    ];

    expect(sanitizeStoredWebPushSubscriptions(stored).map((item) => item.id)).toEqual([
      "subscription-6",
      "subscription-5",
      "subscription-4",
      "subscription-3",
      "subscription-2",
    ]);
  });
});
