/** @vitest-environment jsdom */
import type { Routine } from "@lifeos/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { RoutineSheet } from "./routine-sheet";
import { SettingsView } from "./settings-view";

const CREATED_AT = "2026-08-09T18:00:00.000Z";

function routine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: "routine-1",
    title: "Morning reset",
    active: true,
    daysOfWeek: [1, 2, 3, 4, 5],
    preferredWindow: { start: "07:00", end: "08:00" },
    estimatedMinutes: 30,
    schedulingType: "fixed",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function renderSettings(routines: Routine[]): string {
  return renderToStaticMarkup(
    createElement(SettingsView, {
      routines,
      preferences: DEFAULT_PREFERENCES,
      onChangePreferences: () => undefined,
      onAddRoutine: () => undefined,
      onEditRoutine: () => undefined,
      onSetRoutineActive: () => undefined,
      onDeleteRoutine: () => undefined,
    }),
  );
}

describe("routine management UI", () => {
  it("fits one screen: vibes, light and dark, and five rows that open", () => {
    const page = new DOMParser().parseFromString(renderSettings([routine()]), "text/html");
    expect([...page.querySelectorAll(".settings-group > summary")].map((row) => row.textContent)).toEqual(["Customize the look", "Tabs", "Gym and Chores", "Use Pod on another device", "Advanced"]);
    expect(page.querySelectorAll(".settings-group[open]")).toHaveLength(0);
    expect(page.querySelector("[aria-label='Look']")!.textContent).toContain("Auto");
  });

  it("offers routine creation from an empty settings state without removed recovery or coordinator setup", () => {
    const html = renderSettings([]);
    expect(html).toContain("Routines");
    expect(html).toContain("Add routine");
    expect(html).toContain("None yet.");
    expect(html).toContain("Loading calendar link");
    expect(html).not.toContain("Backup and recovery");
    expect(html).not.toContain("Download backup");
    expect(html).not.toContain("Restore backup");
    expect(html).not.toContain("Coordinator");
    expect(html).not.toContain("Connected model");
  });

  it("renders active and inactive routines with edit, toggle, and delete controls", () => {
    const html = renderSettings([
      routine({
        planned: [
          {
            blockId: "block-1",
            start: "2026-08-10T07:00:00.000Z",
            end: "2026-08-10T07:30:00.000Z",
            planFingerprint: "1234567890abcdef",
            appliedAt: CREATED_AT,
          },
        ],
      }),
      routine({ id: "routine-2", title: "Evening reset", active: false, schedulingType: "optional" }),
    ]);

    expect(html).toContain("Morning reset");
    expect(html).toContain("Weekdays");
    expect(html).toContain("1 scheduled session");
    expect(html).toContain("Deactivate");
    expect(html).toContain("Evening reset");
    expect(html).toContain("Inactive");
    expect(html).toContain("Activate");
    expect(html).toContain("Edit");
    expect(html).toContain("Delete");
    expect(html).toContain("Manage Morning reset");
    expect(html).toContain("Manage Evening reset");
  });

  it("renders all requested routine fields for create and edit", () => {
    const createHtml = renderToStaticMarkup(
      createElement(RoutineSheet, {
        open: true,
        onClose: () => undefined,
        onPropose: async () => { throw new Error("not submitted"); },
        onApplyProposal: async () => { throw new Error("not applied"); },
        onProposalApplied: () => undefined,
      }),
    );
    expect(createHtml).toContain("New routine");
    expect(createHtml).toContain("Only active routines are considered by Find time.");
    expect(createHtml).toContain("name=\"title\"");
    expect(createHtml).toContain("name=\"active\"");
    expect(createHtml).toContain("name=\"daysOfWeek\"");
    expect(createHtml).toContain("name=\"preferredStart\"");
    expect(createHtml).toContain("name=\"preferredEnd\"");
    expect(createHtml).toContain("name=\"estimatedMinutes\"");
    expect(createHtml).toContain("name=\"schedulingType\"");

    const editHtml = renderToStaticMarkup(
      createElement(RoutineSheet, {
        open: true,
        routine: routine({ title: "Existing routine", schedulingType: "flexible" }),
        onClose: () => undefined,
        onPropose: async () => { throw new Error("not submitted"); },
        onApplyProposal: async () => { throw new Error("not applied"); },
        onProposalApplied: () => undefined,
      }),
    );
    expect(editHtml).toContain("Edit routine");
    expect(editHtml).toContain("Existing routine");
    expect(editHtml).toContain("checked=\"\" value=\"flexible\"");
  });
});
