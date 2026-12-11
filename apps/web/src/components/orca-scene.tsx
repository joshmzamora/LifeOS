"use client";

import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import type { OrcaTrickId } from "@/lib/suite/orca";

export type OrcaAct = OrcaTrickId | "fish" | "pet" | "ball" | "swim" | null;

const MOTION = "lifeos.ocean-motion.v1";
function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(MOTION, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(MOTION, listener);
  };
}
function motionEnabled() {
  try { return window.localStorage.getItem(MOTION) !== "off"; } catch { return true; }
}
export function useOceanMotion() {
  return useSyncExternalStore(subscribe, motionEnabled, () => false);
}
export function setOceanMotion(enabled: boolean) {
  try { window.localStorage.setItem(MOTION, enabled ? "on" : "off"); } catch { return; }
  window.dispatchEvent(new Event(MOTION));
}

// The tail stock bends continuously into the body. The tips of the horizontal
// flukes lag the stroke so the whole tail flexes as it changes direction.
const stroke = [
  { lift: -18, tip: -3 },
  { lift: -4, tip: -8 },
  { lift: 10, tip: 5 },
  { lift: -4, tip: 8 },
  { lift: -18, tip: -3 },
];

function silhouette({ lift, tip }: typeof stroke[number]) {
  // Keep the ventral marking on the rigid trunk. Its rear edge meets
  // the moving stock at (-59, 16) through the entire swimming cycle.
  const root = 6 + lift;
  return `M128 -6
    C126 -25 96 -34 57 -35 C14 -39 -24 -33 -59 -17
    C-83 -6 -99 ${root - 4} -110 ${root - 5}
    C-117 ${root - 12} -120 ${root - 14 + tip} -144 ${root - 14 + tip}
    Q-134 ${root - 9 + tip} -127 ${root + tip} Q-121 ${root + 5} -126 ${root + 8 + tip}
    Q-136 ${root + 18 + tip} -139 ${root + 34 + tip}
    C-121 ${root + 26 + tip} -119 ${root + 13} -109 ${root + 8}
    C-90 ${root + 6} -78 9 -59 16 C-34 25 -12 33 14 34 C60 35 104 20 122 6 Q130 0 128 -6Z`;
}
const outlines = stroke.map(silhouette).join(";");

function subscribeMotionPolicy(listener: () => void) {
  const policy = window.matchMedia("(prefers-reduced-motion: reduce)");
  policy.addEventListener("change", listener);
  return () => policy.removeEventListener("change", listener);
}
const allowsMotion = () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Keep the tiny portrait uncluttered. Only the larger habitat gets a shoal.
const shoal = [[17,170,.6],[45,177,.86],[69,172,.48],[29,186,.45],[77,190,.76],[57,197,.35],[101,182,.45]];
const shafts = [[-109,18],[-91,8],[-71,32],[-46,5],[-19,11],[10,33],[32,7],[54,16],[76,5],[96,40]];

/** A shared coordinate system keeps the calf, toys and wake aligned in both crops.
 * Each scene gets private paint servers, including when a modal covers the strip. */
