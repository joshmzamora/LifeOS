"use client";

/**
 * Tells each person once, in the page and in nobody's way, that Pod now counts opened screens. Nothing is
 * counted before one of its buttons is tapped (or the page itself is opened). It arrives with a screen,
 * never while one is being read, so nothing moves under a finger. Tide has no room for it.
 */
import { useEffect, useState } from "react";
import { useCounting } from "@/lib/stats/use-counting";
import { countingState, noteSeen, showScreen, startCounting } from "@/lib/stats/count";
import type { StatScreen } from "@/lib/stats/pod-stats";

export function PodStatsNotice({ screen, ready, onOpenStats }: { screen: StatScreen; ready: boolean; onOpenStats(): void }) {
  const { tell } = useCounting();
  const [arrival, setArrival] = useState<{ screen: StatScreen; due: boolean } | null>(null);
  // Known when this screen was opened, so it can come with it. Before `ready` nothing is open yet.
  if (ready && arrival?.screen !== screen) setArrival({ screen, due: countingState().tell });
  useEffect(() => { if (ready) return startCounting(); }, [ready]);
  useEffect(() => { if (ready) showScreen(screen); }, [ready, screen]);
  if (!tell || !arrival?.due || screen === "tide" || screen === "stats") return null;
  return (
    <div className="connection-banner lifeos-workspace-banner" role="status">
      <span>Pod now counts which screens the three of us open, to see what to improve and what to drop. Never what you write.</span>
      <button type="button" onClick={() => { noteSeen(); onOpenStats(); }}>See the counts</button>
      <button type="button" onClick={noteSeen}>OK</button>
    </div>
  );
}
