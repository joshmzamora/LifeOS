import { profileLocalStorage } from "@/lib/storage/profile-storage";
import type { Event as LifeOSEvent } from "@lifeos/core";
import type { LifeOSCommand } from "@lifeos/commands";

const AUTHORITY = "https://login.microsoftonline.com/common/oauth2/v2.0";
const GRAPH_ROOT = "https://graph.microsoft.com/v1.0";
const SCOPES = [
  "openid",
  "profile",
  "offline_access",
  "https://graph.microsoft.com/Calendars.ReadBasic",
  "https://graph.microsoft.com/Mail.ReadBasic",
] as const;

const TOKEN_STORAGE_KEY = "lifeos.outlook.tokens.v1";
const OAUTH_STORAGE_KEY = "lifeos.outlook.oauth.v1";
const SYNC_STORAGE_KEY = "lifeos.outlook.sync.v1";
const OUTLOOK_MARKER_PREFIX = "Outlook event ID: ";
const MAX_CALENDARS = 25;
const MAX_PAGES_PER_CALENDAR = 5;
const MAX_SYNC_EVENTS = 1_000;
const PAGE_SIZE = 100;
const OAUTH_STATE_MAX_AGE_MS = 15 * 60 * 1000;

export interface OutlookConnectionState {
  configured: boolean;
  connected: boolean;
  accountLabel?: string;
  expiresAt?: number;
}

export interface OutlookSyncSummary {
  syncedAt: string;
  calendars: number;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
}

