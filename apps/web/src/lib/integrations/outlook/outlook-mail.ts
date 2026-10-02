import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { graphFetch } from "./outlook";

const GRAPH_ROOT = "https://graph.microsoft.com/v1.0";
const MAIL_STORAGE_KEY = "lifeos.outlook.mail.v1";
const MAX_MAIL_MESSAGES = 50;

export const OUTLOOK_MAIL_UPDATED_EVENT = "lifeos:outlook-mail-updated";

export type OutlookMailImportance = "low" | "normal" | "high";

export interface OutlookMailMessage {
  id: string;
  subject: string;
  senderName?: string;
  senderAddress?: string;
  receivedAt: string;
  isRead: boolean;
  importance: OutlookMailImportance;
  hasAttachments: boolean;
  webLink?: string;
}

export interface OutlookMailSyncState {
  version: 1;
  syncedAt: string;
  messages: OutlookMailMessage[];
}

interface GraphEmailAddress {
  name?: unknown;
  address?: unknown;
}

interface GraphRecipient {
  emailAddress?: unknown;
}

interface GraphMessage {
  id?: unknown;
  subject?: unknown;
  from?: unknown;
  receivedDateTime?: unknown;
  isRead?: unknown;
  importance?: unknown;
  hasAttachments?: unknown;
  webLink?: unknown;
}

interface GraphCollection<T> {
  value?: T[];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function sender(value: unknown): { name?: string; address?: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const recipient = value as GraphRecipient;
  if (!recipient.emailAddress || typeof recipient.emailAddress !== "object" || Array.isArray(recipient.emailAddress)) return {};
  const address = recipient.emailAddress as GraphEmailAddress;
  const name = text(address.name);
  const email = text(address.address);
  return {
    ...(name ? { name } : {}),
    ...(email ? { address: email } : {}),
  };
}

function importance(value: unknown): OutlookMailImportance {
  return value === "low" || value === "high" ? value : "normal";
}

export function normalizeOutlookGraphMessage(value: unknown): OutlookMailMessage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const message = value as GraphMessage;
  const id = text(message.id);
  const receivedRaw = text(message.receivedDateTime);
  const received = new Date(receivedRaw);
  if (!id || !receivedRaw || !Number.isFinite(received.getTime())) return null;
  const from = sender(message.from);
  const webLink = text(message.webLink);
  return {
    id,
    subject: text(message.subject) || "(No subject)",
    ...(from.name ? { senderName: from.name } : {}),
    ...(from.address ? { senderAddress: from.address } : {}),
    receivedAt: received.toISOString(),
    isRead: message.isRead === true,
    importance: importance(message.importance),
    hasAttachments: message.hasAttachments === true,
    ...(webLink ? { webLink } : {}),
  };
}

function localStorageOrNull(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return profileLocalStorage();
  } catch {
    return null;
  }
}

export function readOutlookMailSyncState(): OutlookMailSyncState | null {
  const storage = localStorageOrNull();
  if (!storage) return null;
  try {
    const raw = storage.getItem(MAIL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OutlookMailSyncState>;
    if (parsed.version !== 1 || typeof parsed.syncedAt !== "string" || !Array.isArray(parsed.messages)) return null;
    const messages = parsed.messages.flatMap((value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return [];
      const item = value as Partial<OutlookMailMessage>;
      if (typeof item.id !== "string" || typeof item.subject !== "string" || typeof item.receivedAt !== "string") return [];
      const date = new Date(item.receivedAt);
      if (!Number.isFinite(date.getTime())) return [];
      return [{
        id: item.id,
        subject: item.subject,
        ...(typeof item.senderName === "string" ? { senderName: item.senderName } : {}),
        ...(typeof item.senderAddress === "string" ? { senderAddress: item.senderAddress } : {}),
        receivedAt: date.toISOString(),
        isRead: item.isRead === true,
        importance: importance(item.importance),
        hasAttachments: item.hasAttachments === true,
        ...(typeof item.webLink === "string" ? { webLink: item.webLink } : {}),
      } satisfies OutlookMailMessage];
    }).slice(0, MAX_MAIL_MESSAGES);
    return { version: 1, syncedAt: parsed.syncedAt, messages };
  } catch {
    return null;
  }
}

export function saveOutlookMailSyncState(state: OutlookMailSyncState): void {
  const storage = localStorageOrNull();
  if (!storage) return;
  try {
    storage.setItem(MAIL_STORAGE_KEY, JSON.stringify({
      ...state,
      messages: state.messages.slice(0, MAX_MAIL_MESSAGES),
    }));
  } catch {
    // Keep the freshly fetched state usable in memory when browser persistence is unavailable.
  }
}

export function clearOutlookMailSyncState(): void {
  const storage = localStorageOrNull();
  if (storage) {
    try {
      storage.removeItem(MAIL_STORAGE_KEY);
    } catch {
      // Cache cleanup is best-effort and should not break disconnect/reset flows.
    }
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OUTLOOK_MAIL_UPDATED_EVENT));
}

export async function fetchOutlookInboxMessages(): Promise<OutlookMailMessage[]> {
  const url = new URL(`${GRAPH_ROOT}/me/mailFolders/inbox/messages`);
  url.searchParams.set("$select", "id,subject,from,receivedDateTime,isRead,importance,hasAttachments,webLink");
  url.searchParams.set("$orderby", "receivedDateTime desc");
  url.searchParams.set("$top", String(MAX_MAIL_MESSAGES));
  const response = await graphFetch(url.toString());
  const body = (await response.json()) as GraphCollection<GraphMessage>;
  if (!Array.isArray(body.value)) return [];
  const seen = new Set<string>();
  return body.value.flatMap((value) => {
    const normalized = normalizeOutlookGraphMessage(value);
    if (!normalized || seen.has(normalized.id)) return [];
    seen.add(normalized.id);
    return [normalized];
  }).sort((left, right) => right.receivedAt.localeCompare(left.receivedAt));
}

export async function syncOutlookInboxMail(now = new Date()): Promise<OutlookMailSyncState> {
  const state: OutlookMailSyncState = {
    version: 1,
    syncedAt: now.toISOString(),
    messages: await fetchOutlookInboxMessages(),
  };
  saveOutlookMailSyncState(state);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OUTLOOK_MAIL_UPDATED_EVENT));
  return state;
}

export function outlookMailUnreadCount(state: OutlookMailSyncState | null): number {
  return state?.messages.reduce((count, message) => count + (message.isRead ? 0 : 1), 0) ?? 0;
}
