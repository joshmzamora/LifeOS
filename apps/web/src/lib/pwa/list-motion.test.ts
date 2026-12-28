// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installListMotion } from "./list-motion";

const ROW = 60;
let list: HTMLElement;
let stop: () => void;
let played: Array<{ on: string; frames: Keyframe[] }>;
let measure: (targets: Element[]) => void;
const watched = new Set<Element>();
const settle = () => new Promise((resolve) => setTimeout(resolve));
const row = (name: string) => Object.assign(document.createElement("li"), { textContent: name });

beforeEach(() => {
  played = [];
  watched.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: (entries: Array<{ target: Element }>) => void) { measure = (targets) => callback(targets.map((target) => ({ target }))); }
    observe(target: Element) { watched.add(target); }
    unobserve(target: Element) { watched.delete(target); }
    disconnect() { watched.clear(); }
  });
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return this.tagName === "LI" ? 500 + [...this.parentElement!.children].indexOf(this) * ROW : 500;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) { return this.children.length * ROW; });
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    played.push({ on: this.tagName === "LI" ? this.textContent! : "list", frames });
    return { cancel: () => undefined };
  } as unknown as typeof HTMLElement.prototype.animate;
  list = Object.assign(document.createElement("ul"), { className: "simple-list" });
  list.append(...["a", "b", "c", "d", "e"].map(row));
  document.body.append(list);
  stop = installListMotion();
  measure([...watched]);
});
afterEach(() => {
  stop();
  list.remove();
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("closes the gap a finished row leaves", async () => {
  list.children[1].remove();
  await settle();
  expect(played.map(({ on }) => on)).toEqual(["c", "d", "e", "list"]);
  expect(played[0].frames[0].transform).toBe("translateY(60px)");
  expect(played[3].frames.map(({ height }) => height)).toEqual(["300px", "240px"]);
});

it("makes room for a new row, which fades in", async () => {
  list.prepend(row("new"));
  await settle();
  expect(played.map(({ on }) => on)).toEqual(["a", "b", "c", "d", "e", "new", "list"]);
  expect(played[0].frames[0].transform).toBe("translateY(-60px)");
  expect(played[5].frames[0].opacity).toBe(0);
});

it("moves only the rows that trade places", async () => {
  list.insertBefore(list.children[1], list.children[0]);
  await settle();
  expect(played.map(({ on }) => on)).toEqual(["b", "a"]);
});

it("shows a different list at once, and one that is scrolling", async () => {
  list.replaceChildren(...["v", "w", "x", "y", "z"].map(row));
  await settle();
  document.dispatchEvent(new Event("scroll"));
  list.children[0].remove();
  await settle();
  expect(played).toEqual([]);
});

it("follows lists that appear later, and forgets them when they go", async () => {
  const later = document.createElement("section");
  later.innerHTML = '<ul class="home-rows"><li>x</li></ul>';
  document.body.append(later);
  await settle();
  expect(watched.has(later.firstElementChild!)).toBe(true);
  later.remove();
  await settle();
  expect(watched.has(list)).toBe(true);
  expect(watched.size).toBe(1);
});

it("skips layout reads during a fling and resumes motion from the final rows", async () => {
  const read = vi.spyOn(list, "getBoundingClientRect");
  document.dispatchEvent(new Event("scroll"));
  list.children[0].remove();
  await settle();
  expect(read).not.toHaveBeenCalled();
  await new Promise(resolve => setTimeout(resolve, 180));
  list.children[0].remove();
  await settle();
  expect(played.some(move => move.on === "c")).toBe(true);
});

it.each(["simple-todo-view_list", "gym-surface_historyList"])("does not scan rows entering or leaving %s", async className => {
  list.className = className;
  const incoming = row("incoming");
  const outgoing = list.firstElementChild!;
  const scanIn = vi.spyOn(incoming, "querySelectorAll");
  const scanOut = vi.spyOn(outgoing, "querySelectorAll");
  document.dispatchEvent(new Event("scroll"));
  outgoing.replaceWith(incoming);
  await settle();
  expect(scanIn).not.toHaveBeenCalled();
  expect(scanOut).not.toHaveBeenCalled();
});
