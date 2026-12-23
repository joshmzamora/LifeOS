"use client";

import { useMemo, useState } from "react";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";
import { evaluateBadges, levelForXp, weeklyQuestProgress, xpTotals } from "@/lib/suite/gamification";
import { orcaState } from "@/lib/suite/orca";
import { isSuitePersonId, type SuitePersonId } from "@/lib/suite/suite-model";

/** Everything the strip and the screen say about Tide, for the person holding the phone. */
export function useTide() {
  const suite = useSuite();
  const { snapshot, now } = suite;
  const [viewer] = useState<SuitePersonId | null>(() => {
    const id = browserActiveProfileId();
    return isSuitePersonId(id) ? id : null;
  });
  const state = useMemo(() => orcaState(snapshot, now), [snapshot, now]);
  const quests = useMemo(() => viewer ? weeklyQuestProgress(snapshot, viewer, now) : [], [snapshot, viewer, now]);
  const badges = useMemo(() => viewer ? evaluateBadges(snapshot, viewer, now) : [], [snapshot, viewer, now]);
  const level = levelForXp(viewer ? xpTotals(snapshot.xpEvents)[viewer].total : 0);
  const milestones = { stage: state.stage.id, level: level.level, badges: badges.filter(({ unlocked }) => unlocked).map(({ id }) => id) };
  return { suite, now, viewer, state, quests, badges, level, milestones };
}
