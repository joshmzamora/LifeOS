"use client";

/**
 * The website at /get: what Pod is, the app to play with, and a choice of Home Screen icons. The installed
 * app never shows it. On a phone the demo opens to the whole screen; on a computer it stands beside the words
 * and can be a computer too.
 */
import { Check, ChevronDown, Plus, Share, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { DemoFrame, GUIDE, INSIDE, SCREENS, TRY, nextHint, type DemoHandle } from "@/components/front-door-demo";
import { ModalSheet } from "@/components/modal-sheet";
import { DESTINATIONS } from "@/components/navigation";
import { PodIcon } from "@/components/pod-icon";
import { FRONT_DOOR_KEY } from "@/lib/brand/front-door-keys";
import { ICON_COLOR_IDS, ICON_STYLES, ICON_STYLE_IDS, iconId, type IconColor, type IconLook } from "@/lib/brand/mark";
import type { Deed } from "@/lib/demo/demo-messages";
import { playHaptic } from "@/lib/haptics";
import { PERSONAL_PROFILE_STORAGE_KEY } from "@/lib/personalization/personal-profile";
import type { TabKey } from "@/lib/preferences/preferences";
import { VIBES, vibeOf, type Look } from "@/lib/preferences/vibes";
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

/** The stylesheet's one breakpoint: beside the words, instead of over the whole screen. */
const WIDE = "(min-width: 721px) and (min-height: 501px), (min-width: 1025px)";
const onWide = (update: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
};
const vibeLook = (color: IconColor) => VIBES.find(({ id }) => id === color)!.look;
/** How long an answer to something done in the demo stays. */
const ANSWER_MS = 4_500;

export function FrontDoor({ served }: { served: IconLook }) {
  const [look, setLook] = useState(served);
  /** What the page and the demo wear: the icon's vibe, or whatever someone made of it inside the demo. */
  const [worn, setWorn] = useState<Look>(() => vibeLook(served.color));
  const [tab, setTab] = useState<TabKey>("tide");
  const [did, setDid] = useState<ReadonlySet<Deed>>(new Set());
  const [latest, setLatest] = useState<Deed | null>(null);
  const [playing, setPlaying] = useState(false);
  const [asked, setAsked] = useState(false);
  const [size, setSize] = useState<"phone" | "computer">("phone");
  const [device, setDevice] = useState<Device>("iPhone / iPad");
  const [steps, setSteps] = useState(false);
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  const wide = useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches, () => false);
  const icon = useRef<HTMLDivElement>(null);
  const demo = useRef<DemoHandle>(null);
  const stage = useRef<HTMLDivElement>(null);
  const answer = useRef(0);

  /** Back closes the steps, as it closes the demo, instead of leaving the page. */
  const openSteps = () => { window.history.pushState({ steps: true }, ""); setSteps(true); };
  const closeSteps = () => { if (window.history.state?.steps) window.history.back(); else setSteps(false); };
  useEffect(() => {
    if (!steps) return;
    const onPop = () => setSteps(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [steps]);

  useEffect(() => {
    // The whole page wears the look, exactly as the app does.
    const { dataset } = document.documentElement;
    dataset.lifeosIcon = look.color;
    dataset.lifeosAccent = worn.accent;
    dataset.lifeosLettering = worn.lettering;
    dataset.lifeosCorners = worn.corners;
    dataset.lifeosMotion = worn.motion;
  }, [look.color, worn]);

  useEffect(() => {
    // Arriving with ?add: the page was loaded again so that its head carries the chosen icon.
    const timer = window.setTimeout(() => {
      setDevice(currentDevice());
      if (new URLSearchParams(location.search).has("add")) {
        window.history.replaceState(null, "", location.pathname);
        openSteps();
      }
    }, 0);
    // Chrome and Edge can install by themselves.
    const offer = (event: Event) => { event.preventDefault(); setInstall(event as InstallPrompt); };
    window.addEventListener("beforeinstallprompt", offer);
    return () => { window.clearTimeout(timer); window.clearTimeout(answer.current); window.removeEventListener("beforeinstallprompt", offer); };
  }, []);

  const wearIcon = useCallback((next: IconLook) => {
    setLook(next);
    window.history.replaceState(window.history.state, "", `/get/${iconId(next)}`);
  }, []);

  function choose(next: IconLook) {
    if (iconId(next) === iconId(look) && vibeOf(worn)?.id === next.color) return;
    playHaptic("selection");
    wearIcon(next);
    setWorn(vibeLook(next.color));
    demo.current?.wear(vibeLook(next.color));
    if (prefersStill() || !icon.current?.animate) return;
    icon.current.animate(next.style === look.style
      ? [{ transform: "scale(.86)" }, { transform: "none" }]
      : [{ transform: "rotate(-180deg) scale(.7)" }, { transform: "none" }], motionToken("--t-spring", "--spring"));
  }

  const onDeed = useCallback((deed: Deed) => {
    setDid((old) => old.has(deed) ? old : new Set(old).add(deed));
    setLatest(deed);
    window.clearTimeout(answer.current);
    answer.current = window.setTimeout(() => setLatest(null), ANSWER_MS);
  }, []);
  // A vibe picked in the demo's own Settings is worn by the page too, and by the icon.
  const onWears = useCallback((next: Look) => {
    setWorn(next);
    const color = vibeOf(next)?.id as IconColor | undefined;
    if (color) wearIcon({ ...look, color });
    onDeed("vibe");
  }, [look, onDeed, wearIcon]);

  /** The phone's demo grows from where it was looked at, and goes back there. */
  const smallBox = useRef<DOMRect | null>(null);
  const grow = (from: "small" | "full") => {
    const [glass, small] = [stage.current?.querySelector<HTMLElement>(".door-glass"), smallBox.current];
    if (!glass?.animate || !small || prefersStill()) return null;
    const full = glass.getBoundingClientRect();
    const away = { transform: `translate(${small.left - full.left}px, ${small.top - full.top}px) scale(${small.width / full.width})`, clipPath: "inset(0 round var(--r-xl))" };
    const here = { transform: "none", clipPath: "inset(0 round 0px)" };
    const timing = { ...motionToken("--t-sheet", "--glide"), fill: "both" } as const;
    const way = <T,>(looking: T, playing: T) => from === "small" ? [looking, playing] : [playing, looking];
    // The words give way to the ground and the bar, and come back.
    const others = [
      stage.current!.animate(way<Keyframe>({ backgroundColor: "transparent" }, { backgroundColor: "var(--door)" }), { ...timing, easing: "linear" }),
      stage.current!.querySelector(".door-bar")?.animate(way<Keyframe>({ opacity: 0 }, { opacity: 1 }), { ...timing, easing: "linear" }),
    ];
    const moving = glass.animate(way<Keyframe>(away, here), timing);
    moving.oncancel = () => { for (const other of others) other?.cancel(); };
    return moving;
  };
  function play(next?: TabKey) {
    setAsked(true);
    if (next) demo.current?.open(next);
    if (wide || playing) return;
    smallBox.current = stage.current!.querySelector(".door-glass")!.getBoundingClientRect();
    // The phone's Back closes the demo instead of leaving the page.
    window.history.pushState({ demo: true }, "");
    setPlaying(true);
  }
  /** What to do once the demo is closed. */
  const then = useRef<(() => void) | null>(null);
  const stop = (next: (() => void) | null = null) => { then.current = next; window.history.back(); };
  const live = useRef<{ stopped(): void }>(null);
  useEffect(() => {
    live.current = { stopped() {
      const shrink = grow("full");
      // Back returned to the address from before the demo; a vibe picked in it has another one.
      if (iconId(look) !== iconId(served)) wearIcon(look);
      const done = () => { setPlaying(false); shrink?.cancel(); then.current?.(); then.current = null; };
      if (shrink) shrink.onfinish = done; else done();
    } };
  });
  useEffect(() => {
    if (!playing) return;
    const growing = grow("small");
    if (growing) growing.onfinish = () => growing.cancel();
    demo.current?.focus();
    const onPop = () => live.current?.stopped();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [playing]);
  // Turned or widened into a computer's layout, it is no longer over the page.
  useEffect(() => { if (wide && playing) window.history.back(); }, [wide, playing]);

  /** Opens one screen of the demo, wherever that is on this device. */
  function show(next: TabKey) {
    if (next === "home" && wide) { resize("computer"); return; }
    play(next);
    if (wide) stage.current?.scrollIntoView({ block: "center", behavior: prefersStill() ? "auto" : "smooth" });
  }
  function resize(next: typeof size) {
    if (next === size) return;
    // The computer is under the words and fills the window.
    flushSync(() => setSize(next));
    stage.current?.scrollIntoView({ block: next === "computer" ? "center" : "end", behavior: prefersStill() ? "auto" : "smooth" });
    if (next === "computer") demo.current?.open("home");
    else if (tab === "home") demo.current?.open("tide");
  }

  async function add() {
    // iPhone takes the icon from the page as it was loaded, so another choice needs its own page.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose
    if (iconId(look) !== iconId(served)) { window.location.assign(`/get/${iconId(look)}?add`); return; }
    if (install) {
      setInstall(null);
      try {
        await install.prompt();
        if ((await install.userChoice).outcome === "accepted") closeSteps();
        return;
      } catch { /* An expired prompt still has a manual path. */ }
    }
    openSteps();
  }

  const action = device === "Computer" ? "Install Pod" : "Add to Home Screen";
  const hint = nextHint(tab, did, latest);
  const vibes = (
    <div className="door-vibes" role="group" aria-label="Vibe">
      {ICON_COLOR_IDS.map((color) => <button key={color} type="button" data-icon={color} aria-pressed={vibeOf(worn)?.id === color}
        aria-label={VIBES.find(({ id }) => id === color)!.label} onClick={() => { choose({ ...look, color }); onDeed("vibe"); }}><i /></button>)}
    </div>
  );

  return (
    <main className="front-door" data-icon={look.color} data-playing={playing || undefined}>
      <section className="door-open" data-size={size} aria-labelledby="door-title">
        <header className="door-mast" inert={playing}>
          <div><PodIcon {...look} />Pod</div>
          {/* A plain link: the app loads fresh, with the profile chosen just before. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="door-look" href="/" onClick={lookAround}>Just look around</a>
        </header>
        <div className="door-words" inert={playing}>
          <h1 id="door-title"><span>Do the dishes.</span> <span>Feed the orca.</span></h1>
          <p>One app for your suite at UT Dallas: chores, gym, dining and what’s on tonight.</p>
          <div className="door-actions">
            <button type="button" className="door-add door-play" onClick={() => play()}>Try it</button>
            <button type="button" className="door-add" onClick={() => void add()}>{action}</button>
          </div>
        </div>
        {/* Beside the demo on a computer. A phone shows one at a time, in the bar over the demo. */}
        <ul className="door-try" aria-label="Things to try">
          {TRY.map((key) => {
            const { icon: Icon } = DESTINATIONS[key];
            const { ask, deed, done } = GUIDE[key];
            const finished = did.has(deed!);
            return (
              <li key={key} data-done={finished || undefined} data-here={tab === key || undefined}>
                <button type="button" onClick={() => show(key)}><Icon size={20} aria-hidden="true" /><span>{key === "tide" && latest === "chore" ? "See Tide eat it" : finished ? done : ask}</span>{finished && <Check size={18} strokeWidth={3} aria-label="Done" />}</button>
                {key === "settings" && vibes}
              </li>
            );
          })}
        </ul>
        <div className="door-stage" ref={stage}>
          {playing && (
            <div className="door-bar">
              <button type="button" className="door-close" aria-label="Close the demo" onClick={() => stop()}><ChevronDown size={24} aria-hidden="true" /></button>
              {hint.to ? <button type="button" className="door-hint" key={hint.text} onClick={() => play(hint.to)}>{hint.text}<b>{latest ? "See" : "Go"}</b></button>
                : <p className="door-hint" key={hint.text}>{hint.text}</p>}
              <button type="button" className="door-get" onClick={() => stop(() => void add())}>Get Pod</button>
              <span className="lifeos-visually-hidden" role="status">{hint.text}</span>
            </div>
          )}
          <DemoFrame ref={demo} look={worn} wanted={asked} covered={!wide && !playing} onTab={setTab} onDeed={onDeed} onWears={onWears} />
          {!playing && <button type="button" className="door-cover" aria-label="Open the demo" onClick={() => play()} />}
        </div>
        <div className="door-size lifeos-segmented" role="group" aria-label="Show the demo on">
          {(["phone", "computer"] as const).map((name) => <button key={name} type="button" data-active={size === name} aria-pressed={size === name} onClick={() => resize(name)}>{name === "phone" ? "Phone" : "Computer"}</button>)}
        </div>
      </section>

      <section className="door-inside" aria-labelledby="door-inside-title" inert={playing}>
        <h2 id="door-inside-title">What’s inside</h2>
        <ul>
          {SCREENS.map((key) => {
            const { icon: Icon, label } = DESTINATIONS[key];
            return <li key={key}><button type="button" onClick={() => show(key)}><Icon size={24} aria-hidden="true" /><span><strong>{label}</strong><small>{INSIDE[key]}</small></span></button></li>;
          })}
        </ul>
      </section>

      <section className="door-end" id="choose-icon" aria-labelledby="door-end-title" inert={playing}>
        <h2 id="door-end-title">Pick your icon.</h2>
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
        <small>Free, no sign-up. Roommates made it for their own suite, so shared chores and Tide are theirs for now. The rest is yours. <a href={REPOSITORY} target="_blank" rel="noreferrer">See the code</a></small>
      </section>

      {steps && (
        <ModalSheet label={action} onClose={closeSteps} className="door-steps">
          <header><PodIcon {...look} /><h2>Add Pod</h2><button type="button" aria-label="Close" onClick={closeSteps}><X size={18} aria-hidden="true" /></button></header>
          {install && <button className="lifeos-action button-primary" type="button" onClick={() => void add()}>Install now</button>}
          <div className="lifeos-segmented" role="group" aria-label="Installation instructions">
            {(Object.keys(directions) as Device[]).map(name => <button key={name} type="button" data-active={device === name} aria-pressed={device === name} onClick={() => setDevice(name)}>{name}</button>)}
          </div>
          {/* A phone's three steps come in order. A computer's are three browsers, and one of them is yours. */}
          <ol data-choices={device === "Computer" || undefined}>
            {directions[device].map(([title, detail], index) => {
              const Icon = [Share, Plus, Check][index];
              return <li key={title}>{device !== "Computer" && <i aria-hidden="true"><Icon size={19} /></i>}<span><strong>{title}</strong><small>{detail}</small></span></li>;
            })}
          </ol>
          <p>Another icon later? Add Pod again from here.</p>
        </ModalSheet>
      )}
    </main>
  );
}
