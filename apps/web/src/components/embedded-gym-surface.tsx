"use client";

import { GymSurface } from "@/components/gym-surface";
import desktopStyles from "./gym-surface-desktop.module.css";
import appStyles from "./gym-app-polish.module.css";

export function EmbeddedGymSurface() {
  return (
    <div className={`${desktopStyles.desktopGym} ${appStyles.gymApp}`}>
      <GymSurface locationSettingsEnabled={false} locationAutoOpenEnabled={false} />
    </div>
  );
}
