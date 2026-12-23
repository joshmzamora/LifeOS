"use client";

/**
 * The website at /get: what Pod is, a demo to play with, and a choice of Home Screen icons. The installed
 * app never shows it. The demo is made of the app's own parts (front-door-demo.tsx), so it can't fall behind.
 */
import { ArrowDown, Check, Plus, Share, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FrontDoorDemo, INSIDE, isInDemo } from "@/components/front-door-demo";
import { ModalSheet } from "@/components/modal-sheet";
import { DESTINATIONS } from "@/components/navigation";
import { PodIcon } from "@/components/pod-icon";
import { FRONT_DOOR_KEY } from "@/lib/brand/front-door-keys";
import { ICON_COLOR_IDS, ICON_STYLES, ICON_STYLE_IDS, iconId, type IconLook } from "@/lib/brand/mark";
import { playHaptic } from "@/lib/haptics";
import { PERSONAL_PROFILE_STORAGE_KEY } from "@/lib/personalization/personal-profile";
import type { TabKey } from "@/lib/preferences/preferences";
import { VIBES } from "@/lib/preferences/vibes";
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

const REPOSITORY = "https://github.com/joshmzamora/LifeOS";

/** Opens the app in this browser. A newcomer gets a profile of their own instead of a roommate's. */
function lookAround(): void {
  try {
    localStorage.setItem(FRONT_DOOR_KEY, "1");
    if (!Object.keys(localStorage).some((key) => key.startsWith("lifeos."))) localStorage.setItem(PERSONAL_PROFILE_STORAGE_KEY, "none");
  } catch { /* Without storage the app still opens; the website just comes first again next time. */ }
}

