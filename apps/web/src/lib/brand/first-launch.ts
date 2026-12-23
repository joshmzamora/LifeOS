/** The first launch of an installed Pod: it wears the vibe of the icon someone chose on the website. */
import { ICON_KEY } from "./front-door-keys";
import { parseIcon } from "./mark";
import { preferencesToSync, type LifeOSPreferences } from "../preferences/preferences";
import { VIBES } from "../preferences/vibes";

/** The look that goes with the icon, unless this profile already has one of its own. */
export function lookOfIcon(device: Pick<Storage, "getItem">, profile: Pick<Storage, "getItem" | "setItem">): Partial<LifeOSPreferences> | null {
  try {
    const icon = parseIcon(device.getItem(ICON_KEY));
    if (!icon || "lettering" in preferencesToSync(profile)) return null;
    return VIBES.find(({ id }) => id === icon.color)?.look ?? null;
  } catch { return null; }
}
