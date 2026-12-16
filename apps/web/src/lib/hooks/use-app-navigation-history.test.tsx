/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Navigation } from "@/components/navigation";
import { UtdHub } from "@/components/utd-hub";
import { useAppNavigation } from "./use-app-navigation";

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

it("selects the tab that browser Back returns to", async () => {
  window.history.replaceState({}, "", "/?view=utd#dining");
  await act(async () => root.render(<Shell />));
  await act(async () => host.querySelector<HTMLButtonElement>("button[aria-label='Calendar']")!.click());
  expect(selectedTab()).toBe("Calendar");

  await traverseTo("/?view=utd#gym");
  expect(selectedTab()).toBe("Gym");
  expect(document.documentElement.dataset.lifeosTab).toBe("gym");
});

it("selects Dining after View menu in Campus hours", async () => {
  window.history.replaceState({}, "", "/?view=utd#hours");
  await act(async () => root.render(<Shell />));
  expect(selectedTab()).toContain("Profile and more");

  await act(async () => host.querySelector<HTMLButtonElement>("[data-panel='hours']")!.click());
  expect(window.location.hash).toBe("#dining");
  expect(selectedTab()).toBe("Dining");
});
