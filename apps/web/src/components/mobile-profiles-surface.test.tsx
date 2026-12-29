/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PERSONAL_PROFILE_STORAGE_KEY, setPersonalProfileOverride } from "@/lib/personalization/personal-profile";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { PreferencesProvider } from "@/lib/preferences/use-lifeos-preferences";
import { MobileProfilesSurface } from "./mobile-profiles-surface";
import { switchProfile } from "@/lib/hooks/use-mobile-profiles-surface";

// The real one keeps the profile the page opened with, and these tests need three.
vi.mock("@/lib/storage/profile-storage", async (original) => ({ ...await original<typeof import("@/lib/storage/profile-storage")>(), profileLocalStorage: () => localStorage }));

it("keeps Shift+Tab inside Profiles after a click on its heading", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<MobileProfilesSurface />));
    await act(async () => { window.dispatchEvent(new Event("lifeos:open-profiles")); });
    const surface = host.querySelector<HTMLElement>('[role="dialog"]')!;
    // A click on anything that can't take focus moves it to the sheet itself.
    surface.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    surface.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement?.textContent).toBe("Library");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("lists the screens that aren't tabs, keeps switching behind one button, and only asks on a new install", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setPersonalProfileOverride(localStorage, "joel");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const names = (selector: string) => [...host.querySelectorAll(selector)].map((item) => item.textContent);
  const open = (detail?: { ask: boolean }) => act(async () => { window.dispatchEvent(new CustomEvent("lifeos:open-profiles", { detail })); });
  try {
    await act(async () => root.render(<PreferencesProvider value={{ ...DEFAULT_PREFERENCES, tabs: ["calendar", "todo"] }}><MobileProfilesSurface /></PreferencesProvider>));
    await open();
    expect(host.querySelector("h2")!.textContent).toBe("Joel");
    expect(names(".lifeos-profile-links strong")).toEqual(["Campus hours", "Tide", "Settings", "Gym", "Chores", "Dining"]);
    expect(host.querySelector(".profile-people")).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>(".profile-switch")!.click());
    expect(names(".profile-people button")).toEqual(["JJosh", "JJoel", "AArav"]);
    // Closed from outside, as opening a screen does, it starts on the one line again. A chosen profile is never asked for.
    await act(async () => { window.dispatchEvent(new Event("lifeos:close-profiles")); });
    await open({ ask: true });
    expect(host.querySelector("h2")!.textContent).toBe("Joel");
    // The guess a new install starts with is not shown as anyone's choice.
    localStorage.clear();
    document.cookie = "lifeos_workspace_bridge=; Max-Age=0; Path=/";
    await act(async () => { window.dispatchEvent(new Event("lifeos:close-profiles")); });
    await open({ ask: true });
    expect(host.querySelector("h2")!.textContent).toBe("Who are you?");
    expect(host.querySelectorAll(".profile-people [data-active]")).toHaveLength(0);
    expect(host.querySelector(".lifeos-profile-links")).toBeNull();
    // A stray tap can't answer it.
    await act(async () => host.querySelector(".sheet-backdrop")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    expect(host.querySelector("h2")).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});

it("doesn't show a visitor who lives here until they say so", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem(PERSONAL_PROFILE_STORAGE_KEY, "none");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<MobileProfilesSurface />));
    await act(async () => { window.dispatchEvent(new Event("lifeos:open-profiles")); });
    expect(host.textContent).toContain("Just looking");
    expect(host.textContent).not.toMatch(/Josh|Joel|Arav/);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});

it("checks for an old subscription while choosing and leaves it alone on cancel", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const unsubscribe = vi.fn();
  const getSubscription = vi.fn(async () => ({ unsubscribe }));
  const getRegistration = vi.fn(async () => ({ pushManager: { getSubscription } }));
  const saved = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration } });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    setPersonalProfileOverride(localStorage, "joel");
    await act(async () => root.render(<MobileProfilesSurface />));
    await act(async () => { window.dispatchEvent(new Event("lifeos:open-profiles")); });
    expect(getRegistration).not.toHaveBeenCalled();
    await act(async () => host.querySelector<HTMLButtonElement>(".profile-switch")!.click());
    expect(getSubscription).toHaveBeenCalledOnce();
    await act(async () => { window.dispatchEvent(new Event("lifeos:close-profiles")); });
    expect(unsubscribe).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    if (saved) Object.defineProperty(navigator, "serviceWorker", saved);
    else Reflect.deleteProperty(navigator, "serviceWorker");
    host.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});

it("switches immediately when cleanup finishes and clears the fallback", async () => {
  vi.useFakeTimers();
  try {
    const unsubscribe = vi.fn(async () => true);
    const subscription = { unsubscribe } as unknown as PushSubscription;
    await switchProfile("joel", Promise.resolve(subscription));
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(localStorage.getItem(PERSONAL_PROFILE_STORAGE_KEY)).toBe("joel");
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    localStorage.clear();
    vi.useRealTimers();
  }
});

it("a stuck unsubscribe cannot block a switch or overwrite a later choice", async () => {
  vi.useFakeTimers();
  try {
    let finish!: (ok: boolean) => void;
    const pending = new Promise<boolean>(resolve => { finish = resolve; });
    const subscription = { unsubscribe: () => pending } as unknown as PushSubscription;
    const first = switchProfile("joel", Promise.resolve(subscription));
    await vi.advanceTimersByTimeAsync(250);
    await first;
    expect(localStorage.getItem(PERSONAL_PROFILE_STORAGE_KEY)).toBe("joel");
    await switchProfile("arav", Promise.resolve(null));
    finish(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(localStorage.getItem(PERSONAL_PROFILE_STORAGE_KEY)).toBe("arav");
  } finally {
    localStorage.clear();
    vi.useRealTimers();
  }
});
