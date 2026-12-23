/** What the suite has brought to Tide's home (TIDE_WORLD in lib/suite/orca.ts), drawn on the sea floor and in the water. */
import { memo, type ReactNode } from "react";
import type { WorldThingId } from "@/lib/suite/orca";

interface TideWorldProps { has: readonly WorldThingId[]; fresh?: WorldThingId | null }

const blade = (x: number, height: number, lean: number) => `M${x - 4} 212C${x - 9 + lean} ${212 - height * .3} ${x + 7 + lean} ${212 - height * .55} ${x - 3 + lean} ${212 - height}C${x + 12 + lean} ${212 - height * .6} ${x + 2 + lean} ${212 - height * .3} ${x + 5} 212Z`;
const FISH = "M9 0Q3 -5 -4 -1.5L-10 -5L-8 0L-10 5L-4 1.5Q3 5 9 0Z";

/** Each thing by itself: placed in the water below, and small in the World panel. */
const ART: Record<WorldThingId, { box: string; art: ReactNode }> = {
  kelp: { box: "326 60 60 152", art: <>
    {[[24, 150, 6], [38, 186, -5], [52, 128, 5], [338, 142, -6], [354, 196, 6], [370, 158, -4]].map(([x, height, lean], index) => (
    <path key={x} className="tide-blade" style={{ "--n": index } as React.CSSProperties} d={blade(x, height, lean)} fill={index % 2 ? "#2f8f6b" : "#1f7358"} />
    ))}
  </> },
  coral: { box: "72 156 86 62", art: <>
    <g fill="none" stroke="#ff7f8f" strokeWidth="6.5" strokeLinecap="round"><path d="M96 214V188M96 200C86 196 84 188 84 178M96 194C106 190 108 182 108 172M84 186C78 184 76 178 76 172M108 180C114 178 118 172 118 166" /></g>
    <g fill="none" stroke="#ffb25c" strokeWidth="5" strokeLinecap="round"><path d="M284 212V194M284 204C276 200 274 194 274 186M284 200C292 197 295 190 295 182" /></g>
    <path d="M302 212C288 200 290 172 312 164C334 172 336 200 322 212Z" fill="#b476e8" /><path d="M312 210V172M312 196L300 182M312 196L324 182M312 206L298 196M312 206L327 196" stroke="#7f45bd" strokeWidth="2" fill="none" />
    <g fill="#4fd0c0"><rect x="122" y="188" width="9" height="26" rx="4.5" /><rect x="133" y="180" width="9" height="34" rx="4.5" /><rect x="144" y="192" width="9" height="22" rx="4.5" /></g>
    <g fill="#1d8d86"><ellipse cx="126.5" cy="191.5" rx="2.5" ry="1.6" /><ellipse cx="137.5" cy="183.5" rx="2.5" ry="1.6" /><ellipse cx="148.5" cy="195.5" rx="2.5" ry="1.6" /></g>
  </> },
  shoal: { box: "0 0 150 80", art: <>
    {[[18, 40, .9], [40, 24, .8], [44, 52, 1], [66, 38, 1.05], [70, 64, .75], [90, 20, .85], [96, 48, 1], [118, 34, .9], [126, 58, .8]].map(([x, y, size], index) => (
    <g key={x} transform={`translate(${x} ${y}) scale(${size})`}><path d={FISH} fill={index % 3 ? "#ffb347" : "#ffd98a"} /><circle cx="5" cy="-1" r="1" fill="#20304a" /></g>
    ))}
  </> },
  shells: { box: "180 202 76 32", art: <>
    <path d="M196 208L199.5 216L208 216.5L201.5 222L204 230.5L196 225.5L188 230.5L190.5 222L184 216.5L192.5 216Z" fill="#ff9a5a" stroke="#ff9a5a" strokeWidth="3" strokeLinejoin="round" />
    <path d="M232 226C226 216 232 208 240 208C248 208 254 216 248 226Z" fill="#ffe0d0" /><path d="M240 226V209M236 226L233 211M244 226L247 211" stroke="#e6a995" strokeWidth="1.3" />
    <path d="M162 228C158 220 166 215 172 218C178 222 174 230 167 230Z" fill="#c8b6ff" /><path d="M166 226C164 222 168 219 171 221" stroke="#8f78d8" strokeWidth="1.4" fill="none" />
  </> },
  jellies: { box: "0 0 60 90", art: <>
    <path d="M20 34C16 52 26 58 20 78M30 36C34 54 24 62 31 86M40 34C46 50 36 60 42 76" fill="none" stroke="#ffd0f2" strokeWidth="2.4" strokeLinecap="round" opacity=".7" />
    <path d="M6 34C6 14 18 5 30 5C42 5 54 14 54 34C48 40 44 34 38 38C34 41 27 41 22 38C16 34 12 40 6 34Z" fill="#f79be0" opacity=".82" /><path d="M14 26C16 16 22 12 30 11" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".7" />
  </> },
  wreck: { box: "28 90 136 116", art: <>
    <g className="tide-far">
    <path d="M36 176L52 128L60 131L64 96L70 97L68 133L104 144L108 104L114 105L112 146L160 160C160 176 152 192 138 200L52 196Z" fill="#33465c" />
    <path d="M66 100L92 122L67 126ZM111 108L136 134L112 138Z" fill="#5a7086" opacity=".75" />
    <path d="M50 150L156 172M46 164L150 186" stroke="#22334a" strokeWidth="2.5" />
    <circle cx="78" cy="168" r="4.5" fill="#1a2a3e" /><circle cx="98" cy="172" r="4.5" fill="#1a2a3e" /><circle cx="118" cy="176" r="4.5" fill="#1a2a3e" />
    </g>
  </> },
  turtle: { box: "0 0 90 60", art: <>
    <path d="M26 34C14 40 8 50 12 54C22 52 32 46 36 40Z" fill="#4d8f6c" />
    <path d="M70 26C80 18 90 22 88 30C84 36 74 36 68 34Z" fill="#6fb489" /><circle cx="82" cy="26.5" r="1.4" fill="#122" />
    <path d="M20 34C20 16 40 8 54 12C68 16 74 26 72 34C60 42 32 42 20 34Z" fill="#3f7355" />
    <path d="M32 18L42 14L50 20L44 28L32 27ZM54 14L64 19L62 28L50 26L53 19ZM28 30L44 32L42 38L28 36ZM50 30L66 31L60 38L46 38Z" fill="#7fb48c" opacity=".7" />
    <path className="tide-turtle_flipper" d="M58 34C54 48 44 58 36 58C36 48 44 38 50 34Z" fill="#5fa47b" />
  </> },
  lights: { box: "0 0 60 44", art: <g fill="none" strokeLinecap="round" strokeWidth="7"><path d="M8 30C18 6 28 34 52 10" stroke="#5ff0b0" /><path d="M10 40C22 18 32 42 54 22" stroke="#8a8bff" /></g> },
  treasure: { box: "198 160 60 62", art: <>
    <path d="M206 196L248 192L252 214L210 219Z" fill="#8a5630" /><path d="M204 188C206 174 240 170 246 183L248 192L206 196Z" fill="#a66a3a" />
    <path d="M206 195C214 186 238 184 248 191L247 194L207 198Z" fill="#ffd34d" /><circle cx="218" cy="190" r="3.5" fill="#ffe58a" /><circle cx="230" cy="187.5" r="3.5" fill="#ffc93a" /><circle cx="239" cy="188.5" r="2.8" fill="#ff7c9c" />
    <path d="M226 193L232 192.5L234 217L228 217.5Z" fill="#e3b04b" />
    <path className="tide-gleam" d="M226 164L228.5 172L236 174L228.5 176.5L226 184L223.5 176.5L216 174L223.5 172Z" fill="#fff6c8" />
  </> },
  whale: { box: "0 0 420 130", art: <>
    <path d="M8 62C60 22 168 12 262 30C318 40 352 52 380 48C392 40 396 22 414 14C412 32 408 44 400 52C408 60 414 72 416 88C398 82 390 72 380 64C346 74 318 92 252 100C150 112 44 104 8 62ZM150 98C158 112 178 126 200 126C196 112 188 102 182 98Z" />
    <path className="tide-whale_belly" d="M14 68C60 84 150 92 250 88C210 104 70 108 14 68Z" />
  </> },
};

