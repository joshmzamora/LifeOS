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
  it("marks exactly one settings section as current for the sticky section nav", () => {
    const html = renderSettings([routine()]);
    expect(html.match(/aria-current="location"/g)).toHaveLength(1);
    expect(html).toMatch(/href="#appearance-settings" aria-current="location"/);
    expect(html).toMatch(/href="#routine-settings">Routines<span>1<\/span>/);
    expect(html).toContain("Ocean motion");
    expect(html).not.toContain("todo-settings");
  });

  it("offers routine creation from an empty settings state without removed recovery or coordinator setup", () => {
    const html = renderSettings([]);
    expect(html).toContain("Routines");
    expect(html).toContain("Add routine");
    expect(html).toContain("No routines yet");
    expect(html).toContain("Calendar");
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
