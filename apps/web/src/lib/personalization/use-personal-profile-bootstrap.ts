"use client";

import type { LifeChangeProposal } from "@lifeos/commands";
import type { LifeOSSnapshot } from "@lifeos/core";
import { useEffect, useRef } from "react";
import type { EventInput } from "@/lib/items/item-operations";
import type { RoutineInput } from "@/lib/routines/routine-operations";
import { getWorkspaceId } from "@/lib/storage/workspace";
import { resolvePersonalProfile } from "./personal-profile";

interface PersonalProfileStore {
  data: LifeOSSnapshot;
  loading: boolean;
  proposeEvent(input: EventInput): Promise<LifeChangeProposal>;
  proposeRoutine(input: RoutineInput): Promise<LifeChangeProposal>;
  applyLifeChangeProposal(proposalId: string): Promise<unknown>;
}

function seedStorageKey(workspaceId: string, profileId: string, version: number): string {
  return `lifeos.personal-profile.seed.${workspaceId}.${profileId}.v${version}`;
}

function readSeedComplete(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "done";
  } catch {
    return false;
  }
}

function writeSeedComplete(key: string): void {
  try {
    window.localStorage.setItem(key, "done");
  } catch {
    // Title-based idempotency still prevents duplicates when storage is restricted.
  }
}

export function usePersonalProfileBootstrap(store: PersonalProfileStore): void {
  const seedInFlight = useRef<Promise<void> | null>(null);

  useEffect(() => {
    if (store.loading || seedInFlight.current) return;

    let profile;
    try {
      profile = resolvePersonalProfile(window.localStorage);
    } catch {
      profile = resolvePersonalProfile();
    }
    if (!profile) return;

    const workspaceId = getWorkspaceId();
    const storageKey = seedStorageKey(workspaceId, profile.id, profile.version);
    if (readSeedComplete(storageKey)) return;

    const existingEventTitles = new Set(store.data.events.map((event) => event.title));
    const existingRoutineTitles = new Set(store.data.routines.map((routine) => routine.title));

    const seed = async () => {
      for (const event of profile.events) {
        if (existingEventTitles.has(event.title)) continue;
        const proposal = await store.proposeEvent(event);
        await store.applyLifeChangeProposal(proposal.id);
        existingEventTitles.add(event.title);
      }

      for (const routine of profile.routines) {
        if (existingRoutineTitles.has(routine.title)) continue;
        const proposal = await store.proposeRoutine(routine);
        await store.applyLifeChangeProposal(proposal.id);
        existingRoutineTitles.add(routine.title);
      }

      writeSeedComplete(storageKey);
    };

    const run = seed().catch((error) => {
      console.warn(`LifeOS could not finish the ${profile.label} profile bootstrap.`, error);
    });
    seedInFlight.current = run.finally(() => {
      seedInFlight.current = null;
    });
  }, [store]);
}
