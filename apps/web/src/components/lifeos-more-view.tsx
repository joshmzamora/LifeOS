"use client";

import {
  Activity,
  CalendarClock,
  ChevronRight,
  Download,
  Settings,
  UserRound,
  UsersRound,
} from "lucide-react";

interface LifeOSMoreViewProps {
  onUpcoming(): void;
  onSettings(): void;
  onRoommates(): void;
  onTrack(): void;
}

export function LifeOSMoreView({ onUpcoming, onSettings, onRoommates, onTrack }: LifeOSMoreViewProps) {
  return (
    <div className="view unified-more-view">
      <header className="unified-section-header"><h1 className="lifeos-page-title">More</h1></header>
      <nav className="unified-more-list" aria-label="More sections">
        <button type="button" onClick={() => window.dispatchEvent(new Event("lifeos:open-profiles"))}>
          <UserRound aria-hidden="true" size={18} />
          <span><strong>Profiles</strong><small>Switch between Josh, Joel, and Arav</small></span>
          <ChevronRight aria-hidden="true" size={16} />
        </button>
        <button type="button" onClick={onRoommates}><UsersRound aria-hidden="true" size={18} /><span><strong>Roommates</strong><small>Shared chores and schedules</small></span><ChevronRight aria-hidden="true" size={16} /></button>
        <button type="button" onClick={onTrack}><Activity aria-hidden="true" size={18} /><span><strong>Track</strong><small>Your daily habits and activity</small></span><ChevronRight aria-hidden="true" size={16} /></button>
        <button type="button" onClick={onUpcoming}>
          <CalendarClock aria-hidden="true" size={18} />
          <span><strong>Upcoming events</strong><small>Campus activities, clubs, and events</small></span>
          <ChevronRight aria-hidden="true" size={16} />
        </button>
        <button type="button" onClick={onSettings}>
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
