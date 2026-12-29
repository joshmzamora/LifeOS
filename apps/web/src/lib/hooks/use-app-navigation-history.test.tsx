/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LifeOSNavigationShell } from "@/components/lifeos-navigation-shell";
import { Navigation } from "@/components/navigation";
import { UtdHub } from "@/components/utd-hub";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";
import { useAppNavigation } from "./use-app-navigation";
import { profileSessionStorage } from "@/lib/storage/profile-storage";

vi.mock("@/lib/navigation/view-preload", () => ({ preloadLifeOSView: vi.fn() }));
vi.mock("@/components/utd-campus-panel", () => ({
  UtdCampusPanel: ({ part, onOpenDining }: { part: string; onOpenDining?(): void }) =>
    <button type="button" data-panel={part} onClick={onOpenDining}>{part}</button>,
}));

let host: HTMLDivElement;
let root: Root;

function Shell() {
  const { activeView, navigate } = useAppNavigation();
  return <>
    <Navigation activeView={activeView} onChange={navigate} onUtdShortcut={(section) => navigate("utd", section)} profileName="Josh" />
    {activeView === "utd" && <UtdHub />}
  </>;
}

const selectedTab = () => host.querySelector("nav .nav-item[data-active='true']")?.getAttribute("aria-label");

/** Safari and Chrome fire only popstate when a history entry changes the query as well as the hash. */
async function traverseTo(url: string) {
  await act(async () => {
    window.history.replaceState({}, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Element.prototype.scrollTo = vi.fn() as never;
  window.scrollTo = vi.fn() as never;
  window.localStorage.clear();
  window.sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("starts the campus panel on navigation without pointer intent", async () => {
  window.history.replaceState({}, "", "/?view=upcoming");
  await act(async () => root.render(<Shell />));
  vi.mocked(preloadLifeOSView).mockClear();
  await act(async () => host.querySelector<HTMLButtonElement>("button[aria-label='Gym']")!.click());
  expect(preloadLifeOSView).toHaveBeenCalledWith("utd", "gym");
  await act(async () => host.querySelector<HTMLButtonElement>("button[aria-label='Dining']")!.click());
  expect(preloadLifeOSView).toHaveBeenCalledWith("utd", "dining");
});

it("selects the tab that browser Back returns to", async () => {
  window.history.replaceState({}, "", "/?view=utd#dining");
  await act(async () => root.render(<Shell />));
  await act(async () => host.querySelector<HTMLButtonElement>("button[aria-label='Events']")!.click());
  expect(selectedTab()).toBe("Events");

  await traverseTo("/?view=utd#gym");
  expect(selectedTab()).toBe("Gym");
  expect(document.documentElement.dataset.lifeosTab).toBe("gym");
});

it("closes Profiles when browser Back changes the screen under it", async () => {
  window.history.replaceState({}, "", "/?view=roommates");
  await act(async () => root.render(<Shell />));
  const closed = vi.fn();
  window.addEventListener("lifeos:close-profiles", closed);
  await traverseTo("/?view=utd#dining");
  window.removeEventListener("lifeos:close-profiles", closed);
  expect(closed).toHaveBeenCalledOnce();
});

it("selects Dining after View menu in Campus hours", async () => {
  window.history.replaceState({}, "", "/?view=utd#hours");
  await act(async () => root.render(<Shell />));
  // Not a tab, so the bar lights none.
  expect(selectedTab()).toBeUndefined();

  await act(async () => host.querySelector<HTMLButtonElement>("[data-panel='hours']")!.click());
  expect(window.location.hash).toBe("#dining");
  expect(selectedTab()).toBe("Dining");
});

it("stays on Gym when a keyboard user skips to the content", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.history.replaceState({}, "", "/?view=utd#gym");
  await act(async () => root.render(<>
    <LifeOSNavigationShell activeView="utd" onChange={() => {}} onUtdShortcut={() => {}} profileName="Josh" tabs={["calendar", "gym"]} onTabsChange={() => {}} loading={false} connection="online" />
    <main id="lifeos-main-content" tabIndex={-1}><UtdHub /></main>
  </>));
  await act(async () => host.querySelector<HTMLAnchorElement>(".lifeos-skip-link")!.click());
  // Browsers report the fragment change after the click.
  await act(async () => { window.dispatchEvent(new PopStateEvent("popstate")); });
  expect(host.querySelector("[data-utd-active-section]")?.getAttribute("data-utd-active-section")).toBe("gym");
  expect(document.activeElement?.id).toBe("lifeos-main-content");
});

it.each(["wheel", "touchstart", "keydown", "pointerdown"])("does not rewind a new %s gesture on the next frame", async input => {
  vi.useFakeTimers();
  try {
    window.history.replaceState({}, "", "/?view=roommates");
    profileSessionStorage().setItem("lifeos.scroll:roommates", "[0,460]");
    await act(async () => root.render(<><div className="workspace" /><Shell /></>));
    const scroll = vi.mocked(Element.prototype.scrollTo);
    expect(scroll).toHaveBeenCalledWith({ top: 460, behavior: "instant" });
    scroll.mockClear();
    window.dispatchEvent(new Event(input));
    await act(async () => vi.advanceTimersByTimeAsync(50));
    expect(scroll).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("restores a saved Gym session from the icon and respects explicit links", async () => {
  const session = profileSessionStorage();
  session.setItem("lifeos.active-view.v1", "utd");
  session.setItem("lifeos.utd-tab.v1", "gym");
  history.replaceState({}, "", "/");
  await act(async () => root.render(<Shell />));
  expect(location.hash).toBe("#gym");
  expect(preloadLifeOSView).toHaveBeenCalledWith("utd", "gym");
  await traverseTo("/?view=utd#dining");
  expect(selectedTab()).toBe("Dining");
});

it("saves the current screen offset when the phone backgrounds without pagehide", async () => {
  history.replaceState({}, "", "/?view=roommates");
  await act(async () => root.render(<><div className="workspace" /><Shell /></>));
  host.querySelector(".workspace")!.scrollTop = 580;
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  try {
    document.dispatchEvent(new Event("visibilitychange"));
    expect(profileSessionStorage().getItem("lifeos.scroll:roommates")).toBe("[0,580]");
  } finally {
    hidden.mockRestore();
  }
});

it.each([false, true])("restores after a late resize unless a gesture took over (interacted: %s)", async interacted => {
  vi.useFakeTimers();
  try {
    let resize = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resize = callback; }
      observe() {}
      disconnect = disconnect;
    });
    history.replaceState({}, "", "/?view=roommates");
    profileSessionStorage().setItem("lifeos.scroll:roommates", "[0,460]");
    await act(async () => root.render(<><div className="workspace"><section /></div><Shell /></>));
    await act(async () => vi.advanceTimersByTimeAsync(500));
    const scroll = vi.mocked(Element.prototype.scrollTo);
    scroll.mockClear();
    if (interacted) window.dispatchEvent(new Event("touchstart"));
    resize();
    if (interacted) expect(scroll).not.toHaveBeenCalled();
    else expect(scroll).toHaveBeenCalledWith({ top: 460, behavior: "instant" });
    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect(disconnect).toHaveBeenCalled();
    scroll.mockClear();
    resize();
    expect(scroll).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