export const WorldThingIcon = ({ id }: { id: WorldThingId }) => <svg className="tide-thing" viewBox={ART[id].box} aria-hidden="true">{ART[id].art}</svg>;

export const TideWorld = memo(function TideWorld({ has, fresh = null }: TideWorldProps) {
  const thing = (id: WorldThingId) => ({ "data-thing": id, "data-fresh": fresh === id || undefined });
  const got = (id: WorldThingId) => has.includes(id);
  return (
    <div className="tide-world" aria-hidden="true">
      {got("lights") && <div className="tide-aurora" {...thing("lights")}><i /><i /><i /></div>}
      {got("whale") && <svg className="tide-whale" viewBox={ART.whale.box} {...thing("whale")}>{ART.whale.art}</svg>}
      {got("shoal") && <svg className="tide-school" viewBox={ART.shoal.box} {...thing("shoal")}>{ART.shoal.art}</svg>}
      {got("turtle") && <svg className="tide-turtle" viewBox={ART.turtle.box} {...thing("turtle")}>{ART.turtle.art}</svg>}
      <svg className="tide-floor" viewBox="0 0 390 260">
        {got("wreck") && <g {...thing("wreck")}>{ART.wreck.art}</g>}
        <path className="tide-sand_far" d="M-400 196C-200 178 -60 206 60 190C150 178 240 200 330 184C480 162 640 200 800 186V270H-400Z" />
        {got("kelp") && <g {...thing("kelp")}>{ART.kelp.art}</g>}
        <path className="tide-sand" d="M-400 210C-240 196 -80 222 70 206C170 196 260 216 390 202C540 188 680 216 800 204V270H-400Z" />
        {got("coral") && <g {...thing("coral")}>{ART.coral.art}</g>}
        {got("shells") && <g {...thing("shells")}>{ART.shells.art}</g>}
        {got("treasure") && <g {...thing("treasure")}>{ART.treasure.art}</g>}
      </svg>
      {got("jellies") && [0, 1, 2].map((index) => (
        <svg key={index} className="tide-jelly" viewBox={ART.jellies.box} {...thing("jellies")} style={{ "--n": index } as React.CSSProperties}>
          {ART.jellies.art}
        </svg>
      ))}
    </div>
  );
});
