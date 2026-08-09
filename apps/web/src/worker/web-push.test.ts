import { describe, expect, it } from "vitest";
import type { AttentionItem, PushSubscriptionRecord } from "./attention";
import { sendWebPush, type WebPushConfig } from "./web-push";

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function fixture(): Promise<{ subscription: PushSubscriptionRecord; config: WebPushConfig; item: AttentionItem }> {
  const subscriber = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const subscriberPublic = new Uint8Array(await crypto.subtle.exportKey("raw", subscriber.publicKey));
  const vapid = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const vapidPrivateJwk = await crypto.subtle.exportKey("jwk", vapid.privateKey);
  const vapidPublic = new Uint8Array(await crypto.subtle.exportKey("raw", vapid.publicKey));
  const now = "2026-08-10T12:00:00.000Z";
  return {
    subscription: {
      id: "sub-1",
      endpoint: "https://push.example.test/send/123",
      p256dh: base64Url(subscriberPublic),
      auth: base64Url(crypto.getRandomValues(new Uint8Array(16))),
      createdAt: now,
      updatedAt: now,
    },
    config: {
      vapidSubject: "mailto:lifeos@example.test",
      vapidPublicKey: base64Url(vapidPublic),
      vapidPrivateJwk,
      ttlSeconds: 3600,
    },
    item: {
      id: "attention-1",
      dedupeKey: "overdue_work:task:one",
      kind: "overdue_work",
      severity: "critical",
      status: "active",
      subjectType: "task",
      subjectId: "one",
      title: "Overdue task",
      message: "Task is overdue.",
      reasonCodes: ["task_overdue"],
      firstSeenAt: now,
      lastSeenAt: now,
      pushEligible: true,
    },
  };
}

describe("Web Push transport", () => {
  it("sends VAPID-authenticated aes128gcm payloads with bounded TTL", async () => {
    const { subscription, config, item } = await fixture();
    let captured: RequestInit | undefined;
    const result = await sendWebPush(subscription, item, config, "2026-08-10T12:00:00.000Z", async (_input, init) => {
      captured = init;
      return new Response(null, { status: 201 });
    });

    expect(result).toEqual({ ok: true, status: 201 });
    const headers = new Headers(captured?.headers);
    expect(headers.get("Authorization")).toMatch(/^vapid t=.+, k=.+$/);
    expect(headers.get("Content-Encoding")).toBe("aes128gcm");
    expect(headers.get("TTL")).toBe("3600");
    expect(captured?.body).toBeInstanceOf(ArrayBuffer);
    expect((captured?.body as ArrayBuffer).byteLength).toBeGreaterThan(0);
  });

  it("normalizes expired subscriptions as permanent and server failures as retryable", async () => {
    const first = await fixture();
    const gone = await sendWebPush(first.subscription, first.item, first.config, "2026-08-10T12:00:00.000Z", async () => new Response(null, { status: 410 }));
    expect(gone).toMatchObject({ ok: false, status: 410, errorCode: "subscription_gone", permanent: true });

    const second = await fixture();
    const retry = await sendWebPush(second.subscription, second.item, second.config, "2026-08-10T12:00:00.000Z", async () => new Response(null, { status: 503 }));
    expect(retry).toMatchObject({ ok: false, status: 503, errorCode: "push_transient", permanent: false });
  });
});