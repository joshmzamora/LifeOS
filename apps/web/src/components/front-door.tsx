"use client";

/**
 * The website at /get: what Pod is, a demo to play with, and a choice of Home Screen icons. The installed
 * app never shows it. The demo is made of the app's own parts (front-door-demo.tsx), so it can't fall behind.
 */
import { ArrowDown, Check, Plus, Share, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FrontDoorDemo, GUIDE, INSIDE, TOUR, isInDemo } from "@/components/front-door-demo";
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

const directions = {
  "iPhone / iPad": [
    ["Tap Share in Safari", "If you don’t see the share button, open the page menu or ••• first."],
    ["Choose Add to Home Screen", "Scroll down. If it’s missing, choose Edit Actions and add it."],
    ["Tap Add", "Turn on Open as Web App if shown. Launch Pod from your Home Screen."],
  ],
  "Android": [
    ["Open this page in Chrome", "Tap ⋮ beside the address bar."],
    ["Choose Install and create shortcut", "Some versions call this Add to Home screen."],
    ["Choose Install", "Confirm the prompt, then find Pod in your apps."],
  ],
  "Computer": [
    ["Chrome", "Open ⋮ → Cast, save, and share → Install page as app."],
    ["Edge", "Open … → More tools → Apps → Install this site as an app."],
    ["Safari on Mac", "Choose File → Add to Dock, then Add. Requires macOS Sonoma or later."],
  ],
};
type Device = keyof typeof directions;
function currentDevice(): Device {
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iPhone / iPad";
  return /Android/.test(navigator.userAgent) ? "Android" : "Computer";
}

