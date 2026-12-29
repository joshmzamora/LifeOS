// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { enterAfter, enterScreen, welcomeLate } from "./entrance";

let played: Array<{ on: string; from: string; delay: number }>;
const media = { reduced: false };
const settle = () => new Promise((resolve) => setTimeout(resolve));
const size = (element: Element, top: number, height: number) => {
  element.getBoundingClientRect = () => ({ top, bottom: top + height, height, width: 300 }) as DOMRect;
};

beforeEach(() => {
  played = [];
  media.reduced = false;
  vi.stubGlobal("matchMedia", () => ({ matches: media.reduced }));
  document.documentElement.style.setProperty("--t-spring", "600ms");
  HTMLElement.prototype.getAnimations = () => [];
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
    played.push({ on: this.id, from: String(frames[0].transform), delay: Number(options.delay) });
    return { cancel: () => undefined, playState: "running", effect: { target: this } };
  } as unknown as typeof HTMLElement.prototype.animate;
  document.body.innerHTML = '<main class="workspace" data-active-view="chores"><section id="screen"><h1 id="title"></h1><nav id="views"></nav><div id="list"><p id="one"></p><p id="two"></p></div><p id="far"></p></section></main>';
  const place = { screen: [0, 2000], title: [0, 40], views: [40, 40], list: [80, 700], one: [80, 300], two: [380, 300], far: [5000, 100] } as Record<string, [number, number]>;
  for (const [id, [top, height]] of Object.entries(place)) size(document.getElementById(id)!, top, height);
});
afterEach(() => {
  window.dispatchEvent(new Event("pointerdown"));
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
  Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
  document.documentElement.removeAttribute("style");
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("brings what is on screen in block by block, opening up tall ones", () => {
  enterScreen("right");
  expect(played.map(({ on }) => on)).toEqual(["views", "one", "two"]);
  expect(played.every(({ from }) => from === "translateX(18px)")).toBe(true);
  expect(played[2].delay).toBeGreaterThan(played[0].delay);
});

it("waits for a screen that is still on its way, and never moves the old one", async () => {
  const main = document.querySelector<HTMLElement>("main")!;
  enterScreen("left", () => main.dataset.activeView === "gym");
  expect(played).toEqual([]);
  main.dataset.activeView = "gym";
  await settle();
  expect(played).toHaveLength(3);
});

it("keeps the whole title row still on tab changes and preserves launch motion", () => {
  const title = document.getElementById("title")!;
  const row = document.createElement("header");
  row.id = "header";
  size(row, 0, 40);
  title.replaceWith(row);
  row.append(title);
  enterScreen("left");
  expect(played.map(({ on }) => on)).toEqual(["views", "one", "two"]);
  enterScreen("below");
  expect(played).toContainEqual(expect.objectContaining({ on: "header", from: "translateY(22px)" }));
});

it("keeps a short campus panel anchored while a lazy title replaces its loading rows", async () => {
  const panel = document.getElementById("screen")!;
  panel.className = "lifeos-content-panel";
  panel.innerHTML = '<div class="utd-campus-loading"></div>';
  size(panel, 0, 120);
  enterScreen("right");
  const title = Object.assign(document.createElement("h1"), { id: "dining" });
  const menu = Object.assign(document.createElement("section"), { id: "menu" });
  size(title, 0, 44);
  size(menu, 44, 240);
  panel.replaceChildren(title, menu);
  await settle();
  expect(played.map(({ on }) => on)).toEqual(["menu"]);
});

it("moves only what a control switches", () => {
  enterAfter(document.getElementById("views")!, "left");
  expect(played.map(({ on }) => on)).toEqual(["one", "two"]);
});

it("lets content that loads late arrive too, until someone touches the screen", async () => {
  enterScreen("below");
  played = [];
  const add = async (id: string) => {
    const card = Object.assign(document.createElement("article"), { id });
    size(card, 100, 90);
    document.getElementById("screen")!.append(card);
    await settle();
  };
  await add("loaded");
  expect(played.map(({ on }) => on)).toEqual(["loaded"]);
  window.dispatchEvent(new Event("pointerdown"));
  await add("opened");
  expect(played).toHaveLength(1);
});

it("holds still with reduced motion, or Motion: Off", () => {
  media.reduced = true;
  enterScreen("right");
  media.reduced = false;
  document.documentElement.dataset.lifeosMotion = "off";
  enterScreen("right");
  delete document.documentElement.dataset.lifeosMotion;
  expect(played).toEqual([]);
});

it("leaves the screen under the opening alone and brings in only what loads later", async () => {
  welcomeLate();
  expect(played).toEqual([]);
  const card = Object.assign(document.createElement("article"), { id: "loaded" });
  size(card, 100, 90);
  document.getElementById("screen")!.append(card);
  await settle();
  expect(played.map(({ on }) => on)).toEqual(["loaded"]);
});

it.each(["simple-todo-view_list", "gym-surface_historyList"])("leaves %s row transforms to the virtualizer, including late arrivals", async className => {
  const list = document.getElementById("list")!;
  list.className = className;
  list.firstElementChild!.setAttribute("data-index", "0");
  enterScreen("right");
  expect(played.map(({ on }) => on)).toEqual(["views", "two"]);
  const late = document.createElement("div");
  late.dataset.index = "2";
  late.id = "late";
  size(late, 120, 80);
  list.append(late);
  await settle();
  expect(played.map(({ on }) => on)).toEqual(["views", "two"]);
});
