"use client";

import { GymSurface } from "@/components/gym-surface";
import { gymSurfaceDesktopStyles as desktopStyles, gymAppPolishStyles as appStyles } from "@/components/lifeos-style-classes";

export function EmbeddedGymSurface() {
  return (
    <div className={`${desktopStyles.desktopGym} ${appStyles.gymApp}`}>
      <GymSurface locationSettingsEnabled={false} locationAutoOpenEnabled={false} />
    </div>
  );
}
