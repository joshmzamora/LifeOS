import type { AttentionItem, PushSubscriptionRecord } from "./attention";

export interface WebPushConfig {
  vapidSubject: string;
  vapidPublicKey: string;
  vapidPrivateJwk: JsonWebKey;
  ttlSeconds?: number;
}

export interface PushSendResult {
  ok: boolean;
  status?: number;
  errorCode?: string;
  permanent?: boolean;
}

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function encodeBase64Url(value: ArrayBuffer | Uint8Array): string {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function text(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function ownedBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy.buffer;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey(
    "raw",
    ownedBuffer(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, ownedBuffer(data)));
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const output = await hmac(prk, concat(info, new Uint8Array([1])));
  return output.slice(0, length);
}

async function encryptPayload(subscription: PushSubscriptionRecord, payload: string): Promise<Uint8Array> {
  const clientPublic = decodeBase64Url(subscription.p256dh);
  const auth = decodeBase64Url(subscription.auth);
  const clientKey = await crypto.subtle.importKey(
    "raw",
    ownedBuffer(clientPublic),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: clientKey }, ephemeral.privateKey, 256),
  );
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));

  const prkKey = await hmac(auth, shared);
  const keyInfo = concat(text("WebPush: info\0"), clientPublic, serverPublic);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = await hkdfExpand(prk, text("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, text("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", ownedBuffer(cek), { name: "AES-GCM" }, false, ["encrypt"]);
  const plaintext = concat(text(payload), new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: ownedBuffer(nonce) },
      aesKey,
      ownedBuffer(plaintext),
    ),
  );
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096, false);
  return concat(salt, recordSize, new Uint8Array([serverPublic.length]), serverPublic, ciphertext);
}

async function vapidToken(endpoint: string, config: WebPushConfig, now: string): Promise<string> {
  const audience = new URL(endpoint).origin;
  const header = encodeBase64Url(text(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = encodeBase64Url(
    text(JSON.stringify({ aud: audience, exp: Math.floor(Date.parse(now) / 1000) + 12 * 60 * 60, sub: config.vapidSubject })),
  );
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "jwk",
    config.vapidPrivateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    ownedBuffer(text(signingInput)),
  );
  return `${signingInput}.${encodeBase64Url(signature)}`;
}

export function attentionPushPayload(item: AttentionItem): string {
  return JSON.stringify({
    version: 1,
    attentionId: item.id,
    kind: item.kind,
    severity: item.severity,
    title: item.title,
    body: item.message,
    url: "/",
  });
}

export async function sendWebPush(
  subscription: PushSubscriptionRecord,
  item: AttentionItem,
  config: WebPushConfig,
  now: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PushSendResult> {
  try {
    const body = await encryptPayload(subscription, attentionPushPayload(item));
    const token = await vapidToken(subscription.endpoint, config, now);
    const response = await fetchImpl(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${token}, k=${config.vapidPublicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(Math.max(60, Math.min(86_400, config.ttlSeconds ?? 3_600))),
      },
      body: ownedBuffer(body),
    });
    if (response.ok) return { ok: true, status: response.status };
    if (response.status === 404 || response.status === 410) {
      return { ok: false, status: response.status, errorCode: "subscription_gone", permanent: true };
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      return { ok: false, status: response.status, errorCode: "push_rejected", permanent: true };
    }
    return { ok: false, status: response.status, errorCode: "push_transient", permanent: false };
  } catch (error) {
    return {
      ok: false,
      errorCode: error instanceof Error ? `push_exception:${error.name}` : "push_exception",
      permanent: false,
    };
  }
}