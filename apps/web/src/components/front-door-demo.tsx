"use client";

/**
 * The demo on the website: the app itself (app/get/demo) in a frame the browser keeps apart from everything
 * real, and the few words that go with it. Nothing here copies a screen, so nothing here can fall behind.
 */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { PodMark } from "@/components/pod-mark";
import { DESTINATIONS } from "@/components/navigation";
import { isMessage, type Deed, type DemoStart, type FromDemo, type ToDemo } from "@/lib/demo/demo-messages";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { DEFAULT_PREFERENCES, TAB_KEYS, type TabKey } from "@/lib/preferences/preferences";
import type { Look } from "@/lib/preferences/vibes";

const TABS = DEFAULT_PREFERENCES.tabs;
/** Every screen Pod has: the tabs a phone starts with, then the rest. */
export const SCREENS = [...TABS, ...TAB_KEYS.filter((key) => !TABS.includes(key))];

/** One line for every screen Pod has. A new destination doesn't compile until it has one. */
export const INSIDE: Record<TabKey, string> = {
  calendar: "What’s on, on campus and around Dallas.",
  gym: "Your next workout, with the weights filled in.",
  chores: "Whose turn it is, without the group chat.",
  dining: "Tonight’s menu, and whether it’s open.",
  tide: "An orca you raise together.",
  home: "Everything at once, on a computer.",
  hours: "What’s open on campus right now.",
  todo: "Lists and notes, on every device.",
  settings: "Your colors, lettering and tabs.",
};

/** What to try on each screen. With a `deed`, the demo reports when it is done and `done` answers it. */
export const GUIDE: Record<TabKey, { ask: string; deed?: Deed; done?: string }> = {
  calendar: { ask: "Join an event", deed: "event", done: "Your suite can see you’re in." },
  gym: { ask: "Start a workout, check off a set", deed: "set", done: "Logged. Finish it and Tide learns too." },
  chores: { ask: "Check off a chore", deed: "chore", done: "Tide got a fish." },
  dining: { ask: "Open a station, heart a dish", deed: "dish", done: "You’ll see when it’s back." },
  tide: { ask: "Pet Tide, or drag to swim", deed: "tide", done: "Tide likes you." },
  settings: { ask: "Pick a vibe", deed: "vibe", done: "All yours." },
  todo: { ask: "Add a task", deed: "todo", done: "Added." },
  hours: { ask: "Look for a place" },
  home: { ask: "Choose Customize, move a card" },
};
/** The order they are offered in. */
export const TRY: TabKey[] = ["chores", "tide", "gym", "dining", "calendar", "settings"];

export interface Hint { text: string; /** Where tapping it goes. */ to?: TabKey }
/** One thing at a time: an answer to what was just done, then this screen's own, then the next. */
export function nextHint(tab: TabKey, did: ReadonlySet<Deed>, latest: Deed | null): Hint {
  const answered = latest && TAB_KEYS.find((key) => GUIDE[key].deed === latest);
  if (answered) return { text: GUIDE[answered].done!, to: latest === "chore" && tab !== "tide" ? "tide" : undefined };
  const { deed, ask } = GUIDE[tab];
  if (!deed || !did.has(deed)) return { text: ask };
  const next = TRY.find((key) => !did.has(GUIDE[key].deed!));
  return next ? { text: `${DESTINATIONS[next].label}: ${GUIDE[next].ask.charAt(0).toLowerCase()}${GUIDE[next].ask.slice(1)}`, to: next } : { text: "That’s Pod." };
}

/** Long enough for a slow phone; then the page offers the app itself. */
const GIVE_UP_MS = 25_000;
// Not through the app's saved views: this page must leave nothing behind, or a newcomer would look like
// someone who already uses Pod (lookAround in front-door.tsx).
const loadCalendar = () => fetch("/api/events/dallas")
  .then((response) => response.ok ? response.json() as Promise<{ events?: UtdEventCandidate[] }> : null)
  .then((feed) => Array.isArray(feed?.events) ? feed.events : [], () => []);
