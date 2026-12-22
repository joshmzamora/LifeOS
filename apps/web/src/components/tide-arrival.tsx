/**
 * How Tide's screen opens: the water rises over it, Tide leaps across and the water drains away.
 * The screen is already there and takes taps; this only passes over it.
 */
export function TideArrival() {
  return (
    <div className="tide-arrival" aria-hidden="true">
      <div className="tide-arrival_water"><i /><i /></div>
      <div className="tide-arrival_leap"><div><LeapingOrca /></div></div>
      <div className="tide-arrival_spray">{SPRAY.map(([x, y, size], index) => (
        <i key={index} style={{ "--x": `${x}px`, "--y": `${y}px`, width: size, height: size } as React.CSSProperties} />))}</div>
    </div>
  );
}

const SPRAY = [[-96, -120, 9], [-60, -176, 6], [-28, -140, 12], [6, -208, 7], [34, -150, 10], [66, -184, 5], [92, -112, 8], [118, -150, 5], [-122, -72, 6], [48, -96, 6]];

/** Tide in a few flat shapes, for the one second it is in the air. The living one is orca-scene.tsx. */
function LeapingOrca() {
  return (
    <svg viewBox="-150 -92 284 166" focusable="false">
      <path className="tide-arrival_fin" d="M35 19C52 27 64 50 85 39Q92 33 80 27L60 14ZM-35 -24C-11 -36 -13 -61 -21 -80Q-23 -87 -16 -84C-2 -78 11 -52 18 -42Q22 -36 32 -34Z" />
      <path className="tide-arrival_body" d="M128 -6C126 -25 96 -34 57 -35C14 -39 -24 -33 -59 -17C-83 -6 -99 12 -110 11C-117 4 -120 7 -144 7Q-134 12 -127 21Q-121 21 -126 29Q-136 39 -139 55C-121 47 -119 29 -109 24C-90 22 -78 9 -59 16C-34 25 -12 33 14 34C60 35 104 20 122 6Q130 0 128 -6Z" />
      <path className="tide-arrival_white" d="M-59 16C-53 8 -56 -1 -44 -2Q-29 -3 -13 6C-27 3 -35 8 -29 13C-4 29 43 23 68 12Q81 8 84 4C94 7 110 5 126 -1Q128 1 122 6C104 20 60 35 14 34C-12 33 -34 25 -59 16ZM49 -11C56 -20 68 -23 78 -20Q86 -17 82 -12C75 -7 61 -6 51 -8Q46 -8 49 -11Z" />
      <path className="tide-arrival_saddle" d="M-62 -17Q-40 -26 -21 -32Q-12 -32 -6 -26Q-27 -29 -39 -16Q-55 -5 -62 -17Z" />
      <path className="tide-arrival_fin" d="M53 9C43 14 46 23 15 41C-4 52 5 64 25 62C42 60 60 34 59 17Q58 10 53 9Z" />
      <circle className="tide-arrival_fin" cx="88" cy="-2.4" r="2.6" />
    </svg>
  );
}
