"use client";

import { useId, useSyncExternalStore } from "react";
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

const glints = [[17,146],[76,122],[318,138],[112,183],[246,198],[293,161],[57,181]];
const trees = [[3,119,1.4],[15,118,1],[22,119,1.2],[35,119,.75],[47,119,.54],[56,119,.4],[296,119,.5],[308,119,.85],[322,119,.6],[330,119,1.15],[344,119,1.4],[355,119,1.8]];

/** A shared coordinate system keeps the calf, toys and wake aligned in both crops.
 * Each scene gets private paint servers, including when a modal covers the strip. */
export function OrcaScene({ act, scale = 1, size = "bar", replay = 0 }: {
  act: OrcaAct; scale?: number; size?: "bar" | "sheet"; replay?: number;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const paint = (name: string) => `url(#tide-${id}-${name})`;
  const motion = useOceanMotion();
  const small = size === "bar";
  const bodyScale = .48 + scale * .52;
  return (
    <svg className="orca-scene" data-still={!motion || undefined} data-size={size} data-act={act ?? "idle"}
      viewBox={small ? "77 49 206 148" : "0 0 360 220"} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`tide-${id}-sky`} x2="0" y2="1">
          <stop stopColor="var(--tide-sky)" /><stop offset=".62" stopColor="var(--tide-haze)" /><stop offset="1" stopColor="var(--tide-sunrise)" />
        </linearGradient>
        <linearGradient id={`tide-${id}-sea`} x2=".1" y2="1">
          <stop stopColor="var(--tide-shallows)" /><stop offset=".5" stopColor="var(--tide-sea)" /><stop offset="1" stopColor="var(--tide-deep)" />
        </linearGradient>
        <linearGradient id={`tide-${id}-back`} x2=".24" y2="1">
          <stop stopColor="#4773a4" /><stop offset=".43" stopColor="#142c52" /><stop offset="1" stopColor="#07162f" />
        </linearGradient>
        <linearGradient id={`tide-${id}-pearl`} x2=".05" y2="1">
          <stop stopColor="#fff" /><stop offset=".58" stopColor="#eafaff" /><stop offset="1" stopColor="#96d3ec" />
        </linearGradient>
        <radialGradient id={`tide-${id}-glow`}>
          <stop stopColor="#fff9c7" stopOpacity=".72" /><stop offset="1" stopColor="#ffe6af" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`tide-${id}-ball`} cx=".35" cy=".24" r=".74">
          <stop stopColor="#fff" stopOpacity=".65" /><stop offset=".54" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#482865" stopOpacity=".35" />
        </radialGradient>
      </defs>
      <path fill={paint("sky")} d="M-60 -40H420V124H-60Z" />
      <g className="tide-day">
        <circle cx="270" cy="84" r="68" fill={paint("glow")} /><circle cx="270" cy="84" r="21" fill="#fff8c8" />
        <g className="tide-cloud" fill="#fff" opacity=".65">
          <path d="M-12 74Q-6 61 13 64Q25 44 49 62Q68 61 75 74Z M76 81Q85 74 96 81Z M188 43Q191 33 205 34Q220 18 235 36Q250 34 256 43Z"/>
        </g>
        <path d="M120 65q6 -3 11 4q4 -8 11 -6m-36 14q4 -2 7 2q2 -5 7 -4" stroke="var(--tide-island)" strokeWidth="1.7" strokeLinecap="round" fill="none"/>
      </g>
      <g className="tide-night">
        <path fill="#fff3c1" d="M273 56a21 21 0 1 0 21 27a21 21 0 0 1 -21 -27Z" />
        <g fill="#e2fcff" className="tide-stars">
          {[[21,62],[50,83],[82,70],[127,56],[155,18],[231,49],[310,68],[192,34],[214,18],[255,32],[110,77]].map(([x,y], i) =>
            <path key={i} transform={`translate(${x} ${y}) scale(${i%3 ? .45 : 1})`} d="M0 -5Q0 0 4 0Q0 0 0 5Q0 0 -4 0Q0 0 0 -5" />)}
        </g>
      </g>
      <path fill="var(--tide-ridge)" d="M-20 110L14 88L38 92L72 72L114 96L164 88L193 102L238 94L264 108L311 81L370 107V126H-20Z" />
      <path fill="var(--tide-island)" opacity=".72" d="M-20 83Q24 90 62 101T149 119H210Q240 103 280 107Q310 86 380 87V130H-20Z"/>
      <g fill="var(--tide-pine)">
        {trees.map(([x,y,s]) => <path key={x} transform={`translate(${x} ${y}) scale(${s})`} d="M0 -28L-6 -15H-3L-9 -8H-5L-12 1H12L5 -8H9L3 -15H6Z"/>)}
        <path d="M-20 98Q68 117 87 121H-20ZM268 121Q342 109 380 99V121Z"/>
      </g>
      <path fill={paint("sea")} d="M-60 119H420V280H-60Z"/>
      <g className="tide-current" fill="none" stroke="#fff" strokeLinecap="round">
        <path opacity=".45" strokeWidth="2" d="M-5 126h47m7 0h10m22 7h34m107 -10h68m13 0h20m-68 6h28m-17 4h8m32 9h79M12 157h23m13 1h8m214 17h26m12 -1h9m-238 18h33m29 8h14"/>
        <path opacity=".16" strokeWidth="7" d="M-40 138q35 -8 67 0t75 0M316 155q40 9 79 -1M-22 185q52 -8 83 0t69 0M179 215q75 -24 138 -12t95 -8"/>
      </g>
      <g className="tide-glints" fill="#f7ffff">
        {glints.map(([x,y],i) => <path key={i} transform={`translate(${x} ${y}) scale(${i%2 ? .65 : 1})`} d="M0 -6Q1 -1 5 0Q1 1 0 6Q-1 1 -5 0Q-1 -1 0 -6Z"/>)}
      </g>
      {!small && <g opacity=".75">
        <path fill="var(--tide-kelp)" d="M-15 220V158Q7 167 12 204Q15 169 37 162Q36 186 25 200Q41 176 58 182Q41 198 35 215Q56 200 71 211L57 230H-15ZM360 220V157Q340 164 343 207Q331 166 311 180Q328 197 325 213Q304 193 285 206L311 229Z"/>
        <g className="tide-bubbles" stroke="#d2ffff" strokeWidth="1.5" fill="#b4f5ff" fillOpacity=".22">
          <circle cx="51" cy="164" r="4"/><circle cx="61" cy="150" r="2"/><circle cx="299" cy="195" r="6"/><circle cx="288" cy="184" r="2.6"/>
        </g>
      </g>}
      <g transform="translate(180 128)">
        <g className="tide-guide">
          <ellipse cy="42" rx="85" ry="8" fill="#003561" opacity=".25"/>
          <ellipse className="tide-wake" cy="39" rx="94" ry="9" stroke="#ceffff" strokeWidth="2" fill="none"/>
          <g className="tide-heading">
            <g key={replay}>
              {act === "hoop" && <ellipse className="orca-hoop" cx="0" cy="-26" rx="15" ry="54" fill="none" stroke="#ff8734" strokeWidth="6"/>}
              <g className="orca-swim">
                <g transform={`scale(${bodyScale})`}>
                  <g className="orca-body">
                    <g className="orca-tail">
                      <path fill={paint("back")} stroke="#11294a" strokeWidth="1.6" d="M-55 15Q-74 13 -80 -3Q-96 -1 -105 -17Q-88 -21 -78 -13Q-75 -31 -57 -34Q-53 -15 -70 -6Q-59 4 -48 1Z"/>
                      <path d="M-103 -16Q-89 -19 -79 -11M-74 -14Q-69 -27 -59 -32" stroke="#8bdcf6" opacity=".65" strokeWidth="2" fill="none"/>
                    </g>
                    <path fill={paint("back")} stroke="#11294a" strokeWidth="2" d="M-29 -22Q-23 -54 -2 -59Q3 -59 1 -54Q-4 -42 11 -32Z"/>
                    <path fill="#122544" d="M41 18Q70 21 75 37Q61 44 40 32Z" />
                    <path fill={paint("back")} stroke="#091c3a" strokeWidth="2" d="M-70 1C-51 -5 -37 -35 9 -39C53 -44 85 -23 84 4C84 32 48 47 6 43C-32 40 -54 24 -70 14Q-77 9 -70 1Z" />
                    <path fill={paint("pearl")} d="M-67 12Q-48 24 -32 12Q-21 6 -8 14Q-17 14 -19 21Q-12 30 6 24C28 16 28 29 46 22Q73 14 84 3C82 29 53 46 9 42Q-29 40 -67 12Z"/>
                    <path d="M-47 -11Q-23 -35 12 -36Q53 -39 72 -19" stroke="#85caff" strokeWidth="3" fill="none" opacity=".43" strokeLinecap="round"/>
                    <path fill={paint("pearl")} d="M-6 1C-12 -8 10 -29 25 -25C35 -21 27 -7 16 -1Q0 9 -6 1Z" />
                    <path fill="#7293bc" opacity=".55" d="M-46 -11Q-36 -22 -23 -23Q-32 -17 -29 -10Q-43 -4 -46 -11Z"/>
                    <g className="orca-flipper">
                      <path fill={paint("back")} stroke="#0d2440" strokeWidth="1.5" d="M13 21C12 35 -7 52 -23 46Q-30 40 -11 19Q3 12 13 21Z" />
                      <path d="M-21 44Q-28 40 -10 21" stroke="#72b9ee" strokeWidth="1.8" fill="none" opacity=".7" />
                    </g>
                    <ellipse cx="41" cy="13" rx="8" ry="3.7" fill="#fa99a8" opacity=".88"/>
                    <g className="tide-eye">
                      <ellipse cx="46" cy="0" rx="9.2" ry="10.1" fill="#08152e" stroke="#6892b9" strokeWidth="1.5" />
                      <path fill="#348db8" d="M40 4Q46 10 52 3Q49 13 40 4Z" />
                      <circle cx="49" cy="-4" r="3.7" fill="#fff" /><circle cx="43" cy="2" r="1.6" fill="#fff" />
                    </g>
                    <path className="tide-grin" d="M37 3Q45 -7 55 2" stroke="#d8f7ff" strokeWidth="3.6" fill="none" strokeLinecap="round"/>
                    <path d="M57 15Q66 22 79 9Q69 30 57 15" fill="#061731" stroke="#061731" strokeWidth="2" strokeLinejoin="round"/>
                    <path d="M62 19Q66 17 72 18Q66 22 62 19" fill="#ff9fa5"/>
                  </g>
                </g>
              </g>
              {act === "hoop" && <path className="orca-hoop" d="M0 -80A15 54 0 0 0 0 28" stroke="#ffcf50" fill="none" strokeWidth="6" strokeLinecap="round"/>}
              {act === "fish" && <g className="orca-fish">
                <path d="M-15 0Q-4 -15 10 -3L18 -9V9L10 3Q-4 15 -15 0Z" fill="#ff9637" stroke="#ffe49a" strokeWidth="2"/>
                <circle cx="-7" cy="-1" r="2" fill="#142c52" />
              </g>}
              {act === "ball" && <g className="tide-ball">
                <circle r="17" fill="#fff8d5"/><path fill="#ff5b55" d="M0 -17A17 17 0 0 1 17 0Q2 -6 0 -17M0 17A17 17 0 0 1 -17 0Q-2 6 0 17"/><path fill="#ffa52f" d="M0 -17Q2 -6 17 0Q6 2 0 17Q-2 6 -17 0Q-6 -2 0 -17"/><circle r="17" fill={paint("ball")}/><circle r="4" fill="#fff"/>
              </g>}
              {act === "pet" && <g className="tide-love">
                {[[4,-45,1],[46,-31,.68],[-28,-24,.5]].map(([x,y,s]) => <path key={x} transform={`translate(${x} ${y}) scale(${s})`} d="M0 9C-26 -8 -7 -19 0 -9C8 -20 25 -7 0 9" fill="#ff567d" stroke="#ffe6ed" strokeWidth="2"/>)}
              </g>}
              {act && <g className="orca-splash" fill="#d4ffff">
                <path d="M-65 38q-35 -5 -36 -23q12 0 25 12q-9 -16 -2 -20q10 6 13 31M51 38q28 -7 36 -23q-14 0 -23 10q5 -14 -2 -18q-8 8 -11 31"/>
                <circle cx="-102" cy="6" r="4"/><circle cx="82" cy="3" r="3"/><circle cx="92" cy="11" r="3.8"/>
              </g>}
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
