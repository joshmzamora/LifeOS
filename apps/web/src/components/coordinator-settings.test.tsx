import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CoordinatorSettings } from "./coordinator-settings";

describe("coordinator settings", () => {
  it("presents an understandable safe default and an optional replaceable model", () => {
    const html = renderToStaticMarkup(createElement(CoordinatorSettings));

    expect(html).toContain("Built-in understanding");
    expect(html).toContain("Recommended");
    expect(html).toContain("Connected model");
    expect(html).toContain("local, network, or hosted model");
    expect(html).toContain("LifeOS stays in control");
    expect(html).toContain("Changing or removing an interpreter never changes your LifeOS data");
    expect(html).toContain("Save coordinator setup");
  });

  it("does not render connection secrets or imply that a model owns reminders", () => {
    const html = renderToStaticMarkup(createElement(CoordinatorSettings));

    expect(html).not.toContain("API key");
    expect(html).not.toContain("workspace recovery key");
    expect(html).toContain("without asking a model");
    expect(html).toContain("Background notifications are not available on this deployment yet");
  });
});
