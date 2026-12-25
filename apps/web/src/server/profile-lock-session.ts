/**
 * What the Worker adds to a request for one person's list, and the cookie it sets (docs/PROFILE_LOCK.md).
 * The list's own Durable Object decides; nothing here grants anything.
 */
import { sharedTodoWorkspaceForProfile } from "../lib/storage/profile-todos-routing";

/** Internal, between the Worker and the list's object. Never taken from an incoming request. */
export const SESSION_HASH_HEADER = "x-pod-session-hash";
export const RENEW_COOKIE_HEADER = "x-pod-renew-session";
export const SESSION_LIFETIME_MS = 180 * 24 * 3_600_000;

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** `__Host-`: this exact address only, never a neighbor or a parent domain. */
const cookieName = (profile: string) => `__Host-pod-unlock-${profile}`;

/** The profiles that have a shared list, which is what a lock protects. */
export const canLock = (profile: string | null): profile is string => profile !== null && sharedTodoWorkspaceForProfile(profile, "") !== "";

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function newSecret(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function sessionToken(request: Request, profile: string): string | null {
  const name = `${cookieName(profile)}=`;
  const value = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(name))?.slice(name.length);
  return value && TOKEN.test(value) ? value : null;
}

export function sessionCookie(profile: string, token: string | null): string {
  return `${cookieName(profile)}=${token ?? ""}; Path=/; Max-Age=${token ? SESSION_LIFETIME_MS / 1000 : 0}; HttpOnly; Secure; SameSite=Strict`;
}

/** A page that isn't Pod's sent this. Browsers always say which page a change or a live connection
 * comes from; a request that doesn't say isn't from a web page, so it carries nobody's cookie. */
export function isForeignRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  return origin !== null && origin !== new URL(request.url).origin;
}

/** Only the hash travels on, so the object never sees or logs what the cookie holds. Which page asked is
 * decided once, at the Worker's entry (refuseForeignPage): later, Next.js may have rewritten the address. */
export async function sessionHeaders(request: Request, profile: string | null): Promise<Record<string, string>> {
  const token = profile ? sessionToken(request, profile) : null;
  return token ? { [SESSION_HASH_HEADER]: await sha256(token) } : {};
}

/** Lengthens the cookie when the object asks for it, so a device in use stays signed in. */
export function withRenewedSession(request: Request, profile: string | null, response: Response): Response {
  if (!response.headers.has(RENEW_COOKIE_HEADER)) return response;
  const headers = new Headers(response.headers);
  headers.delete(RENEW_COOKIE_HEADER);
  const token = profile && sessionToken(request, profile);
  if (profile && token) headers.append("set-cookie", sessionCookie(profile, token));
  return new Response(response.body, { status: response.status, headers });
}
