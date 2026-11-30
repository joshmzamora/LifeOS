// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProgressiveList } from "./use-progressive-list";

describe("progressive list mounting", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  function setup() {
    const host = document.createElement("div");
    const root = createRoot(host);
    function List({ total, minimum }: { total: number; minimum: number }) {
      const count = useProgressiveList(total, minimum);
      return <ul>{Array.from({ length: count }, (_, id) => <li key={id}><input defaultValue={String(id)} /></li>)}</ul>;
    }
    return {
      host,
      render(total: number, minimum = 0) { act(() => root.render(<List total={total} minimum={minimum} />)); },
      tick() { act(() => vi.advanceTimersByTime(32)); },
      dispose() { act(() => root.unmount()); },
    };
  }
  it("paints a prefix, appends the latest full list and keeps mounted inputs", () => {
    const list = setup();
    try {
      list.render(250);
      expect(list.host.querySelectorAll("li")).toHaveLength(40);
      const first = list.host.querySelector("input")!;
      first.value = "unsaved draft";
      list.tick();
      expect(list.host.querySelectorAll("li")).toHaveLength(120);
      list.render(300);
      list.tick();
      list.tick();
      list.tick();
      expect(list.host.querySelectorAll("li")).toHaveLength(300);
      expect(list.host.querySelector("input")).toBe(first);
      expect(first.value).toBe("unsaved draft");
    } finally { list.dispose(); }
  });
  it("does not evict forced rows after a drag or expansion ends, or delay small lists", () => {
    const list = setup();
    try {
      list.render(65);
      expect(list.host.querySelectorAll("li")).toHaveLength(65);
      list.render(400);
      expect(list.host.querySelectorAll("li")).toHaveLength(65);
      list.render(400, 400);
      expect(list.host.querySelectorAll("li")).toHaveLength(400);
      const last = list.host.querySelector("li:last-child");
      list.render(400);
      expect(list.host.querySelector("li:last-child")).toBe(last);
      list.render(7);
      expect(list.host.querySelectorAll("li")).toHaveLength(7);
    } finally { list.dispose(); }
  });
});
