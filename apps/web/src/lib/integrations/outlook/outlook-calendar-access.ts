"use client";

const AUTHORITY = "https://login.microsoftonline.com/common/oauth2/v2.0";
const GRAPH_ROOT = "https://graph.microsoft.com/v1.0";
const CONFIG_ENDPOINT = "/api/integrations/outlook/config";
const SCOPES = [
  "openid",
  "profile",
  "offline_access",
  "https://graph.microsoft.com/Calendars.ReadBasic",
] as const;

const TOKEN_STORAGE_KEY = "lifeos.outlook.calendar.tokens.v1";
const OAUTH_STORAGE_KEY = "lifeos.outlook.calendar.oauth.v1";
const OAUTH_STATE_MAX_AGE_MS = 15 * 60 * 1000;
const MAX_CALENDARS = 25;
const PAGE_SIZE = 100;
const MAX_PAGES = 3;

export interface OutlookCalendarConnectionState {
  configured: boolean;
  connected: boolean;
  accountLabel?: string;
}

export interface OutlookCalendarChoice {
  id: string;
  name: string;
}

export interface OutlookCalendarEvent {
  id: string;
  calendarId: string;
  calendarName: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
}

interface StoredTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  accountLabel?: string;
}

interface PendingOAuth {
  verifier: string;
  state: string;
  redirectUri: string;
  createdAt: number;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
  error?: string;
  error_description?: string;
}

interface OutlookDeploymentConfig {
  configured?: unknown;
  clientId?: unknown;
}

let cachedClientId = process.env.NEXT_PUBLIC_MICROSOFT_CLIENT_ID?.trim() ?? "";

async function clientId(): Promise<string> {
  if (cachedClientId) return cachedClientId;

  let response: Response;
  try {
    response = await fetch(CONFIG_ENDPOINT, { cache: "no-store" });
  } catch {
    throw new Error("LifeOS could not load Outlook Fast Sync configuration.");
  }

  if (!response.ok) throw new Error("LifeOS could not load Outlook Fast Sync configuration.");
  const body = await response.json() as OutlookDeploymentConfig;
  const id = typeof body.clientId === "string" ? body.clientId.trim() : "";
  if (!id) throw new Error("Outlook Fast Sync has not been enabled for this LifeOS deployment yet.");
  cachedClientId = id;
  return id;
}

function storageAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readJson<T>(key: string): T | null {
  if (!storageAvailable()) return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : null;
  } catch {
    return null;
  }
}

