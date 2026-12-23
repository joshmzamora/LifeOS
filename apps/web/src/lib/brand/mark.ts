/**
 * The Pod mark: the word itself, as three linked rings. Turned upside down it is still "pod", which is
 * how the app opens. One drawing for the icon, the opening and every logo, in a box of 100.
 */
export const RING = { r: 12.5, stroke: 9 } as const;
/** p and d are the same letter, half a turn apart. The o links them and always lies on top. */
export const LETTERS = ["M11.5 76V50a12.5 12.5 0 1 1 12.5 12.5A12.5 12.5 0 0 1 11.5 50", "M88.5 24V50a12.5 12.5 0 1 1 -12.5 -12.5A12.5 12.5 0 0 1 88.5 50"] as const;

/**
 * The Home Screen icons to choose from: a color for each vibe, and three ways to draw the mark. iPhone takes
 * the icon from the page that is being added, so each has its own page (app/get/[look]).
 * scripts/generate-brand-images.mjs draws the files; the colors are also in lifeos.css ("Icon colors").
 */
export interface IconColors { ground: string; letter: string; ring: string }

export const ICON_COLORS = {
  pod: { ground: "#14503a", letter: "#c9f27b", ring: "#ffffff" },
  sunday: { ground: "#9a3b05", letter: "#ffe3cf", ring: "#b4ec8c" },
  bubblegum: { ground: "#93265e", letter: "#ffdcea", ring: "#ffc65f" },
  varsity: { ground: "#1f4fae", letter: "#dbe8ff", ring: "#ffb3fb" },
  arcade: { ground: "#5d3a9e", letter: "#ebe0ff", ring: "#ffadbd" },
  quiet: { ground: "#17181c", letter: "#f5f5f7", ring: "#8e8e98" },
} as const satisfies Record<string, IconColors>;
export type IconColor = keyof typeof ICON_COLORS;
export const ICON_COLOR_IDS = Object.keys(ICON_COLORS) as IconColor[];

interface Circle { cx: number; cy: number; r: number; width: number; part: "letter" | "ring" }
interface Drawing { label: string; paths: readonly string[]; width: number; circles: readonly Circle[] }

/** In the same box of 100 as the mark. */
export const ICON_STYLES = {
  word: { label: "Pod", paths: LETTERS, width: RING.stroke, circles: [{ cx: 50, cy: 50, r: RING.r, width: RING.stroke, part: "ring" }] },
  rings: { label: "Three rings", paths: [], width: 0, circles: [
    { cx: 34, cy: 60, r: 17, width: 11, part: "letter" }, { cx: 66, cy: 60, r: 17, width: 11, part: "letter" }, { cx: 50, cy: 33, r: 17, width: 11, part: "ring" },
  ] },
  ring: { label: "One ring", paths: [], width: 0, circles: [{ cx: 50, cy: 50, r: 37, width: 6, part: "letter" }, { cx: 50, cy: 50, r: 21, width: 17, part: "ring" }] },
} as const satisfies Record<string, Drawing>;
export type IconStyle = keyof typeof ICON_STYLES;
export const ICON_STYLE_IDS = Object.keys(ICON_STYLES) as IconStyle[];

export interface IconLook { color: IconColor; style: IconStyle }
export const DEFAULT_ICON: IconLook = { color: "pod", style: "word" };
export const iconId = ({ color, style }: IconLook) => `${color}-${style}`;
export const ICON_IDS = ICON_COLOR_IDS.flatMap((color) => ICON_STYLE_IDS.map((style) => iconId({ color, style })));

export function parseIcon(id: string | null | undefined): IconLook | null {
  if (!id || !ICON_IDS.includes(id)) return null;
  const [color, style] = id.split("-");
  return { color: color as IconColor, style: style as IconStyle };
}
