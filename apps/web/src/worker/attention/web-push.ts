import type { AttentionItem, PushSubscriptionRecord } from "./types";

export interface WebPushConfig {
  vapidSubject: string;
  vapidPublicKey: string;
  vapidPrivateJwk: JsonWebKey;
  ttlSeconds: number;
}

export interface WebPushResult {
  ok: boolean;
  status?: number;
  errorCode?: string;
  permanent?: boolean;
}

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function asArrayBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy.buffer;
}

function encodeBase64Url(value: ArrayBuffer | Uint8Array): string {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey("raw", asArrayBuffer(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, asArrayBuffer(data)));
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}

async function encryptPayload(subscription: PushSubscriptionRecord, payload: string): Promise<ArrayBuffer> {
  const clientPublicBytes = decodeBase64Url(subscription.p256dh);
  const authSecret = decodeBase64Url(subscription.auth);
  const clientPublic = await crypto.subtle.importKey(
    "raw",
    asArrayBuffer(clientPublicBytes),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ephemeral = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: clientPublic }, ephemeral.privateKey, 256));
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));

  const authPrk = await hmac(authSecret, shared);
  const ikm = await hkdfExpand(authPrk, concat(utf8("WebPush: info\0"), clientPublicBytes, serverPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = await hkdfExpand(prk, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, utf8("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", asArrayBuffer(cek), { name: "AES-GCM" }, false, ["encrypt"]);
  const plaintext = concat(utf8(payload), new Uint8Array([2]));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: asArrayBuffer(nonce) }, aes, asArrayBuffer(plaintext)));
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096, false);
  return asArrayBuffer(concat(salt, recordSize, new Uint8Array([serverPublic.length]), serverPublic, encrypted));
}

async function vapidJwt(endpoint: string, config: WebPushConfig, now: string): Promise<string> {
  const header = encodeBase64Url(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = encodeBase64Url(utf8(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.parse(now) / 1000) + 12 * 60 * 60,
    sub: config.vapidSubject,
  })));
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "jwk",
    config.vapidPrivateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, asArrayBuffer(utf8(signingInput)));
  return `${signingInput}.${encodeBase64Url(signature)}`;
}

export function pushPayload(item: AttentionItem): string {
  return JSON.stringify({
    version: 1,
    type: "lifeos_attention",
    attentionId: item.id,
    kind: item.kind,
    severity: item.severity,
    title: item.title,
    body: item.body,
    url: "/",
  });
}

export async function sendWebPush(
  subscription: PushSubscriptionRecord,
  item: AttentionItem,
  config: WebPushConfig,
  now: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WebPushResult> {
  try {
    const body = await encryptPayload(subscription, pushPayload(item));
    const jwt = await vapidJwt(subscription.endpoint, config, now);
    const response = await fetchImpl(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${jwt}, k=${config.vapidPublicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(Math.max(60, Math.min(86_400, config.ttlSeconds))),
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return { ok: true, status: response.status };
    if ([400, 401, 403, 404, 410].includes(response.status)) {
      return { ok: false, status: response.status, errorCode: `push_http_${response.status}`, permanent: true };
    }
    return { ok: false, status: response.status, errorCode: `push_http_${response.status}`, permanent: false };
  } catch (error) {
    return {
      ok: false,
      errorCode: error instanceof Error ? `push_${error.name.toLowerCase()}` : "push_network_error",
      permanent: false,
    };
  }
}
