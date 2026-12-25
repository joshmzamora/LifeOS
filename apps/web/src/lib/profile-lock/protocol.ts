/**
 * Names and shapes shared by the app and the Worker for "Lock with Face ID" (docs/PROFILE_LOCK.md).
 */
import { DEVICE_LINK_ALPHABET } from "../storage/device-link-code";

/** On an answer that contains the list, while a lock waits to start and this device hasn't signed in:
 * the time it starts, and the kind of device that asked. Older versions of the app ignore it. */
export const LOCK_NOTICE_HEADER = "x-pod-lock";

export interface LockNotice { startsAt: number; askedOn: string }

export function writeLockNotice({ startsAt, askedOn }: LockNotice): string {
  return `${startsAt} ${askedOn}`;
}

export function readLockNotice(value: string | null): LockNotice | null {
  const match = /^(\d{12,14}) ([\w ]{1,40})$/.exec(value ?? "");
  return match ? { startsAt: Number(match[1]), askedOn: match[2] } : null;
}

/** On the same answers, for a while after a lock was stopped or reset: when, how, and the kind of device. */
export const LOCK_ENDED_HEADER = "x-pod-lock-ended";

export interface LockEnded { how: "cancelled" | "reset"; on?: string; at: number }

export function writeLockEnded({ how, on, at }: LockEnded): string {
  return [at, how, on].filter(Boolean).join(" ");
}

export function readLockEnded(value: string | null): LockEnded | null {
  const match = /^(\d{12,14}) (cancelled|reset)(?: ([\w ]{1,40}))?$/.exec(value ?? "");
  return match ? { at: Number(match[1]), how: match[2] as LockEnded["how"], ...(match[3] ? { on: match[3] } : {}) } : null;
}

export interface LockDevice { id: string; label: string; lastUsed: number; current: boolean }
export interface LockPasskey { id: string; label: string; addedAt: number; here: boolean }

export interface LockStatus {
  state: "off" | "waiting" | "on";
  signedIn: boolean;
  startsAt?: number;
  askedOn?: string;
  /** Why it is off, when a lock ended without its owner turning it off. */
  ended?: LockEnded;
  /** Only for a signed-in device. */
  devices?: LockDevice[];
  passkeys?: LockPasskey[];
}

/** Five random bits a character, 100 in all. */
const CODE_LENGTH = 20;

export function newRecoveryCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (byte) => DEVICE_LINK_ALPHABET[byte % DEVICE_LINK_ALPHABET.length]).join("");
}

export function normalizeRecoveryCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 60) return null;
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((letter) => DEVICE_LINK_ALPHABET.includes(letter)) ? code : null;
}

export const displayRecoveryCode = (code: string) => code.match(/.{4}/g)?.join("-") ?? code;
