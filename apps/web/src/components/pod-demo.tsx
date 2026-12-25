"use client";

/**
 * The whole app, for a visitor of the website: the same screens as app/page.tsx with an in-memory server and
 * storage behind them (lib/demo). It tells the website which screen is open and what the visitor did.
 */
import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppearanceController } from "@/components/appearance-controller";
import { LifeOSHaptics } from "@/components/lifeos-haptics";
import { openDestination, tabKeyFor, type AppView } from "@/components/navigation";
import { isMessage, type DemoStart, type FromDemo, type ToDemo } from "@/lib/demo/demo-messages";
import { demoClasses, demoGym } from "@/lib/demo/demo-profile";
import { openDemoServer } from "@/lib/demo/demo-server";
import { castSuite } from "@/lib/demo/demo-suite";
import { saveAcademicWorkspace } from "@/lib/academics/academic-workspace";
import { saveGymState, type GymState } from "@/lib/gym/gym-model";
import { resolveUtdTab } from "@/lib/hooks/use-app-navigation";
import { PERSONAL_PROFILE_STORAGE_KEY } from "@/lib/personalization/personal-profile";
import { APPEARANCE_STORAGE_KEY } from "@/lib/preferences/appearance";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import { DEFAULT_PREFERENCES, PREFERENCES_STORAGE_KEY, loadPreferences, savePreferences, type TabKey } from "@/lib/preferences/preferences";
import { vibeOf, type Look } from "@/lib/preferences/vibes";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { keepTideUp } from "@/lib/suite/orca";

const LifeOSApp = dynamic(() => import("@/components/lifeos-app").then((module) => module.LifeOSApp), { ssr: false });

const tell = (message: FromDemo) => window.parent.postMessage(message, "*");
const LOOK_KEYS = ["accent", "lettering", "corners", "motion"] as const;

function readStart(): Pick<DemoStart, "tab" | "look" | "appearance"> {
  try { return JSON.parse(window.name) as DemoStart; } catch { return { tab: "tide", look: DEFAULT_PREFERENCES, appearance: "sunset" }; }
}

function currentTab(): TabKey | null {
  const view = document.documentElement.dataset.lifeosActiveView as AppView | undefined;
  return view ? tabKeyFor(view, resolveUtdTab(window.location.hash.slice(1))) : null;
}

let opened = false;
/** Fills the pretend phone and connects it, once and before the app's first render. */
function open(): void {
  if (opened) return;
  opened = true;
  const start = readStart();
  castSuite();
  keepTideUp();
  localStorage.setItem(PERSONAL_PROFILE_STORAGE_KEY, "josh");
  const storage = profileLocalStorage();
  const wear = (look: Look) => {
    savePreferences(storage, { ...loadPreferences(storage), ...look });
    // The mark in the app has the colors of the icon it was added with, which goes with the vibe.
    const icon = vibeOf(look)?.id;
    if (icon) document.documentElement.dataset.lifeosIcon = icon;
  };
  wear(start.look);
  storage.setItem(APPEARANCE_STORAGE_KEY, start.appearance);
  saveAcademicWorkspace(storage, demoClasses());
  saveGymState(demoGym(new Date()));
  window.history.replaceState(null, "", "?view=tide");

  const server = openDemoServer((deed) => tell({ pod: "did", deed }));
  window.addEventListener("pod-demo:write", (event) => {
    const { key, value } = (event as CustomEvent<{ key: string; value: string }>).detail;
    if (key.startsWith("pod.dining.favorites") && value !== "[]") tell({ pod: "did", deed: "dish" });
    if (key.endsWith("lifeos.gym.v1") && (JSON.parse(value) as GymState).activeWorkout?.exercises.some(({ sets }) => sets.some(({ completed }) => completed))) tell({ pod: "did", deed: "set" });
  });
  document.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest(".tide-stage, .tide-toys")) tell({ pod: "did", deed: "tide" });
  });

  let tab: TabKey | null = null;
  const showTab = () => {
    const next = currentTab();
    if (!next || next === tab) return;
    if (!tab) { tell({ pod: "ready" }); server.arrive(); }
    tab = next;
    tell({ pod: "tab", tab });
  };
  let worn = JSON.stringify(LOOK_KEYS.map((key) => start.look[key]));
  new MutationObserver(() => {
    showTab();
    const { lifeosAccent, lifeosLettering, lifeosCorners, lifeosMotion } = document.documentElement.dataset;
    const look = { accent: lifeosAccent, lettering: lifeosLettering, corners: lifeosCorners, motion: lifeosMotion } as Look;
    const wears = JSON.stringify(LOOK_KEYS.map((key) => look[key]));
    if (wears === worn) return;
    worn = wears;
    tell({ pod: "wears", look });
  }).observe(document.documentElement, { attributes: true });
  window.addEventListener("hashchange", showTab);
  window.addEventListener("lifeos:utd-route", showTab);

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || !isMessage(event.data)) return;
    const message = event.data as ToDemo;
    if (message.pod === "model") server.setModel(message.bytes);
    if (message.pod === "events") server.setEvents(message.events);
    if (message.pod === "open") {
      // A workout or a sheet would lie over the next screen.
      window.dispatchEvent(new Event("lifeos:close-gym"));
      openDestination(message.tab);
    }
    if (message.pod === "look") {
      worn = JSON.stringify(LOOK_KEYS.map((key) => message.look[key]));
      wear(message.look);
      window.dispatchEvent(new CustomEvent(PERSONAL_STATE_APPLIED_EVENT, { detail: { namespace: "preferences", payload: JSON.parse(storage.getItem(PREFERENCES_STORAGE_KEY)!) } }));
    }
  });
  tell({ pod: "hello" });
}

const never = () => () => undefined;

export function PodDemo() {
  // Nothing is drawn on the server: the phone's contents are made in the visitor's browser.
  const here = useSyncExternalStore(never, () => window.top !== window, () => false);
  const [ready, setReady] = useState(false);
  useEffect(() => { if (here) { open(); setReady(true); } }, [here]);
  if (!ready) return null;
  return <><AppearanceController /><LifeOSApp /><LifeOSHaptics /></>;
}