const loadModel = () => fetch("/tide-v1.glb").then((response) => response.ok ? response.arrayBuffer() : null).catch(() => null);

/** The heavy part waits until the page is up and quiet, and for a tap when someone is saving data. */
function whenQuiet(run: () => void): () => void {
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return () => undefined;
  let timer = 0;
  const soon = () => { timer = window.setTimeout(run, 120); };
  if (document.readyState === "complete") soon(); else window.addEventListener("load", soon, { once: true });
  return () => { window.clearTimeout(timer); window.removeEventListener("load", soon); };
}

export interface DemoHandle { open(tab: TabKey): void; wear(look: Look): void; focus(): void }
interface DemoFrameProps {
  look: Look;
  /** It was asked for, so it doesn't wait. */
  wanted: boolean;
  /** Only looked at for now: the page's own button lies on top. */
  covered: boolean;
  onTab(tab: TabKey): void;
  onDeed(deed: Deed): void;
  onWears(look: Look): void;
  ref: Ref<DemoHandle>;
}

export function DemoFrame({ look, wanted, covered, onTab, onDeed, onWears, ref }: DemoFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [start, setStart] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const latest = useRef({ look, onTab, onDeed, onWears });
  useEffect(() => { latest.current = { look, onTab, onDeed, onWears }; });
  /** Asked for before the app was there. */
  const waiting = useRef<TabKey | null>(null);
  const up = useRef(false);
  const send = useCallback((message: ToDemo) => frame.current?.contentWindow?.postMessage(message, "*"), []);

  const begin = useCallback(() => {
    const { lifeosTheme = "light", lifeosAppearance = "sunset" } = document.documentElement.dataset;
    setStart((old) => old ?? JSON.stringify({ tab: "tide", look: latest.current.look, theme: lifeosTheme, appearance: lifeosAppearance } satisfies DemoStart));
  }, []);
  useEffect(() => wanted ? begin() : whenQuiet(begin), [wanted, begin]);

  useEffect(() => {
    if (!start) return;
    const [model, calendar] = [loadModel(), loadCalendar()];
    const timer = window.setTimeout(() => setState((old) => old === "loading" ? "failed" : old), GIVE_UP_MS);
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow || !isMessage(event.data)) return;
      const message = event.data as FromDemo;
      if (message.pod === "hello") {
        up.current = false;
        void model.then((bytes) => send({ pod: "model", bytes }));
        void calendar.then((events) => send({ pod: "events", events }));
      }
      if (message.pod === "ready") {
        up.current = true;
        window.clearTimeout(timer);
        setState("ready");
        send({ pod: "look", look: latest.current.look });
        if (waiting.current) send({ pod: "open", tab: waiting.current });
        waiting.current = null;
      }
      if (message.pod === "tab") latest.current.onTab(message.tab);
      if (message.pod === "did") latest.current.onDeed(message.deed);
      if (message.pod === "wears") latest.current.onWears(message.look);
    };
    window.addEventListener("message", onMessage);
    return () => { window.clearTimeout(timer); window.removeEventListener("message", onMessage); };
  }, [start, send]);

  useImperativeHandle(ref, () => ({
    open(tab) { if (up.current) send({ pod: "open", tab }); else waiting.current = tab; },
    wear(next) { send({ pod: "look", look: next }); },
    focus() { frame.current?.focus({ preventScroll: true }); },
  }), [send]);

  return (
    <div className="door-glass" data-demo={state}>
      <div className="door-waiting" role="status">
        {state === "failed" ? <p>The demo didn’t load. You can still open Pod itself.</p> : <><PodMark /><span className="lifeos-visually-hidden">Loading the demo</span></>}
      </div>
      {start && <iframe ref={frame} name={start} src="/get/demo" title="Pod demo" tabIndex={covered ? -1 : undefined}
        // No allow-same-origin: that is what keeps the demo away from real data.
        sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox" allow="web-share; clipboard-write; autoplay" />}
    </div>
  );
}
