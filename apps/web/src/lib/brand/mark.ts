/**
 * The Pod mark: the word itself, as three linked rings. Turned upside down it is still "pod", which is
 * how the app opens. One drawing for the icon, the opening and every logo, in a box of 100.
 */
export const RING = { r: 12.5, stroke: 9 } as const;
/** p and d are the same letter, half a turn apart. The o links them and always lies on top. */
export const LETTERS = ["M11.5 76V50a12.5 12.5 0 1 1 12.5 12.5A12.5 12.5 0 0 1 11.5 50", "M88.5 24V50a12.5 12.5 0 1 1 -12.5 -12.5A12.5 12.5 0 0 1 88.5 50"] as const;
/** The same three are --brand-ground, --brand-letter and --brand-ring in lifeos.css. */
export const BRAND = { ground: "#14503a", letter: "#c9f27b", ring: "#ffffff" } as const;
