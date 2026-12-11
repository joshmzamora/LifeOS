/**
 * The orca, drawn in SVG and animated only by lifeos.css (section "Orca").
 * `act` picks a one-off animation: a trick after a workout, "fish" after a
 * chore. With no act it swims in place. Colors come from --orca-* tokens.
 */
import type { OrcaTrickId } from "@/lib/suite/orca";

export type OrcaAct = OrcaTrickId | "fish" | null;

// Extend the sea through the SVG's letterbox without stretching the orca.
const wave = "M-240 58 Q-220 53 -200 58 T-160 58 T-120 58 T-80 58 T-40 58 T0 58 T40 58 T80 58 T120 58 T160 58 T200 58 T240 58 T280 58 T320 58 T360 58 T400 58";

export function OrcaScene({ act, scale = 1, size = "bar" }: { act: OrcaAct; scale?: number; size?: "bar" | "sheet" }) {
  return (
    <svg className="orca-scene" data-size={size} data-act={act ?? "idle"} viewBox="0 0 160 84" aria-hidden="true" focusable="false">
      <path className="orca-water" d={`${wave} V160 H-240 Z`} />
      <path className="orca-wave" d={wave} />
      {/* The hoop is drawn twice: its far side behind the orca, its near side in front. */}
      <g className="orca-hoop"><ellipse cx="80" cy="26" rx="7" ry="17" /></g>
      {/* The outer group places the fish; CSS animates the inner one, since a CSS transform replaces the SVG transform attribute. */}
      <g transform="translate(132 20)">
        <g className="orca-fish">
          <path d="M0 4 C3 0 9 0 12 4 C9 8 3 8 0 4 Z" />
          <path d="M12 4 L16 0 L16 8 Z" />
        </g>
      </g>
      <g className="orca-splash">
        <circle cx="66" cy="54" r="2.2" /><circle cx="74" cy="48" r="1.6" /><circle cx="88" cy="49" r="1.8" /><circle cx="95" cy="55" r="2.2" />
        <circle cx="8" cy="50" r="2" /><circle cx="15" cy="41" r="1.6" /><circle cx="25" cy="38" r="1.8" /><circle cx="33" cy="44" r="1.4" />
      </g>
      <g className="orca-swim" style={{ ["--orca-scale" as string]: scale }}>
        <g className="orca-body">
          {/* Tail flukes */}
          <path className="orca-ink orca-tail" d="M30 50 C24 45 18 40 12 39 C15 43 17 46 19 49 C16 51 13 54 11 58 C18 57 24 54 30 51 Z" />
          {/* Body */}
          <path className="orca-ink" d="M28 50 C36 38 56 33 78 33 C98 33 116 38 126 47 C129 50 128 53 124 55 C110 61 90 63 70 62 C52 61 38 57 28 50 Z" />
          {/* Dorsal fin */}
          <path className="orca-ink" d="M70 34 C72 26 75 19 80 14 C81 21 82 28 86 34 Z" />
          {/* White belly and eye patch */}
          <path className="orca-belly" d="M84 61 C98 61 113 58 122 54 C116 57 108 58 100 56 C94 55 88 57 84 61 Z" />
          <path className="orca-belly" d="M46 58 C54 54 62 55 68 59 C60 61 52 60 46 58 Z" />
          <ellipse className="orca-belly" cx="107" cy="42" rx="7" ry="2.8" transform="rotate(-12 107 42)" />
          {/* Grey saddle behind the fin */}
          <path className="orca-saddle" d="M64 36 C70 34 80 34 88 36 C80 38 70 38 64 36 Z" />
          {/* Flipper */}
          <path className="orca-ink orca-flipper" d="M92 57 C92 64 88 69 82 71 C84 66 85 61 86 57 Z" />
          {/* Eye and smile */}
          <circle className="orca-eye" cx="103" cy="46" r="1.5" />
          <path className="orca-smile" d="M112 52 C117 53 121 52 124 50" />
        </g>
      </g>
      <g className="orca-hoop"><path d="M80 9 A7 17 0 0 0 80 43" /></g>
    </svg>
  );
}
