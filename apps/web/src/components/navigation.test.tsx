import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Navigation, type AppView } from "./navigation";

describe("primary navigation", () => {
  it("marks exactly one destination current, including secondary views", () => {
    const cases: Array<[AppView, string]> = [
      ["week", "week"], ["upcoming", "week"], ["todo", "todo"], ["roommates", "more"],
      ["utd", "utd"], ["more", "more"], ["settings", "more"],
    ];
    for (const [activeView, expected] of cases) {
      const html = renderToStaticMarkup(createElement(Navigation, { activeView, onChange: () => undefined }));
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
      expect(html).toContain('data-destination-count="4"');
      expect(html).not.toContain('data-view="roommates"');
      expect(html).toContain(`data-view="${expected}" data-active="true" aria-current="page"`);
    }
  });
});