export function FrontDoor({ served }: { served: IconLook }) {
  const [look, setLook] = useState(served);
  const [tab, setTab] = useState<TabKey>(TOUR[0]);
  const [device, setDevice] = useState<Device>("iPhone / iPad");
  const [steps, setSteps] = useState(false);
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  const icon = useRef<HTMLDivElement>(null);
  const demo = useRef<HTMLElement>(null);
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
    const timer = window.setTimeout(() => {
      setDevice(currentDevice());
      if (new URLSearchParams(location.search).has("add")) {
        window.history.replaceState(null, "", location.pathname);
        setSteps(true);
      }
    }, 0);
    // Chrome and Edge can install by themselves.
    const offer = (event: Event) => { event.preventDefault(); setInstall(event as InstallPrompt); };
    window.addEventListener("beforeinstallprompt", offer);
    return () => { window.clearTimeout(timer); window.removeEventListener("beforeinstallprompt", offer); };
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
    if (install) {
      setInstall(null);
      try {
        await install.prompt();
        if ((await install.userChoice).outcome === "accepted") setSteps(false);
        return;
      } catch { /* An expired prompt still has a manual path. */ }
    }
    setSteps(true);
  }

  const action = device === "Computer" ? "Install Pod" : "Add to Home Screen";
  const step = TOUR.indexOf(tab);
  const { label, icon: StepIcon } = DESTINATIONS[tab];

  function show(next: TabKey) {
    setTab(next);
    demo.current?.focus({ preventScroll: true });
    const target = window.matchMedia("(min-width: 721px) and (min-height: 501px), (min-width: 1025px)").matches
      ? demo.current?.parentElement : demo.current;
    target?.scrollIntoView({ block: "start", behavior: prefersStill() ? "auto" : "smooth" });
  }

  return (
    <main className="front-door" data-icon={look.color}>
      <header className="door-mast">
        <div><PodIcon {...look} />Pod</div>
        {/* A plain link: the app loads fresh, with the profile chosen just before. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="door-look" href="/" onClick={lookAround}>Just look around</a>
      </header>
      <section className="door-demo" aria-labelledby="door-title">
        <div className="door-intro">
          <h1 id="door-title">One suite.<br />One Pod.</h1>
          <p>What’s for dinner at UT Dallas? Whose turn is it to clean? What’s everyone doing tonight?</p>
          <div className="door-actions">
            <button type="button" className="door-add" onClick={() => void add()}>{action}</button>
            <button type="button" className="door-tour-link" onClick={() => show(TOUR[0])}>Take the tour <ArrowDown size={17} aria-hidden="true" /></button>
          </div>
          <a className="door-custom" href="#choose-icon" onClick={(event) => {
            event.preventDefault();
            document.getElementById("choose-icon")?.scrollIntoView({ behavior: prefersStill() ? "auto" : "smooth" });
          }}>Customize my icon</a>
        </div>
        <section className="door-words" ref={demo} tabIndex={-1} aria-labelledby="door-demo-title">
          <div className="door-jump" aria-label="Try a screen" role="group">
            {TOUR.filter(isInDemo).map(key => {
              const { icon: Icon, label } = DESTINATIONS[key];
              return <button key={key} type="button" aria-pressed={key === tab} onClick={() => setTab(key)}><Icon size={18} aria-hidden="true" />{label}</button>;
            })}
          </div>
          <small>Pod tour · {step + 1} of {TOUR.length}</small>
          <progress aria-label="Tour progress" max={TOUR.length} value={step + 1} />
          <h2 id="door-demo-title">{label}</h2>
          <p className="door-caption" aria-live="polite" aria-atomic="true"><strong className="lifeos-visually-hidden">{label}.</strong> {INSIDE[tab]} <span>{GUIDE[tab]}</span></p>
          <div className="door-controls">
            <button type="button" className="lifeos-action" disabled={!step} onClick={() => setTab(TOUR[step - 1])}>Back</button>
            <button type="button" className="lifeos-action button-primary" onClick={() => setTab(TOUR[(step + 1) % TOUR.length])}>{step + 1 === TOUR.length ? "Start over" : "Next"}</button>
          </div>
          <small>{isInDemo(tab) ? "Practice only · Nothing is saved." : "Try this step inside Pod."}</small>
        </section>
        {isInDemo(tab) ? <FrontDoorDemo tab={tab} onTab={setTab} /> : (
          <div className="door-tip">
            <StepIcon size={40} aria-hidden="true" />
            <h3>Find {label}</h3>
            <p>{tab === "home" ? "On a computer, choose Home in the sidebar." : "Choose the tab if it’s on your bar. Otherwise, tap your initial at the top of the screen."}</p>
            <p>On a computer, press Ctrl + K and type {label}.</p>
          </div>
        )}
      </section>

      <section className="door-inside" aria-labelledby="door-inside-title">
        <h2 id="door-inside-title">What’s inside</h2>
        <ul>
          {TOUR.map((key) => {
            const { icon: Icon, label } = DESTINATIONS[key];
            const words = <><span className="door-glyph" aria-hidden="true"><Icon size={21} /></span><span><strong>{label}</strong><small>{INSIDE[key]}</small></span></>;
            return <li key={key}><button type="button" onClick={() => show(key)}>{words}</button></li>;
          })}
        </ul>
      </section>

      <section className="door-end" id="choose-icon">
        <h2>Make Pod yours.</h2>
        <p>Pick a color and a mark for your Home Screen.</p>
        <div ref={icon} className="door-icon"><PodIcon {...look} /></div>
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
        <button type="button" className="door-add" onClick={() => void add()}>{action}</button>
        <p>Free, no sign-up. <a href={REPOSITORY} target="_blank" rel="noreferrer">Built in the open on GitHub</a>.</p>
      </section>

      {steps && (
        <ModalSheet label={action} onClose={() => setSteps(false)} className="door-steps">
          <header><PodIcon {...look} /><h2>Add Pod</h2><button type="button" aria-label="Close" onClick={() => setSteps(false)}><X size={18} aria-hidden="true" /></button></header>
          {install && <button className="lifeos-action button-primary" type="button" onClick={() => void add()}>Install now</button>}
          <div className="lifeos-segmented" role="group" aria-label="Installation instructions">
            {(Object.keys(directions) as Device[]).map(name => <button key={name} type="button" data-active={device === name} aria-pressed={device === name} onClick={() => setDevice(name)}>{name}</button>)}
          </div>
          <ol>
            {directions[device].map(([title, detail], index) => {
              const Icon = [Share, Plus, Check][index];
              return <li key={title}><i aria-hidden="true"><Icon size={19} /></i><span><strong>{title}</strong><small>{detail}</small></span></li>;
            })}
          </ol>
          <p>You can change colors inside Pod anytime. To pick another Home Screen icon, add Pod again.</p>
        </ModalSheet>
      )}
    </main>
  );
}
