import { ICON_STYLES, type IconLook } from "@/lib/brand/mark";

/** A Home Screen icon, drawn live. Decorative: what it stands for is always written beside it. */
export function PodIcon({ color, style }: IconLook) {
  const { paths, width, circles } = ICON_STYLES[style];
  return (
    <span className="pod-icon" data-icon={color} aria-hidden="true">
      <svg viewBox="0 0 100 100" fill="none" strokeLinecap="round" focusable="false">
        {paths.map((path) => <path key={path} d={path} strokeWidth={width} />)}
        {circles.map(({ part, width: stroke, ...circle }) => <circle key={`${circle.cx}-${circle.r}`} data-part={part} strokeWidth={stroke} {...circle} />)}
      </svg>
    </span>
  );
}
