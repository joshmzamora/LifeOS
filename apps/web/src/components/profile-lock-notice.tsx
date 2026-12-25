"use client";

/** What Pod shows outside Settings about "Lock with Face ID": a lock about to start, and a list to unlock. */
import { useState } from "react";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";
import { hasSeenEnded, isAnotherLock, seeEnded, stopLock, unlockDevice } from "@/lib/profile-lock/profile-lock-client";
import type { LockEnded, LockNotice } from "@/lib/profile-lock/protocol";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

const SEEN_KEY = "lifeos.profile-lock.notice-seen.v1";
export const lockDay = (time: number) => new Date(time).toLocaleString("en-US", { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const nameOf = (id: string) => id[0].toUpperCase() + id.slice(1);

function seen(startsAt: number): boolean {
  try { return profileLocalStorage().getItem(SEEN_KEY) === String(startsAt); } catch { return false; }
}

/** On every device using the profile, until the lock starts: the person it belongs to must be able to say no. */
export function LockStartingBanner({ notice }: { notice: LockNotice | null }) {
  const [closed, setClosed] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (!notice || closed === notice.startsAt || seen(notice.startsAt)) return null;
  const another = isAnotherLock(notice.startsAt) ? "This isn’t the lock you set up here. " : "";
  return (
    <div className="connection-banner lifeos-workspace-banner" role="status">
      <span>{message ?? `${another}${nameOf(browserActiveProfileId())}’s To Do locks with Face ID on ${new Date(notice.startsAt).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}. Asked for on: ${notice.askedOn}.`}</span>
      <button type="button" onClick={() => {
        setClosed(notice.startsAt);
        try { profileLocalStorage().setItem(SEEN_KEY, String(notice.startsAt)); } catch { /* Shown again next time. */ }
      }}>That’s me</button>
      <button type="button" onClick={() => void stopLock().catch((error: Error) => setMessage(error.message))}>Stop it</button>
    </div>
  );
}

/** Once on each device, after a lock ended without its owner turning it off: the list is open again. */
export function LockEndedBanner({ ended }: { ended: LockEnded | null }) {
  const [closed, setClosed] = useState<number | null>(null);
  if (!ended || closed === ended.at || hasSeenEnded(ended.at)) return null;
  const who = ended.how === "reset" ? "Pod’s owner turned off" : "Someone stopped";
  return (
    <div className="connection-banner lifeos-workspace-banner" role="status">
      <span>{`${who} the lock on ${nameOf(browserActiveProfileId())}’s To Do${ended.on ? `, from: ${ended.on}` : ""}. Anyone with Pod’s link can open it.`}</span>
      <button type="button" onClick={() => { setClosed(ended.at); seeEnded(ended.at); }}>OK</button>
    </div>
  );
}

/** In place of a list this device has no copy of. An empty list would look like lost tasks. */
export function UnlockList() {
  const [message, setMessage] = useState("This list is locked. Unlock it once to use it on this device.");
  return (
    <div className="simple-notice lock-notice" role="status">
      <p>{message}</p>
      <button type="button" className="lifeos-action" onClick={() => void unlockDevice().catch((error: Error) => setMessage(`${error.message} You can also use your recovery code in Settings.`))}>Unlock</button>
    </div>
  );
}