export interface OutlookEventCandidate {
  externalId: string;
  calendarId: string;
  calendarName: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  webLink?: string;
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

interface GraphCalendar {
  id?: unknown;
  name?: unknown;
}

interface GraphDateTime {
  dateTime?: unknown;
  timeZone?: unknown;
}

interface GraphEvent {
  id?: unknown;
  subject?: unknown;
  start?: unknown;
  end?: unknown;
  isAllDay?: unknown;
  isCancelled?: unknown;
  location?: unknown;
  webLink?: unknown;
}

interface GraphCollection<T> {
  value?: T[];
  "@odata.nextLink"?: unknown;
}

function clientId(): string {
  return process.env.NEXT_PUBLIC_MICROSOFT_CLIENT_ID?.trim() ?? "";
}

function storageAvailable(): boolean {
  return typeof window !== "undefined" && typeof profileLocalStorage() !== "undefined";
}

function readJson<T>(storage: Storage, key: string): T | null {
  try {
    const value = storage.getItem(key);
    if (!value) return null;
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function randomUrlSafe(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return base64Url(data);
}

function base64Url(data: Uint8Array): string {
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256UrlSafe(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

function accountLabelFromIdToken(idToken: string | undefined): string | undefined {
  if (!idToken) return undefined;
  try {
    const payload = idToken.split(".")[1];
    if (!payload) return undefined;
    const padded = payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const decoded = JSON.parse(atob(padded)) as { preferred_username?: unknown; name?: unknown };
    if (typeof decoded.preferred_username === "string" && decoded.preferred_username.trim()) {
      return decoded.preferred_username.trim();
    }
    if (typeof decoded.name === "string" && decoded.name.trim()) return decoded.name.trim();
  } catch {
    // The account label is display-only. Token validation remains Microsoft's responsibility.
  }
  return undefined;
}

function readTokens(): StoredTokens | null {
  if (!storageAvailable()) return null;
  const tokens = readJson<StoredTokens>(profileLocalStorage(), TOKEN_STORAGE_KEY);
  if (!tokens || typeof tokens.accessToken !== "string" || typeof tokens.expiresAt !== "number") return null;
  return tokens;
}

function saveTokens(response: TokenResponse, previous?: StoredTokens | null): StoredTokens {
  if (!response.access_token) {
    throw new Error(response.error_description || response.error || "Microsoft did not return an access token.");
  }
  const next: StoredTokens = {
    accessToken: response.access_token,
    refreshToken: response.refresh_token ?? previous?.refreshToken,
    expiresAt: Date.now() + Math.max(60, response.expires_in ?? 3600) * 1000,
    accountLabel: accountLabelFromIdToken(response.id_token) ?? previous?.accountLabel,
  };
  profileLocalStorage().setItem(TOKEN_STORAGE_KEY, JSON.stringify(next));
  return next;
}

async function tokenRequest(params: URLSearchParams): Promise<TokenResponse> {
  const response = await fetch(`${AUTHORITY}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: params,
  });
  const body = (await response.json()) as TokenResponse;
  if (!response.ok || !body.access_token) {
    throw new Error(body.error_description || body.error || `Microsoft sign-in failed with ${response.status}.`);
  }
  return body;
}

function redirectUri(): string {
  return `${window.location.origin}/`;
}

function cleanupOAuthQuery(): void {
  const url = new URL(window.location.href);
  for (const key of ["code", "state", "session_state", "error", "error_description", "error_uri"]) {
    url.searchParams.delete(key);
  }
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export function getOutlookConnectionState(): OutlookConnectionState {
  const configured = Boolean(clientId());
  const tokens = readTokens();
  return {
    configured,
    connected: configured && Boolean(tokens?.accessToken),
    ...(tokens?.accountLabel ? { accountLabel: tokens.accountLabel } : {}),
    ...(tokens?.expiresAt ? { expiresAt: tokens.expiresAt } : {}),
  };
}

export async function beginOutlookAuthorization(): Promise<void> {
  const id = clientId();
  if (!id) throw new Error("Outlook sync needs NEXT_PUBLIC_MICROSOFT_CLIENT_ID configured for LifeOS.");
  const verifier = randomUrlSafe(48);
  const state = randomUrlSafe(24);
  const pending: PendingOAuth = {
    verifier,
    state,
    redirectUri: redirectUri(),
    createdAt: Date.now(),
  };
  profileLocalStorage().setItem(OAUTH_STORAGE_KEY, JSON.stringify(pending));
  const challenge = await sha256UrlSafe(verifier);
  const url = new URL(`${AUTHORITY}/authorize`);
  url.searchParams.set("client_id", id);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", pending.redirectUri);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  window.location.assign(url.toString());
}

export async function completeOutlookAuthorization(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (!code && !oauthError) return false;

  try {
    if (oauthError) throw new Error(oauthError);
    if (!code) throw new Error("Microsoft sign-in did not return an authorization code.");
    const pending = readJson<PendingOAuth>(profileLocalStorage(), OAUTH_STORAGE_KEY);
    if (
      !pending
      || !returnedState
      || pending.state !== returnedState
      || typeof pending.createdAt !== "number"
      || Date.now() - pending.createdAt > OAUTH_STATE_MAX_AGE_MS
    ) {
      throw new Error("Microsoft sign-in could not be verified. Start the Outlook connection again.");
    }
    const id = clientId();
    if (!id) throw new Error("Outlook sync is not configured on this LifeOS deployment.");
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
    profileLocalStorage().removeItem(OAUTH_STORAGE_KEY);
    cleanupOAuthQuery();
  }
}

async function refreshAccessToken(): Promise<string> {
  const id = clientId();
  const previous = readTokens();
  if (!id || !previous?.refreshToken) {
    disconnectOutlook();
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
    disconnectOutlook();
    throw error;
  }
}

async function accessToken(forceRefresh = false): Promise<string> {
  const tokens = readTokens();
  if (!tokens) throw new Error("Connect Outlook before syncing your calendar or email.");
  if (!forceRefresh && tokens.expiresAt > Date.now() + 60_000) return tokens.accessToken;
  return refreshAccessToken();
}

export function disconnectOutlook(): void {
  if (typeof window === "undefined") return;
  profileLocalStorage().removeItem(TOKEN_STORAGE_KEY);
  profileLocalStorage().removeItem(OAUTH_STORAGE_KEY);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function outlookCalendarIsLifeOSPublished(calendarName: string): boolean {
  return /^LifeOS\s*-\s*/i.test(calendarName.trim());
}

function graphUtcDateTime(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as GraphDateTime;
  const raw = text(item.dateTime);
  if (!raw) return null;
  const hasOffset = /(?:Z|[+-]\d\d:\d\d)$/i.test(raw);
  const date = new Date(hasOffset ? raw : `${raw}Z`);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString();
}

export function normalizeOutlookGraphEvent(
  value: unknown,
  calendar: { id: string; name: string },
): OutlookEventCandidate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const event = value as GraphEvent;
  const eventId = text(event.id);
  const title = text(event.subject) || "Untitled Outlook event";
  const start = graphUtcDateTime(event.start);
  const end = graphUtcDateTime(event.end);
  if (!eventId || !start || !end || event.isCancelled === true || Date.parse(end) <= Date.parse(start)) return null;
  const location = event.location && typeof event.location === "object" && !Array.isArray(event.location)
    ? text((event.location as { displayName?: unknown }).displayName)
    : "";
  return {
    externalId: eventId,
    calendarId: calendar.id,
    calendarName: calendar.name,
    title,
    start,
    end,
    allDay: event.isAllDay === true,
    ...(location ? { location } : {}),
    ...(text(event.webLink) ? { webLink: text(event.webLink) } : {}),
  };
}

export async function graphFetch(url: string): Promise<Response> {
  let token = await accessToken();
  let response = await fetch(url, {
    headers: {
      authorization: `Bearer ${token}`,
      prefer: 'IdType="ImmutableId"',
    },
  });
  if (response.status === 401) {
    token = await accessToken(true);
    response = await fetch(url, {
      headers: {
        authorization: `Bearer ${token}`,
        prefer: 'IdType="ImmutableId"',
      },
    });
  }
  if (!response.ok) {
    let detail = `Microsoft Graph request failed with ${response.status}.`;
    try {
      const body = (await response.json()) as { error?: { message?: unknown } };
      if (typeof body.error?.message === "string" && body.error.message.trim()) detail = body.error.message.trim();
    } catch {
      // Keep the stable status fallback.
    }
    throw new Error(detail);
  }
  return response;
}

async function fetchCalendars(): Promise<Array<{ id: string; name: string }>> {
  const url = new URL(`${GRAPH_ROOT}/me/calendars`);
  url.searchParams.set("$select", "id,name");
  url.searchParams.set("$top", String(MAX_CALENDARS));
  const response = await graphFetch(url.toString());
  const body = (await response.json()) as GraphCollection<GraphCalendar>;
  if (!Array.isArray(body.value)) return [];
  return body.value.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const calendar = value as GraphCalendar;
    const id = text(calendar.id);
    if (!id) return [];
    const name = text(calendar.name) || "Outlook";
    if (outlookCalendarIsLifeOSPublished(name)) return [];
    return [{ id, name }];
  }).slice(0, MAX_CALENDARS);
}

async function fetchCalendarEvents(
  calendar: { id: string; name: string },
  start: string,
  end: string,
): Promise<OutlookEventCandidate[]> {
  const first = new URL(`${GRAPH_ROOT}/me/calendars/${encodeURIComponent(calendar.id)}/calendarView`);
  first.searchParams.set("startDateTime", start);
  first.searchParams.set("endDateTime", end);
  first.searchParams.set("$select", "id,subject,start,end,isAllDay,isCancelled,location,webLink");
  first.searchParams.set("$top", String(PAGE_SIZE));
  const events: OutlookEventCandidate[] = [];
  let next: string | null = first.toString();
  let pages = 0;
  while (next && pages < MAX_PAGES_PER_CALENDAR) {
    pages += 1;
    const response = await graphFetch(next);
    const body = (await response.json()) as GraphCollection<GraphEvent>;
    if (Array.isArray(body.value)) {
      for (const value of body.value) {
        const normalized = normalizeOutlookGraphEvent(value, calendar);
        if (normalized) events.push(normalized);
      }
    }
    next = text(body["@odata.nextLink"]) || null;
  }
  return events;
}

export async function fetchOutlookCalendarEvents(now = new Date()): Promise<OutlookEventCandidate[]> {
  const calendars = await fetchCalendars();
  const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const end = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();
  const all: OutlookEventCandidate[] = [];
  for (const calendar of calendars) {
    all.push(...await fetchCalendarEvents(calendar, start, end));
    if (all.length >= MAX_SYNC_EVENTS) break;
  }
  const seen = new Set<string>();
  return all.slice(0, MAX_SYNC_EVENTS).filter((event) => {
    if (seen.has(event.externalId)) return false;
    seen.add(event.externalId);
    return true;
  }).sort((left, right) => left.start.localeCompare(right.start));
}

export function outlookExternalIdFromEvent(event: LifeOSEvent): string | null {
  const notes = event.notes ?? "";
  const line = notes.split(/\r?\n/).find((item) => item.startsWith(OUTLOOK_MARKER_PREFIX));
  return line ? line.slice(OUTLOOK_MARKER_PREFIX.length).trim() || null : null;
}

function createNotes(event: OutlookEventCandidate): string {
  return [
    `${OUTLOOK_MARKER_PREFIX}${event.externalId}`,
    `Outlook calendar: ${event.calendarName}`,
    event.location ? `Location: ${event.location}` : "",
    event.webLink ? `Outlook: ${event.webLink}` : "",
  ].filter(Boolean).join("\n");
}

export function outlookEventIsCurrent(existing: LifeOSEvent, candidate: OutlookEventCandidate): boolean {
  return existing.title === candidate.title
    && existing.start === candidate.start
    && existing.end === candidate.end
    && existing.schedulingType === "fixed"
    && existing.category === "Outlook";
}

export function outlookIntegrationCommand(
  event: OutlookEventCandidate,
  existing?: LifeOSEvent,
  now = new Date().toISOString(),
): LifeOSCommand {
  const summary = existing ? `Update Outlook event “${event.title}”.` : `Add Outlook event “${event.title}”.`;
  return {
    schemaVersion: 1,
    id: `outlook-calendar:${event.externalId}:${existing ? "update" : "create"}:${now}`,
    receivedAt: now,
    input: { modality: "external", text: summary },
    source: {
      clientId: "lifeos-outlook-calendar",
      clientKind: "integration",
      implementation: "microsoft-graph-calendar",
    },
    intent: existing
      ? {
          kind: "update_event",
          eventId: existing.id,
          patch: {
            title: event.title,
            start: event.start,
            end: event.end,
            category: "Outlook",
            schedulingType: "fixed",
          },
        }
      : {
          kind: "create_event",
          event: {
            title: event.title,
            start: event.start,
            end: event.end,
            category: "Outlook",
            schedulingType: "fixed",
            notes: createNotes(event),
          },
        },
    interpretation: {
      summary,
      extracted: [
        { path: "event.externalId", value: event.externalId },
        { path: "event.calendar", value: event.calendarName },
      ],
      missing: [],
      clarifications: [],
    },
  };
}

export function readOutlookSyncSummary(): OutlookSyncSummary | null {
  if (!storageAvailable()) return null;
  return readJson<OutlookSyncSummary>(profileLocalStorage(), SYNC_STORAGE_KEY);
}

export function saveOutlookSyncSummary(summary: OutlookSyncSummary): void {
  if (!storageAvailable()) return;
  profileLocalStorage().setItem(SYNC_STORAGE_KEY, JSON.stringify(summary));
}