export function OrcaScene({ act, scale = 1, size = "bar", replay = 0 }: {
  act: OrcaAct; scale?: number; size?: "bar" | "sheet"; replay?: number | string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const key = (name: string) => `tide-${id}-${name}`;
  const href = (name: string) => `#${key(name)}`;
  const paint = (name: string) => `url(${href(name)})`;
  const motion = useOceanMotion();
  const allowsAmbientMotion = useSyncExternalStore(subscribeMotionPolicy, allowsMotion, () => false);
  const animated = allowsAmbientMotion && motion;
  const small = size === "bar";
  const bodyScale = .54 + scale * .46;
  const viewBox = small ? "25 30 310 186" : "0 0 360 220";
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const controller = new AbortController();
    void import("./orca-renderer")
      .then(({ mountOrca }) => mountOrca(surface, controller.signal))
      .catch(() => controller.abort()); // Keep the SVG for offline or unsupported devices.
    return () => controller.abort();
  }, []);
  return (
    <span className="orca-scene" data-still={!motion || undefined} data-size={size} data-act={act ?? "idle"}
      data-replay={replay} data-scale={bodyScale} aria-hidden="true">
    <svg viewBox={viewBox} focusable="false">
      <defs>
        <radialGradient id={key("sea")} gradientUnits="userSpaceOnUse" cx="208" cy="-8" r="370" gradientTransform="scale(1 .72)">
          <stop stopColor="var(--tide-sky)" />
          <stop offset=".27" stopColor="var(--tide-shallows)" />
          <stop offset=".61" stopColor="var(--tide-sea)" />
          <stop offset="1" stopColor="var(--tide-deep)" />
        </radialGradient>
        <linearGradient id={key("sunbeam")} x2="0" y2="1">
          <stop stopColor="#f0ffff" stopOpacity=".38" />
          <stop offset="1" stopColor="#aaffff" stopOpacity="0" />
        </linearGradient>
        <mask id={key("falloff")}>
          <path fill={paint("sunbeam")} d="M-20 0H380V210H-20Z"/>
        </mask>
        <linearGradient id={key("shaft")}>
          <stop stopColor="#deffff" stopOpacity="0" /><stop offset=".23" stopColor="#e2ffff" stopOpacity=".81"/>
          <stop offset=".38" stopColor="#dfffff" stopOpacity=".52"/><stop offset="1" stopColor="#ccffff" stopOpacity="0"/>
        </linearGradient>
        <radialGradient id={key("glow")}>
          <stop stopColor="#eefeff" stopOpacity=".78" /><stop offset="1" stopColor="#ceffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={key("back")} x2="0" y2="1">
          <stop stopColor="#749fb7" /><stop offset=".07" stopColor="#365875" />
          <stop offset=".18" stopColor="#142c43" /><stop offset=".4" stopColor="#071320" />
          <stop offset=".67" stopColor="#020911" /><stop offset=".93" stopColor="#102638" />
          <stop offset="1" stopColor="#286088" />
        </linearGradient>
        <linearGradient id={key("fin")} x1="0" y1=".2" x2=".86" y2=".75">
          <stop stopColor="#477694"/><stop offset=".28" stopColor="#112c42"/>
          <stop offset=".72" stopColor="#030c17"/><stop offset="1" stopColor="#102438"/>
        </linearGradient>
        <linearGradient id={key("pearl")} x2=".15" y2="1">
          <stop stopColor="#fff" /><stop offset=".43" stopColor="#def6ff" />
          <stop offset=".76" stopColor="#96c8dd" /><stop offset="1" stopColor="#4789ad" />
        </linearGradient>
        <radialGradient id={key("saddle")} cx=".48" cy=".2" r=".85">
          <stop stopColor="#9dbac8" /><stop offset=".55" stopColor="#55748d" /><stop offset="1" stopColor="#23435b"/>
        </radialGradient>
        <radialGradient id={key("shine")} cx=".4" cy=".1" r=".9">
          <stop stopColor="#fff"/><stop offset="1" stopColor="#c2eaff"/>
        </radialGradient>
        <radialGradient id={key("ball")} cx=".35" cy=".24" r=".74">
          <stop stopColor="#fff" stopOpacity=".65" /><stop offset=".54" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#482865" stopOpacity=".35" />
        </radialGradient>
        <path id={key("outline")} d={silhouette(stroke[0])}>
          {animated && <animate attributeName="d" dur="3.6s" values={outlines} repeatCount="indefinite"
            calcMode="spline" keySplines="0.36 0 0.67 0.48;0.33 0.52 0.64 1;0.36 0 0.67 0.48;0.33 0.52 0.64 1" />}
        </path>
        <clipPath id={key("skin")}><use href={href("outline")} /></clipPath>
      </defs>
      <path fill={paint("sea")} d="M-20 -90H380V360H-20Z" />
      <g mask={paint("falloff")}>
        <g className="tide-current" fill={paint("shaft")}>
          {shafts.map(([x, width]) => <path key={x} transform={`translate(${213+x} 0) skewX(${x*.28})`} d={`M0 0h${width*1.55}l6 211h${-width*1.55-6}Z`} />)}
        </g>
      </g>
      <ellipse cx="212" cy="-6" rx="114" ry="54" fill={paint("glow")} opacity=".64" />
      <g className="tide-glints" fill="#ecffff">
        <path opacity=".54" d="M-15 2Q39 -2 101 6L164 4Q185 8 220 2T388 1V-8H-15ZM120 9L199 8L181 12L156 10L144 13ZM183 18Q215 12 235 17L280 11L250 19L217 18L201 21Z"/>
        <path opacity=".36" d="M60 0L113 8L77 6L96 11ZM164 22L187 20L179 23L145 25ZM229 10L269 5L256 10ZM275 18L315 13L303 18L289 17L261 22ZM197 29L212 25L240 23L225 26ZM101 14L134 16L150 20L122 17ZM-10 19L25 15L56 21L23 18Z"/>
      </g>
      {!small && <>
        <path fill="var(--tide-kelp)" opacity=".24" d="M0 137Q27 141 40 166L86 186Q130 184 164 224H0ZM360 138Q323 157 306 184L268 188L216 224H360Z" />
        <path fill="var(--tide-kelp)" opacity=".64" d="M0 172L34 187L43 201L80 205L124 225H0ZM360 175L338 181L313 202L280 203L247 223H360Z"/>
        <g className="tide-shoal" fill="var(--tide-kelp)" opacity=".58">
          {shoal.map(([x,y,s]) => <path key={x} transform={`translate(${x} ${y}) scale(${s}) rotate(-7)`} d="M9 0Q2 -5 -6 -1L-10 -4L-9 0L-10 4L-6 1Q2 4 9 0Z" />)}
        </g>
        <g fill="#dafaff" className="tide-bubbles">
          {Array.from({ length: 36 }, (_, i) => <circle key={i} cx={(i*139)%357} cy={44+(i*i*73)%171} r={.4+(i%4)*.23} opacity={.18+(i%6)*.07} />)}
          <g stroke="#dcffff" strokeWidth=".8" fillOpacity=".14" strokeOpacity=".58">
            <circle cx="313" cy="143" r="2.8"/><circle cx="306" cy="152" r="1.45"/><circle cx="316" cy="129" r="1.3"/>
            <circle cx="64" cy="90" r="2"/><circle cx="60" cy="81" r="1.15"/>
          </g>
        </g>
      </>}
      <g transform="translate(184 132)">
        <g className="tide-guide">
          <g className="tide-heading">
            <g key={replay}>
              {act === "hoop" && <ellipse className="orca-hoop" cx="0" cy="-26" rx="15" ry="54" fill="none" stroke="#ff8734" strokeWidth="6"/>}
              <g className="orca-swim">
                <g transform={`scale(${bodyScale})`}>
                  <g className="orca-body">
                    {/* Far pectoral fin and swept dorsal, behind the trunk. */}
                    <path fill={paint("fin")} d="M35 19C52 27 64 50 85 39Q92 33 80 27L60 14Z" />
                    <path fill={paint("fin")} d="M-35 -24C-11 -36 -13 -61 -21 -80Q-23 -87 -16 -84C-2 -78 11 -52 18 -42Q22 -36 32 -34Z" />
                    <path fill="none" stroke="#9adaf1" strokeWidth="1.2" opacity=".65" d="M-21 -80Q-23 -87 -16 -84C-2 -78 11 -52 18 -42Q22 -36 32 -34" />

                    <use href={href("outline")} fill={paint("back")} />
                    <g clipPath={paint("skin")}>
                      {/* The gray saddle wraps behind the dorsal. */}
                      <path fill={paint("saddle")} d="M-62 -17Q-40 -26 -21 -32Q-12 -32 -6 -26Q-27 -29 -39 -16Q-55 -5 -62 -17Z" />
                      <path fill={paint("pearl")} d="M-59 16C-53 8 -56 -1 -44 -2Q-29 -3 -13 6C-27 3 -35 8 -29 13C-4 29 43 23 68 12Q81 8 84 4C94 7 110 5 131 -4L132 41H-55Z" />
                      <path fill="#041322" d="M86 4Q105 7 131 -5L130 -2Q105 9 86 4Z"/>
                      <path fill={paint("shine")} d="M49 -11C56 -20 68 -23 78 -20Q86 -17 82 -12C75 -7 61 -6 51 -8Q46 -8 49 -11Z"/>
                      <path fill="#79b6d8" opacity=".15" d="M-8 -29Q13 -34 44 -32C63 -29 81 -33 106 -22Q76 -26 58 -22T10 -18Q2 -19 -8 -29Z"/>
                      <path fill="#88bada" opacity=".26" d="M-51 -21C-2 -44 95 -46 119 -20Q90 -30 50 -29C15 -31 -16 -30 -51 -21Z" />
                      <path fill="none" stroke="#beefff" opacity=".8" strokeWidth="2.2" d="M-68 -13Q-41 -25 -25 -27M9 -34Q31 -37 57 -35C96 -34 126 -25 128 -6" />
                      <path fill="#c4eaff" opacity=".43" d="M7 -33Q21 -38 50 -34L29 -33L19 -30L23 -33ZM57 -32C82 -33 111 -25 119 -16L106 -22Q103 -25 89 -26L95 -25L77 -28L60 -27L72 -30Z"/>
                      <path fill="none" stroke="#9aeaff" strokeWidth="1.4" opacity=".58" d="M128 -7Q130 -2 122 6C104 20 60 35 14 34" />
                    </g>
                    <g opacity=".24" fill="none" stroke="#95d8ff" strokeWidth=".65" strokeLinecap="round">
                      <path d="M2 -30Q16 -29 23 -31T47 -29Q55 -27 66 -28T92 -25M23 -31Q24 -24 36 -24L51 -22Q56 -25 62 -28M36 -24Q36 -20 41 -17M73 -27Q84 -25 87 -18Q96 -19 106 -16M87 -18L88 -14" />
                      <path d="M-15 -74Q-11 -65 -6 -65Q-5 -59 0 -56M-10 -54Q-8 -58 -4 -59" />
                    </g>
                    <ellipse cx="88" cy="-2.4" rx="2.9" ry="1.85" fill="#01060a" stroke="#283e51" strokeWidth=".62"/>
                    <circle cx="89" cy="-3.2" r=".65" fill="#d0f9ff"/>
                    <g className="orca-flipper">
                      <path fill={paint("fin")} d="M53 9C43 14 46 23 15 41C-4 52 5 64 25 62C42 60 60 34 59 17Q58 10 53 9Z"/>
                      <path fill="#051322" d="M55 15C48 44 22 58 7 58Q13 65 26 62C46 59 61 29 55 15Z"/>
                      <path fill="#5894ad" opacity=".68" d="M48 15C43 27 24 39 15 42Q0 51 7 58Q6 51 22 43Q44 31 48 15Z"/>
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
    <canvas ref={canvas} />
    {act && <svg viewBox={viewBox} focusable="false" key={replay}>
      <g transform="translate(184 132)">
        <g className="tide-guide">
          <g className="tide-heading">
            <g>
              {act === "hoop" && <path className="orca-hoop" d="M0 -80A15 54 0 0 0 0 28" stroke="#ffcf50" fill="none" strokeWidth="6" strokeLinecap="round"/>}
              {act === "fish" && <g className="orca-fish">
                <path d="M-15 0Q-4 -15 10 -3L18 -9V9L10 3Q-4 15 -15 0Z" fill="#ff9637" stroke="#ffe49a" strokeWidth="2"/>
                <circle cx="-7" cy="-1" r="2" fill="#142c52" />
              </g>}
              {act === "ball" && <g className="tide-ball">
                <circle r="17" fill="#fff8d5"/><path fill="#ff5b55" d="M0 -17A17 17 0 0 1 17 0Q2 -6 0 -17M0 17A17 17 0 0 1 -17 0Q-2 6 0 17"/><path fill="#ffa52f" d="M0 -17Q2 -6 17 0Q6 2 0 17Q-2 6 -17 0Q-6 -2 0 -17"/><circle r="17" fill={paint("ball")}/><circle r="4" fill="#fff"/>
              </g>}
              {act === "pet" && <g className="tide-love">
                {[[55,-43,.8],[82,-36,.62],[30,-39,.45]].map(([x,y,s]) => <path key={x} transform={`translate(${x} ${y}) scale(${s})`} d="M0 9C-26 -8 -7 -19 0 -9C8 -20 25 -7 0 9" fill="#ff567d" stroke="#ffe6ed" strokeWidth="2"/>)}
              </g>}
              {act && <g className="orca-splash" fill="#d4ffff">
                <path d="M-65 38q-35 -5 -36 -23q12 0 25 12q-9 -16 -2 -20q10 6 13 31M51 38q28 -7 36 -23q-14 0 -23 10q5 -14 -2 -18q-8 8 -11 31"/>
                <circle cx="-102" cy="6" r="4"/><circle cx="82" cy="3" r="3"/><circle cx="92" cy="11" r="3.8"/>
              </g>}
            </g>
          </g>
        </g>
      </g>
    </svg>}
    </span>
  );
}
