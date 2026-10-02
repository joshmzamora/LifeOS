"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { Check, UsersRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { requestApplyLifeChangeProposal, requestManualProposal } from "@/lib/commands/life-change-client";
import type { EventInput } from "@/lib/items/item-operations";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { getWorkspaceId, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";
import styles from "./shared-calendar-event.module.css";

type ProfileId = "josh" | "joel" | "arav";

type Profile = {
  id: ProfileId;
  label: string;
  initial: string;
};

type PendingShare = {
  activeProfile: ProfileId;
  targets: ProfileId[];
  input: EventInput;
};

const PROFILES: Profile[] = [
  { id: "josh", label: "Josh", initial: "J" },
  { id: "joel", label: "Joel", initial: "J" },
  { id: "arav", label: "Arav", initial: "A" },
];

function workspaceKey(profileId: ProfileId): string {
  return `lifeos.profile-workspace.${profileId}.v1`;
}

function currentProfileId(): ProfileId {
  try {
    const id = resolvePersonalProfile(profileLocalStorage())?.id;
    return id === "joel" || id === "arav" ? id : "josh";
  } catch {
    return "josh";
  }
}

function rememberCurrentWorkspace(profileId: ProfileId): string {
  const workspaceId = getWorkspaceId();
  try {
    const key = workspaceKey(profileId);
    const stored = profileLocalStorage().getItem(key);
    if (!stored || !WORKSPACE_ID_PATTERN.test(stored)) {
      profileLocalStorage().setItem(key, workspaceId);
    }
  } catch {
    // The active workspace can still be used when storage is restricted.
  }
  return workspaceId;
}

function workspaceForProfile(profileId: ProfileId, activeProfile: ProfileId): string {
  if (profileId === activeProfile) return rememberCurrentWorkspace(activeProfile);
  try {
    const key = workspaceKey(profileId);
    const stored = profileLocalStorage().getItem(key);
    if (stored && WORKSPACE_ID_PATTERN.test(stored)) return stored;
    const created = crypto.randomUUID();
    profileLocalStorage().setItem(key, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function localDateTime(date: string, time: string): string {
  return new Date(`${date}T${time}:00`).toISOString();
}

function eventInputFromForm(form: HTMLFormElement): EventInput | null {
  const data = new FormData(form);
  const title = String(data.get("title") ?? "").trim();
  const date = String(data.get("date") ?? "");
  const start = String(data.get("start") ?? "");
  const end = String(data.get("end") ?? "");
  if (!title || !date || !start || !end) return null;

  const startIso = localDateTime(date, start);
  let endIso = localDateTime(date, end);
  if (new Date(endIso) <= new Date(startIso)) {
    const nextDay = new Date(endIso);
    nextDay.setDate(nextDay.getDate() + 1);
    endIso = nextDay.toISOString();
  }

  const repeats = data.get("repeats") === "weekly";
  return {
    title,
    start: startIso,
    end: endIso,
    category: String(data.get("category") ?? ""),
    schedulingType: String(data.get("schedulingType") ?? "fixed") as EventInput["schedulingType"],
    recurrence: repeats
      ? {
          frequency: "weekly",
          interval: 1,
          daysOfWeek: [new Date(startIso).getDay()],
        }
      : undefined,
    notes: String(data.get("notes") ?? "").trim() || undefined,
  };
}

function isNewEventForm(form: HTMLFormElement): boolean {
  if (!form.matches(".add-sheet .item-form")) return false;
  if (!form.querySelector('input[name="date"]')) return false;
  const sheet = form.closest<HTMLElement>(".add-sheet");
  return sheet?.querySelector<HTMLElement>("#add-sheet-title")?.textContent?.trim() === "New event";
}

async function addEventToWorkspace(input: EventInput, profile: Profile, workspaceId: string): Promise<void> {
  const proposal = await requestManualProposal(
    { kind: "create_event", event: input },
    `Add shared event “${input.title}” to ${profile.label}'s calendar.`,
    { workspaceId },
  );
  await requestApplyLifeChangeProposal(proposal.id, { workspaceId });
}

export function SharedCalendarEvent() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [activeProfile, setActiveProfile] = useState<ProfileId>("josh");
  const [selectedTargets, setSelectedTargets] = useState<ProfileId[]>([]);
  const selectedTargetsRef = useRef<ProfileId[]>([]);
  const pendingShareRef = useRef<PendingShare | null>(null);
  const awaitingApplyRef = useRef(false);
  const sheetOpenRef = useRef(false);
  const sharingRef = useRef(false);

  useEffect(() => {
    selectedTargetsRef.current = selectedTargets;
  }, [selectedTargets]);

  useEffect(() => {
    let frame = 0;

    const finishShare = async (pending: PendingShare) => {
      if (sharingRef.current || !pending.targets.length) return;
      sharingRef.current = true;
      const results = await Promise.allSettled(pending.targets.map(async (profileId) => {
        const profile = PROFILES.find((candidate) => candidate.id === profileId);
        if (!profile) throw new Error("Unknown calendar profile.");
        const workspaceId = workspaceForProfile(profileId, pending.activeProfile);
        await addEventToWorkspace(pending.input, profile, workspaceId);
        return profileId;
      }));

      const succeeded = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      const failed = pending.targets.filter((profileId) => !succeeded.includes(profileId));
      if (succeeded.length) {
        window.dispatchEvent(new Event("pageshow"));
        window.dispatchEvent(new CustomEvent("lifeos:shared-calendar-event-created", {
          detail: { profiles: succeeded, title: pending.input.title },
        }));
      }
      if (failed.length) {
        console.error("LifeOS could not add a shared event to every selected calendar.", { failed });
      }
      sharingRef.current = false;
    };

    const sync = () => {
      frame = 0;
      const sheet = document.querySelector<HTMLElement>(".add-sheet");
      const form = document.querySelector<HTMLFormElement>(".add-sheet .item-form");
      const sheetOpen = Boolean(sheet);

      if (sheetOpen && !sheetOpenRef.current) {
        sheetOpenRef.current = true;
        pendingShareRef.current = null;
        awaitingApplyRef.current = false;
        setSelectedTargets([]);
        const profileId = currentProfileId();
        setActiveProfile(profileId);
        rememberCurrentWorkspace(profileId);
      }

      if (!sheetOpen && sheetOpenRef.current) {
        sheetOpenRef.current = false;
        setHost(null);
        const pending = pendingShareRef.current;
        const shouldShare = awaitingApplyRef.current && pending;
        pendingShareRef.current = null;
        awaitingApplyRef.current = false;
        setSelectedTargets([]);
        if (shouldShare) void finishShare(pending);
        return;
      }

      if (awaitingApplyRef.current && sheet?.querySelector('[role="alert"]')) {
        awaitingApplyRef.current = false;
      }

      if (!form || !isNewEventForm(form)) {
        setHost(null);
        return;
      }

      const profileId = currentProfileId();
      if (profileId !== activeProfile) setActiveProfile(profileId);
      rememberCurrentWorkspace(profileId);

      let nextHost = form.querySelector<HTMLElement>("[data-lifeos-shared-event-inline-host]");
      if (!nextHost) {
        nextHost = document.createElement("div");
        nextHost.dataset.lifeosSharedEventInlineHost = "true";
        nextHost.className = "lifeos-shared-event-inline-host";
        const schedulingType = form.querySelector("fieldset.scheduling-type");
        if (schedulingType) form.insertBefore(nextHost, schedulingType);
        else form.append(nextHost);
      }
      setHost((current) => current === nextHost ? current : nextHost);
    };

    const scheduleSync = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };

    const onSubmit = (event: SubmitEvent) => {
      if (!(event.target instanceof HTMLFormElement) || !isNewEventForm(event.target)) return;
      const targets = selectedTargetsRef.current;
      if (!targets.length) {
        pendingShareRef.current = null;
        return;
      }
      const input = eventInputFromForm(event.target);
      if (!input) {
        pendingShareRef.current = null;
        return;
      }
      const profileId = currentProfileId();
      rememberCurrentWorkspace(profileId);
      pendingShareRef.current = {
        activeProfile: profileId,
        targets: [...targets],
        input,
      };
      awaitingApplyRef.current = false;
    };

    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || !pendingShareRef.current) return;
      const button = event.target.closest<HTMLButtonElement>(".add-sheet .button-primary");
      if (!button || button.disabled) return;
      if (button.textContent?.includes("Apply changes")) awaitingApplyRef.current = true;
    };

    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("click", onClick, true);
    scheduleSync();

    return () => {
      observer.disconnect();
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("click", onClick, true);
      if (frame) window.cancelAnimationFrame(frame);
      document.querySelector<HTMLElement>("[data-lifeos-shared-event-inline-host]")?.remove();
    };
  }, [activeProfile]);

  if (!host) return null;

  const availableProfiles = PROFILES.filter((profile) => profile.id !== activeProfile);
  return createPortal(
    <fieldset className={styles.calendars}>
      <legend>
        <UsersRound aria-hidden="true" size={14} />
        <span>Share with</span>
        <small>optional</small>
      </legend>
      <div className={styles.profileList}>
        {availableProfiles.map((profile) => {
          const selected = selectedTargets.includes(profile.id);
          return (
            <label className={styles.profile} data-selected={selected} key={profile.id}>
              <input
                type="checkbox"
                checked={selected}
                onChange={() => setSelectedTargets((current) => current.includes(profile.id)
                  ? current.filter((id) => id !== profile.id)
                  : [...current, profile.id])}
              />
              <span className={styles.avatar}>{profile.initial}</span>
              <span className={styles.profileCopy}>
                <strong>{profile.label}</strong>
                <small>Add this event to their calendar</small>
              </span>
              <span className={styles.check} aria-hidden="true">{selected && <Check size={14} />}</span>
            </label>
          );
        })}
      </div>
    </fieldset>,
    host,
  );
}