export function FrontDoor({ served }: { served: IconLook }) {
  const [look, setLook] = useState(served);
  const [tab, setTab] = useState<TabKey>("calendar");
  const [steps, setSteps] = useState(false);
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  const icon = useRef<HTMLDivElement>(null);
  const demo = useRef<HTMLElement>(null);
  const inside = useRef<HTMLElement>(null);
  const vibe = VIBES.find(({ id }) => id === look.color)!;

  useEffect(() => {
    // The whole page wears the vibe, exactly as the app will.
    const { dataset } = document.documentElement;
    dataset.lifeosAccent = vibe.look.accent;
    dataset.lifeosLettering = vibe.look.lettering;
    dataset.lifeosCorners = vibe.look.corners;
    dataset.lifeosMotion = vibe.look.motion;
  }, [vibe]);

  useEffect(() => {
    // Arriving with ?add: the page was loaded again so that its head carries the chosen icon.
    const timer = window.setTimeout(() => { if (new URLSearchParams(location.search).has("add")) setSteps(true); }, 0);
    // Chrome and Edge can install by themselves.
    const offer = (event: Event) => { event.preventDefault(); setInstall(event as InstallPrompt); };
    window.addEventListener("beforeinstallprompt", offer);
    // The demo's last button is Profiles, where the app keeps its other screens.
    const more = () => inside.current?.scrollIntoView({ block: "start", behavior: prefersStill() ? "auto" : "smooth" });
    window.addEventListener("lifeos:open-profiles", more);
    return () => { window.clearTimeout(timer); window.removeEventListener("beforeinstallprompt", offer); window.removeEventListener("lifeos:open-profiles", more); };
  }, []);

  function choose(next: IconLook) {
    if (iconId(next) === iconId(look)) return;
    playHaptic("selection");
    setLook(next);
    window.history.replaceState(null, "", `/get/${iconId(next)}`);
    if (prefersStill() || !icon.current?.animate) return;
    icon.current.animate(next.style === look.style
      ? [{ transform: "scale(.86)" }, { transform: "none" }]
      : [{ transform: "rotate(-180deg) scale(.7)" }, { transform: "none" }], motionToken("--t-spring", "--spring"));
  }

  async function add() {
    // iPhone takes the icon from the page as it was loaded, so another choice needs its own page.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose
    if (iconId(look) !== iconId(served)) { window.location.assign(`/get/${iconId(look)}?add`); return; }
    if (install) { await install.prompt(); setInstall(null); return; }
    setSteps(true);
  }

  function show(next: TabKey) {
    if (!isInDemo(next)) return;
    setTab(next);
    demo.current?.scrollIntoView({ block: "center", behavior: prefersStill() ? "auto" : "smooth" });
  }

  return (
    <main className="front-door" data-icon={look.color}>
      <section className="door-hero">
        <div ref={icon} className="door-icon"><PodIcon {...look} /></div>
        <h1>Everything for your suite. One app.</h1>
        <p>What’s for dinner, whose turn it is, today’s workout, and something good to do tonight.</p>
        <div className="door-choice" role="radiogroup" aria-label="Color">
          {ICON_COLOR_IDS.map((color) => (
            <button key={color} type="button" role="radio" aria-checked={look.color === color} aria-label={VIBES.find(({ id }) => id === color)!.label} onClick={() => choose({ ...look, color })}><PodIcon color={color} style={look.style} /></button>
          ))}
        </div>
        <div className="door-choice" role="radiogroup" aria-label="Icon">
          {ICON_STYLE_IDS.map((style) => (
            <button key={style} type="button" role="radio" aria-checked={look.style === style} aria-label={ICON_STYLES[style].label} onClick={() => choose({ ...look, style })}><PodIcon color={look.color} style={style} /></button>
          ))}
        </div>
        <button type="button" className="door-add" onClick={() => void add()}>Add to Home Screen</button>
        {/* A plain link: the app loads fresh, with the profile chosen just before. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="door-look" href="/" onClick={lookAround}>Just look around</a>
        <ArrowDown className="door-more" size={22} aria-hidden="true" />
      </section>

      <section className="door-demo" ref={demo} aria-labelledby="door-demo-title">
        <div className="door-words">
          <h2 id="door-demo-title">Go on, tap around.</h2>
          <p key={tab} className="door-caption" aria-live="polite"><strong>{DESTINATIONS[tab].label}.</strong> {INSIDE[tab]}</p>
          <small>The events are real. The rest is made up.</small>
        </div>
        <FrontDoorDemo tab={tab} onTab={setTab} />
      </section>

      <section className="door-inside" ref={inside} aria-labelledby="door-inside-title">
        <h2 id="door-inside-title">What’s inside</h2>
        <ul>
          {(Object.keys(INSIDE) as TabKey[]).map((key) => {
            const { icon: Icon, label } = DESTINATIONS[key];
            const words = <><span className="door-glyph" aria-hidden="true"><Icon size={21} /></span><span><strong>{label}</strong><small>{INSIDE[key]}</small></span></>;
            return <li key={key}>{isInDemo(key) ? <button type="button" onClick={() => show(key)}>{words}</button> : <div>{words}</div>}</li>;
          })}
        </ul>
      </section>

      <section className="door-end">
        <div className="door-icon"><PodIcon {...look} /></div>
        <h2>Three phones, three icons, one Pod.</h2>
        <button type="button" className="door-add" onClick={() => void add()}>Add to Home Screen</button>
        <p>Free, no sign-up. <a href={REPOSITORY} target="_blank" rel="noreferrer">Built in the open on GitHub</a>.</p>
      </section>

      {steps && (
        <ModalSheet label="Add to Home Screen" onClose={() => setSteps(false)} className="door-steps">
          <header><PodIcon {...look} /><h2>Add Pod</h2><button type="button" aria-label="Close" onClick={() => setSteps(false)}><X size={18} aria-hidden="true" /></button></header>
          <ol>
            <li><i aria-hidden="true"><Share size={19} /></i><span><strong>Tap Share</strong><small>In Safari’s bar. On newer iPhones it’s behind the ••• button.</small></span></li>
            <li><i aria-hidden="true"><Plus size={19} /></i><span><strong>Choose Add to Home Screen</strong><small>Scroll down a little. Keep “Open as Web App” on.</small></span></li>
            <li><i aria-hidden="true"><Check size={19} /></i><span><strong>Tap Add</strong><small>Pod opens in the same colors as its icon.</small></span></li>
          </ol>
          <p>On Android, use Chrome’s ⋮ menu. The icon can’t change later without adding Pod again; the colors inside can, any time.</p>
        </ModalSheet>
      )}
    </main>
  );
}
