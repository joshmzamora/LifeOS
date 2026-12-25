"use client";

/**
 * The app's side of "Lock with Face ID" (docs/PROFILE_LOCK.md). The sign-in itself is a cookie that
 * scripts can't read, so the app only learns from the server whether this device is signed in.
 */
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { TODO_PROFILE_HEADER, activeTodoWorkspaceId } from "@/lib/storage/profile-todos-routing";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import type { LockStatus } from "./protocol";

/** This device signed in or out, or the lock changed: read the list and the lock again. */
export const LOCK_CHANGED_EVENT = "pod:lock-changed";

class LockError extends Error {
  constructor(message: string, readonly needsUnlock: boolean) { super(message); }
}

async function ask<T>(body?: Record<string, unknown>): Promise<T> {
  const storage = profileLocalStorage();
  let response: Response;
  try {
    response = await fetch("/api/profile-lock", {
      method: body ? "POST" : "GET", cache: "no-store", signal: AbortSignal.timeout(15_000),
      headers: {
        "content-type": "application/json",
        [TODO_PROFILE_HEADER]: resolvePersonalProfile(storage)?.id ?? "none",
        [WORKSPACE_HEADER]: activeTodoWorkspaceId(storage, getWorkspaceId()),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new LockError("Pod can’t reach the server. Try again when you’re online.", false);
  }
  const answer = await response.json().catch(() => null) as { error?: unknown; unlock?: unknown } | null;
  if (!response.ok || !answer) throw new LockError(typeof answer?.error === "string" ? answer.error : "That didn’t work. Try again.", answer?.unlock === true);
  return answer as T;
}

const announce = () => window.dispatchEvent(new Event(LOCK_CHANGED_EVENT));
export const readLockStatus = () => ask<LockStatus>();

const toBytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (letter) => letter.charCodeAt(0));
const toText = (buffer: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

type Descriptor = Omit<PublicKeyCredentialDescriptor, "id"> & { id: string };
type CreateOptions = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & { challenge: string; user: { id: string; name: string; displayName: string }; excludeCredentials?: Descriptor[] };
type GetOptions = Omit<PublicKeyCredentialRequestOptions, "challenge" | "allowCredentials"> & { challenge: string };

/** Older Safari has passkeys but not the browser's own JSON conversion, so both ways are written out. */
export async function makePasskey(options: CreateOptions): Promise<object> {
  const made = await prompt(() => navigator.credentials.create({ publicKey: {
    ...options, challenge: toBytes(options.challenge), user: { ...options.user, id: toBytes(options.user.id) },
    excludeCredentials: options.excludeCredentials?.map((item) => ({ ...item, id: toBytes(item.id) })),
  } }));
  const response = made.response as AuthenticatorAttestationResponse;
  return { id: made.id, rawId: toText(made.rawId), type: made.type, clientExtensionResults: {}, response: {
    clientDataJSON: toText(response.clientDataJSON), attestationObject: toText(response.attestationObject), transports: response.getTransports?.() ?? [],
  } };
}

async function answerWithPasskey(options: GetOptions): Promise<object> {
  const used = await prompt(() => navigator.credentials.get({ publicKey: { ...options, challenge: toBytes(options.challenge), allowCredentials: [] } }));
  const response = used.response as AuthenticatorAssertionResponse;
  return { id: used.id, rawId: toText(used.rawId), type: used.type, clientExtensionResults: {}, response: {
    clientDataJSON: toText(response.clientDataJSON), authenticatorData: toText(response.authenticatorData), signature: toText(response.signature),
    ...(response.userHandle ? { userHandle: toText(response.userHandle) } : {}),
  } };
}

async function prompt(run: () => Promise<Credential | null>): Promise<PublicKeyCredential> {
  if (typeof PublicKeyCredential === "undefined") throw new LockError("This browser can’t use passkeys.", false);
  try {
    const credential = await run();
    if (credential) return credential as PublicKeyCredential;
  } catch (error) {
    if ((error as DOMException).name === "InvalidStateError") throw new LockError("This device already has a passkey for this list.", false);
  }
  // Closed, timed out, or no passkey here: browsers don't say which.
  throw new LockError("Face ID didn’t finish. Try again.", false);
}

export async function unlockDevice(): Promise<void> {
  await ask({ action: "unlock", credential: await answerWithPasskey(await ask<GetOptions>({ action: "unlock-options" })) });
  announce();
}

/** Changing the lock needs Face ID from the last few minutes, so ask for it only when the server does. */
export async function withFaceId<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof LockError) || !error.needsUnlock) throw error;
    await unlockDevice();
    return run();
  }
}

export async function startLock(): Promise<{ code: string; draft: string }> {
  const options = await ask<CreateOptions>({ action: "start-options" });
  return ask({ action: "start", credential: await makePasskey(options) });
}
/** On this device: the start of the lock it set up, and the end of one the person has heard about. */
const MINE_KEY = "lifeos.profile-lock.mine.v1";
const SEEN_ENDED_KEY = "lifeos.profile-lock.ended-seen.v1";
function remembered(key: string): number | null {
  try { return Number(profileLocalStorage().getItem(key)) || null; } catch { return null; }
}
function remember(key: string, time: number): void {
  try { profileLocalStorage().setItem(key, String(time)); } catch { /* The notice shows again next time. */ }
}
/** This device set up a lock, and the one that waits now is another. */
export const isAnotherLock = (startsAt: number) => { const mine = remembered(MINE_KEY); return mine !== null && mine !== startsAt; };
export const hasSeenEnded = (at: number) => remembered(SEEN_ENDED_KEY) === at;
export const seeEnded = (at: number) => remember(SEEN_ENDED_KEY, at);

export async function confirmStart(made: { code: string; draft?: string }): Promise<void> {
  const { startsAt } = await ask<{ startsAt: number }>({ action: "start-confirm", ...made });
  remember(MINE_KEY, startsAt);
  announce();
}
/** The person who stops it knows, so only the other devices are told. */
export async function stopLock(): Promise<void> {
  const { endedAt } = await ask<{ endedAt: number }>({ action: "cancel" });
  seeEnded(endedAt);
  announce();
}
export async function addPasskey(): Promise<void> {
  const options = await withFaceId(() => ask<CreateOptions>({ action: "add-options" }));
  await ask({ action: "add", credential: await makePasskey(options) });
}
export const newCode = () => withFaceId(() => ask<{ code: string }>({ action: "code" }));

/** The rest: one request, then everything on this page reads the lock again. */
export async function changeLock(action: "recover" | "remove-passkey" | "code-confirm" | "sign-out" | "turn-off", body: Record<string, unknown> = {}): Promise<void> {
  const send = () => ask({ action, ...body });
  await (action === "remove-passkey" || action === "turn-off" || action === "code-confirm" ? withFaceId(send) : send());
  announce();
}
