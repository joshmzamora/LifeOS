"use client";
import { deviceLinkKey, mountedDeviceLink, profileLocalStorage } from "@/lib/storage/profile-storage";

import type { Event } from "@lifeos/core";
import { useEffect, useRef } from "react";
import { requestApplyLifeChangeProposal, requestManualProposal } from "@/lib/commands/life-change-client";
import type { EventInput } from "@/lib/items/item-operations";
import { PERSONAL_PROFILE_STORAGE_KEY, resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { getWorkspaceId } from "@/lib/storage/workspace";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";
import { CalendarVisibilityControls } from "./calendar-visibility-controls";

function seedStorageKey(workspaceId: string, profileId: string, version: number): string {
  return `lifeos.personal-profile.seed.${workspaceId}.${profileId}.v${version}`;
}

function readSeedComplete(key: string): boolean {
  try {
    return profileLocalStorage().getItem(key) === "done";
  } catch {
    return false;
  }
}

function writeSeedComplete(key: string): void {
  try {
    profileLocalStorage().setItem(key, "done");
  } catch {
    // Entity-title checks keep the bootstrap idempotent when local storage is unavailable.
  }
}

function matchesProfileEvent(existing: Event, expected: EventInput): boolean {
  const previous = existing.recurrence;
  const next = expected.recurrence;
  return existing.title === expected.title
    && Date.parse(existing.start) === Date.parse(expected.start)
    && Date.parse(existing.end) === Date.parse(expected.end)
    && existing.category === expected.category
    && existing.schedulingType === expected.schedulingType
    && (existing.notes?.trim() ?? "") === (expected.notes?.trim() ?? "")
    && previous?.frequency === next?.frequency
    && previous?.interval === next?.interval
    && previous?.until === next?.until
    && JSON.stringify(previous?.daysOfWeek ?? []) === JSON.stringify(next?.daysOfWeek ?? []);
}

export function PersonalProfileBootstrap() {
  const running = useRef(false);

  useEffect(() => {
    // Reload other open tabs too; their repositories and in-flight writes retain their original scope.
    const changed = (event: StorageEvent) => {
      if (event.newValue === event.oldValue) return;
      if (event.key === PERSONAL_PROFILE_STORAGE_KEY || event.key === deviceLinkKey(resolvePersonalProfile(profileLocalStorage())?.id ?? "none")) {
        window.location.reload();
      }
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);

  useEffect(() => {
    if (running.current || mountedDeviceLink()) return;

    const profile = (() => {
      try {
        return resolvePersonalProfile(profileLocalStorage());
      } catch {
        return resolvePersonalProfile();
      }
    })();
    if (!profile) return;

    const workspaceId = getWorkspaceId();
    const storageKey = seedStorageKey(workspaceId, profile.id, profile.version);
    if (readSeedComplete(storageKey)) return;

    running.current = true;
    const repository = new WorkerLifeOSRepository();

    const seed = async () => {
      // A second tab may have completed the seed while this one waited for the lock.
      if (readSeedComplete(storageKey)) return;
      const snapshot = await repository.getSnapshot();
      // The repository can return an IndexedDB fallback during a Worker outage.
      // Only an authoritative snapshot can establish that a seed is complete.
      if (repository.lastReadSource !== "worker") throw new Error("Profile seed requires an online workspace snapshot.");
      const existingEventsByTitle = new Map(snapshot.events.map((event) => [event.title, event]));
      const existingEventTitles = new Set(existingEventsByTitle.keys());
      const existingRoutineTitles = new Set(snapshot.routines.map((routine) => routine.title));

      for (const event of profile.events) {
        const existing = existingEventsByTitle.get(event.title);
        if (existing) {
          if (profile.id === "josh" && event.category === "UT Dallas" && !matchesProfileEvent(existing, event)) {
            const proposal = await requestManualProposal(
              { kind: "update_event", eventId: existing.id, patch: event },
              `Sync “${event.title}” to the current ${profile.label} class schedule.`,
              { workspaceId },
            );
            await requestApplyLifeChangeProposal(proposal.id, { workspaceId });
          }
          continue;
        }
        if (existingEventTitles.has(event.title)) continue;

        const proposal = await requestManualProposal(
          { kind: "create_event", event },
          `Add “${event.title}” from the ${profile.label} profile.`,
          { workspaceId },
        );
        await requestApplyLifeChangeProposal(proposal.id, { workspaceId });
        existingEventTitles.add(event.title);
      }

      for (const routine of profile.routines) {
        if (existingRoutineTitles.has(routine.title)) continue;
        const proposal = await requestManualProposal(
          { kind: "create_routine", routine },
          `Add routine “${routine.title}” from the ${profile.label} profile.`,
          { workspaceId },
        );
        await requestApplyLifeChangeProposal(proposal.id, { workspaceId });
        existingRoutineTitles.add(routine.title);
      }

      writeSeedComplete(storageKey);
      window.dispatchEvent(new Event("pageshow"));
    };

    void (async () => {
      // The browser lock serializes bootstrap across tabs sharing the same workspace.
      // The server's revision check still protects writes in browsers without Web Locks.
      if (navigator.locks) await navigator.locks.request(storageKey, seed);
      else await seed();
    })()
      .catch((error) => {
        console.warn(`LifeOS could not finish the ${profile.label} profile bootstrap.`, error);
      })
      .finally(() => {
        running.current = false;
      });
  }, []);

  return <CalendarVisibilityControls />;
}
