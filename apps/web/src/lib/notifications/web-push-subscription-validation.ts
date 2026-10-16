export type BrowserPushService = "google_fcm" | "mozilla_autopush" | "apple_web_push" | "microsoft_wns";

export type WebPushSubscriptionValidationErrorCode =
  | "invalid_subscription"
  | "invalid_endpoint"
  | "unsupported_push_service"
  | "invalid_expiration"
  | "invalid_p256dh"
  | "invalid_auth";

export interface ValidatedWebPushSubscription {
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  pushService: BrowserPushService;
}

export interface SanitizedStoredWebPushSubscription {
  id: string;
  installationId?: string;
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
  createdAt: string;
  updatedAt: string;
  userAgent?: string;
}

export type WebPushSubscriptionValidationResult =
  | { ok: true; value: ValidatedWebPushSubscription }
  | { ok: false; code: WebPushSubscriptionValidationErrorCode; message: string };

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const MAX_ENDPOINT_LENGTH = 4_096;
const P256DH_BASE64URL_LENGTH = 87;
const AUTH_BASE64URL_LENGTH = 22;

function failure(
  code: WebPushSubscriptionValidationErrorCode,
  message: string,
): WebPushSubscriptionValidationResult {
  return { ok: false, code, message };
}

function decodeCanonicalBase64Url(value: unknown): Uint8Array | undefined {
  if (typeof value !== "string" || !BASE64URL_PATTERN.test(value) || value.length % 4 === 1) return undefined;
  const bytes: number[] = [];
  let accumulator = 0;
  let bitCount = 0;
  for (const character of value) {
    const sextet = BASE64URL_ALPHABET.indexOf(character);
    if (sextet < 0) return undefined;
    accumulator = (accumulator << 6) | sextet;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      bytes.push((accumulator >> bitCount) & 0xff);
      accumulator &= (1 << bitCount) - 1;
    }
  }
  if (bitCount > 0 && accumulator !== 0) return undefined;
  return Uint8Array.from(bytes);
}

export function isValidWebPushP256dh(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== P256DH_BASE64URL_LENGTH) return false;
  const decoded = decodeCanonicalBase64Url(value);
  return decoded?.length === 65 && decoded[0] === 0x04;
}

export function isValidWebPushAuthSecret(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== AUTH_BASE64URL_LENGTH) return false;
  return decodeCanonicalBase64Url(value)?.length === 16;
}

function isVendorSubdomain(hostname: string, parent: string): boolean {
  return hostname.length > parent.length + 1 && hostname.endsWith(`.${parent}`);
}

export function classifyBrowserPushEndpoint(endpoint: unknown): BrowserPushService | undefined {
  if (typeof endpoint !== "string" || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH) return undefined;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return undefined;
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.port !== "" ||
    url.hash !== ""
  ) return undefined;

  const hostname = url.hostname.toLowerCase();
  if (hostname === "fcm.googleapis.com") return "google_fcm";
  if (hostname === "updates.push.services.mozilla.com") return "mozilla_autopush";
  if (isVendorSubdomain(hostname, "push.apple.com")) return "apple_web_push";
  if (
    isVendorSubdomain(hostname, "notify.windows.com") ||
    isVendorSubdomain(hostname, "wns.windows.com")
  ) return "microsoft_wns";
  return undefined;
}

function endpointFailure(endpoint: unknown): WebPushSubscriptionValidationResult {
  if (typeof endpoint !== "string" || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH) {
    return failure("invalid_endpoint", "The browser push endpoint is invalid.");
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return failure("invalid_endpoint", "The browser push endpoint is invalid.");
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.port !== "" ||
    url.hash !== ""
  ) return failure("invalid_endpoint", "The browser push endpoint must use a standard credential-free HTTPS origin.");
  return failure("unsupported_push_service", "The browser push endpoint is not from a supported push service.");
}

export function validateWebPushSubscription(value: unknown): WebPushSubscriptionValidationResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return failure("invalid_subscription", "A complete browser push subscription is required.");
  }
  const input = value as Record<string, unknown>;
  const pushService = classifyBrowserPushEndpoint(input.endpoint);
  if (!pushService) return endpointFailure(input.endpoint);

  const expirationTime = input.expirationTime === undefined ? null : input.expirationTime;
  if (
    expirationTime !== null &&
    (typeof expirationTime !== "number" || !Number.isFinite(expirationTime) || expirationTime < 0)
  ) return failure("invalid_expiration", "The browser push subscription expiration is invalid.");

  if (!input.keys || typeof input.keys !== "object" || Array.isArray(input.keys)) {
    return failure("invalid_subscription", "A complete browser push subscription is required.");
  }
  const keys = input.keys as Record<string, unknown>;
  if (!isValidWebPushP256dh(keys.p256dh)) {
    return failure("invalid_p256dh", "The browser push encryption public key is invalid.");
  }
  if (!isValidWebPushAuthSecret(keys.auth)) {
    return failure("invalid_auth", "The browser push authentication secret is invalid.");
  }

  return {
    ok: true,
    value: {
      endpoint: new URL(input.endpoint as string).href,
      expirationTime,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
      pushService,
    },
  };
}

function boundedMetadata(value: unknown, maximum: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= maximum ? normalized : undefined;
}

export function sanitizeStoredWebPushSubscriptions(
  value: unknown,
  maximum = 5,
): SanitizedStoredWebPushSubscription[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const input = candidate as Record<string, unknown>;
    const validated = validateWebPushSubscription(input);
    const id = boundedMetadata(input.id, 128);
    const installationId = input.installationId === undefined
      ? undefined
      : boundedMetadata(input.installationId, 128);
    const createdAt = boundedMetadata(input.createdAt, 64);
    const updatedAt = boundedMetadata(input.updatedAt, 64);
    if (
      !validated.ok
      || !id
      || (input.installationId !== undefined && !installationId)
      || !createdAt
      || !updatedAt
      || !Number.isFinite(Date.parse(createdAt))
      || !Number.isFinite(Date.parse(updatedAt))
    ) return [];
    const userAgent = boundedMetadata(input.userAgent, 512);
    return [{
      id,
      ...(installationId ? { installationId } : {}),
      endpoint: validated.value.endpoint,
      expirationTime: validated.value.expirationTime,
      keys: validated.value.keys,
      createdAt,
      updatedAt,
      ...(userAgent ? { userAgent } : {}),
    }];
  }).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id))
    .slice(0, Math.max(0, maximum));
}