function base64Url(data: Uint8Array): string {
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomUrlSafe(bytes: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function sha256UrlSafe(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

function accountLabelFromIdToken(idToken?: string): string | undefined {
  if (!idToken) return undefined;
  try {
    const payload = idToken.split(".")[1];
    if (!payload) return undefined;
    const padded = payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const decoded = JSON.parse(atob(padded)) as { preferred_username?: unknown; name?: unknown };
    if (typeof decoded.preferred_username === "string" && decoded.preferred_username.trim()) return decoded.preferred_username.trim();
    if (typeof decoded.name === "string" && decoded.name.trim()) return decoded.name.trim();
  } catch {
    return undefined;
  }
  return undefined;
}

function readTokens(): StoredTokens | null {
  const value = readJson<StoredTokens>(TOKEN_STORAGE_KEY);
  return value && typeof value.accessToken === "string" && typeof value.expiresAt === "number" ? value : null;
}

function saveTokens(response: TokenResponse, previous?: StoredTokens | null): StoredTokens {
  if (!response.access_token) throw new Error(response.error_description || response.error || "Microsoft did not return an access token.");
  const next: StoredTokens = {
    accessToken: response.access_token,
    refreshToken: response.refresh_token ?? previous?.refreshToken,
    expiresAt: Date.now() + Math.max(60, response.expires_in ?? 3600) * 1000,
    accountLabel: accountLabelFromIdToken(response.id_token) ?? previous?.accountLabel,
  };
  window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(next));
  return next;
}

async function tokenRequest(params: URLSearchParams): Promise<TokenResponse> {
  const response = await fetch(`${AUTHORITY}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: params,
  });
  const body = await response.json() as TokenResponse;
  if (!response.ok || !body.access_token) throw new Error(body.error_description || body.error || `Microsoft sign-in failed with ${response.status}.`);
  return body;
}

function redirectUri(): string {
  return `${window.location.origin}/`;
}

function cleanupOAuthQuery(): void {
  const url = new URL(window.location.href);
  for (const key of ["code", "state", "session_state", "error", "error_description", "error_uri"]) url.searchParams.delete(key);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export function getOutlookCalendarConnectionState(): OutlookCalendarConnectionState {
  const tokens = readTokens();
  return {
    // Outlook support is a LifeOS capability. Deployment configuration is
    // resolved internally only when a connection is started.
    configured: true,
    connected: Boolean(tokens?.accessToken),
    ...(tokens?.accountLabel ? { accountLabel: tokens.accountLabel } : {}),
  };
}

export async function beginOutlookCalendarAuthorization(): Promise<void> {
  let id: string;
  try {
    id = await clientId();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Outlook Fast Sync is unavailable right now.";
    window.alert(message);
    return;
  }

  const pending: PendingOAuth = {
    verifier: randomUrlSafe(48),
    state: randomUrlSafe(24),
    redirectUri: redirectUri(),
    createdAt: Date.now(),
  };
  window.localStorage.setItem(OAUTH_STORAGE_KEY, JSON.stringify(pending));
  const challenge = await sha256UrlSafe(pending.verifier);
  const url = new URL(`${AUTHORITY}/authorize`);
  url.searchParams.set("client_id", id);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", pending.redirectUri);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("state", pending.state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  window.location.assign(url.toString());
}

export async function completeOutlookCalendarAuthorization(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (!code && !oauthError) return false;

  try {
    if (oauthError) throw new Error(oauthError);
    const pending = readJson<PendingOAuth>(OAUTH_STORAGE_KEY);
    if (!code || !pending || !returnedState || pending.state !== returnedState || Date.now() - pending.createdAt > OAUTH_STATE_MAX_AGE_MS) {
      throw new Error("Microsoft sign-in could not be verified. Connect Outlook again.");
    }
    const id = await clientId();
    const body = await tokenRequest(new URLSearchParams({
      client_id: id,
      grant_type: "authorization_code",
      code,
      redirect_uri: pending.redirectUri,
      code_verifier: pending.verifier,
      scope: SCOPES.join(" "),
    }));
    saveTokens(body, readTokens());
    return true;
  } finally {
    window.localStorage.removeItem(OAUTH_STORAGE_KEY);
    cleanupOAuthQuery();
  }
}

export function disconnectOutlookCalendar(): void {
  if (!storageAvailable()) return;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  window.localStorage.removeItem(OAUTH_STORAGE_KEY);
}

async function accessToken(forceRefresh = false): Promise<string> {
  const id = await clientId();
  const previous = readTokens();
  if (!previous) throw new Error("Connect Outlook before reading calendars.");
  if (!forceRefresh && previous.expiresAt > Date.now() + 60_000) return previous.accessToken;
  if (!previous.refreshToken) {
    disconnectOutlookCalendar();
    throw new Error("Your Outlook session expired. Connect Outlook again.");
  }
  try {
    const body = await tokenRequest(new URLSearchParams({
      client_id: id,
      grant_type: "refresh_token",
      refresh_token: previous.refreshToken,
      scope: SCOPES.join(" "),
    }));
    return saveTokens(body, previous).accessToken;
  } catch (error) {
    disconnectOutlookCalendar();
    throw error;
  }
}

async function graphFetch(url: string): Promise<Response> {
  let token = await accessToken();
  let response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (response.status === 401) {
    token = await accessToken(true);
    response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  }
  if (!response.ok) {
    let message = `Microsoft Graph request failed with ${response.status}.`;
    try {
      const body = await response.json() as { error?: { message?: unknown } };
      if (typeof body.error?.message === "string" && body.error.message.trim()) message = body.error.message.trim();
    } catch {
      // Keep the status fallback.
    }
    throw new Error(message);
  }
  return response;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function listOutlookCalendars(): Promise<OutlookCalendarChoice[]> {
  const url = new URL(`${GRAPH_ROOT}/me/calendars`);
  url.searchParams.set("$select", "id,name");
  url.searchParams.set("$top", String(MAX_CALENDARS));
  const response = await graphFetch(url.toString());
  const body = await response.json() as { value?: Array<{ id?: unknown; name?: unknown }> };
  if (!Array.isArray(body.value)) return [];
  return body.value.flatMap((item) => {
    const id = text(item.id);
    const name = text(item.name) || "Outlook";
    return id && !/^LifeOS\s*-\s*/i.test(name) ? [{ id, name }] : [];
  }).slice(0, MAX_CALENDARS);
}

function normalizeGraphDate(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = text((value as { dateTime?: unknown }).dateTime);
  if (!raw) return null;
  const parsed = new Date(/(?:Z|[+-]\d\d:\d\d)$/i.test(raw) ? raw : `${raw}Z`);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
}

async function fetchCalendarWindow(calendar: OutlookCalendarChoice, start: string, end: string): Promise<OutlookCalendarEvent[]> {
  const url = new URL(`${GRAPH_ROOT}/me/calendars/${encodeURIComponent(calendar.id)}/calendarView`);
  url.searchParams.set("startDateTime", start);
  url.searchParams.set("endDateTime", end);
  url.searchParams.set("$select", "id,subject,start,end,isAllDay,isCancelled,location");
  url.searchParams.set("$top", String(PAGE_SIZE));

  const events: OutlookCalendarEvent[] = [];
  let next: string | null = url.toString();
  let pages = 0;
  while (next && pages < MAX_PAGES) {
    pages += 1;
    const response = await graphFetch(next);
    const body = await response.json() as {
      value?: Array<{
        id?: unknown;
        subject?: unknown;
        start?: unknown;
        end?: unknown;
        isAllDay?: unknown;
        isCancelled?: unknown;
        location?: unknown;
      }>;
      "@odata.nextLink"?: unknown;
    };
    for (const item of body.value ?? []) {
      if (item.isCancelled === true) continue;
      const id = text(item.id);
      const startValue = normalizeGraphDate(item.start);
      const endValue = normalizeGraphDate(item.end);
      if (!id || !startValue || !endValue) continue;
      const location = item.location && typeof item.location === "object" && !Array.isArray(item.location)
        ? text((item.location as { displayName?: unknown }).displayName)
        : "";
      events.push({
        id,
        calendarId: calendar.id,
        calendarName: calendar.name,
        title: text(item.subject) || "Untitled event",
        start: startValue,
        end: endValue,
        allDay: item.isAllDay === true,
        ...(location ? { location } : {}),
      });
    }
    next = text(body["@odata.nextLink"]) || null;
  }
  return events;
}

export async function fetchSelectedOutlookEvents(calendarIds: string[], start: Date, end: Date): Promise<OutlookCalendarEvent[]> {
  if (calendarIds.length === 0) return [];
  const calendars = await listOutlookCalendars();
  const selected = calendars.filter((calendar) => calendarIds.includes(calendar.id));
  const groups = await Promise.all(selected.map((calendar) => fetchCalendarWindow(calendar, start.toISOString(), end.toISOString())));
  return groups.flat().sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
