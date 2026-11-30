"use client";

import {
  Activity,
  ChevronRight,
  Clock3,
  Download,
  Dumbbell,
  Settings,
  UsersRound,
} from "lucide-react";
import type { UtdSection } from "./navigation";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";

interface LifeOSMoreViewProps {
  onSettings(): void;
  onRoommates(): void;
  onTrack(): void;
  onOpenUtd(section: UtdSection): void;
}

export function LifeOSMoreView({ onSettings, onRoommates, onTrack, onOpenUtd }: LifeOSMoreViewProps) {
  return (
    <div className="view unified-more-view">
      <header className="unified-section-header"><h1 className="lifeos-page-title">More</h1></header>
      <nav className="unified-more-list" aria-label="More sections">
        <button type="button" onPointerDown={() => preloadLifeOSView("utd", "gym")} onFocus={() => preloadLifeOSView("utd", "gym")} onClick={() => onOpenUtd("gym")}><Dumbbell aria-hidden="true" size={18} /><span><strong>Gym</strong><small>UTD gym, workouts and routines</small></span><ChevronRight aria-hidden="true" size={16} /></button>
        <button type="button" onPointerDown={() => preloadLifeOSView("utd", "hours")} onFocus={() => preloadLifeOSView("utd", "hours")} onClick={() => onOpenUtd("hours")}><Clock3 aria-hidden="true" size={18} /><span><strong>Campus hours</strong><small>What’s open at UT Dallas</small></span><ChevronRight aria-hidden="true" size={16} /></button>
        <button type="button" onClick={() => window.dispatchEvent(new Event("lifeos:open-profiles"))}>
          <UsersRound aria-hidden="true" size={18} />
          <span><strong>Profiles</strong><small>Switch between Josh, Joel, and Arav</small></span>
          <ChevronRight aria-hidden="true" size={16} />
        </button>
        <button type="button" onPointerDown={() => preloadLifeOSView("roommates")} onFocus={() => preloadLifeOSView("roommates")} onClick={onRoommates}><UsersRound aria-hidden="true" size={18} /><span><strong>Roommates</strong><small>Shared chores and schedules</small></span><ChevronRight aria-hidden="true" size={16} /></button>
        <button type="button" onPointerDown={() => preloadLifeOSView("todo")} onFocus={() => preloadLifeOSView("todo")} onClick={onTrack}><Activity aria-hidden="true" size={18} /><span><strong>Track</strong><small>Your daily habits and activity</small></span><ChevronRight aria-hidden="true" size={16} /></button>
        <button type="button" onPointerDown={() => preloadLifeOSView("settings")} onFocus={() => preloadLifeOSView("settings")} onClick={onSettings}>
          <Settings aria-hidden="true" size={18} />
          <span><strong>Settings</strong><small>Appearance, routines, and calendar feeds</small></span>
          <ChevronRight aria-hidden="true" size={16} />
        </button>
        <button className="mobile-install-action" type="button" onClick={() => window.dispatchEvent(new Event("lifeos:open-install"))}>
          <Download aria-hidden="true" size={18} />
          <span><strong>Install app</strong></span>
          <ChevronRight aria-hidden="true" size={16} />
        </button>
      </nav>
    </div>
  );
}
