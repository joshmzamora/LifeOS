// @vitest-environment jsdom
import type { AppliedChangeSet, LifeOSCommand } from "@lifeos/commands";
import { EMPTY_SNAPSHOT, type Event as CalendarEvent, type LifeOSSnapshot } from "@lifeos/core";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  applyLifeChangeProposal, createLifeChangeProposal, parseLifeOSCommand,
  type LifeChangeProposalStore, type StoredLifeChangeProposal,
} from "@/server/life-change-proposals";

const io = vi.hoisted(() => ({ read: vi.fn(), propose: vi.fn(), apply: vi.fn() }));
vi.mock("@/lib/storage/workspace", () => ({ getWorkspaceId: () => "workspace_test", WORKSPACE_HEADER: "x-lifeos-workspace" }));
vi.mock("@/lib/storage/indexed-db-snapshot-cache", () => ({
  pruneSyncedOfflineMutations: async () => undefined,
  readOfflineMutations: async () => [],
  readCachedSnapshot: async () => null,
  writeCachedSnapshot: async () => undefined,
}));
vi.mock("@/lib/storage/worker-repository", () => ({
  WorkerLifeOSRepository: class {
    lastReadSource: string | null = null;
    async getSnapshot() {
      const { source, snapshot } = await io.read();
      this.lastReadSource = source;
      return snapshot;
    }
  },
}));
vi.mock("@/lib/commands/life-change-client", async (original) => ({
  ...await original<typeof import("@/lib/commands/life-change-client")>(),
  requestLifeChangeProposal: io.propose,
  requestApplyLifeChangeProposal: io.apply,
}));
import { OutlookIcsImport } from "./outlook-ics-import";

/** The real proposal rules over an in-memory workspace. */
class Workspace implements LifeChangeProposalStore {
  snapshot: LifeOSSnapshot = { ...EMPTY_SNAPSHOT, events: [] };
  revision = 0;
  proposals = new Map<string, StoredLifeChangeProposal>();
  getSnapshot() { return this.snapshot; }
  getWorkspaceRevision() { return this.revision; }
  getLifeChangeProposal(id: string) { return this.proposals.get(id); }
  saveLifeChangeProposal(record: StoredLifeChangeProposal) { this.proposals.set(record.proposal.id, record); }
  commitLifeChangeProposal(record: StoredLifeChangeProposal, changes: AppliedChangeSet) {
    this.proposals.set(record.proposal.id, record);
    this.revision += 1;
    const ids = new Set(changes.changes.map((change) => change.entityId));
    const saved = changes.changes.flatMap((change) => change.after ? [JSON.parse(JSON.stringify(change.after)) as CalendarEvent] : []);
    this.snapshot = { ...this.snapshot, events: [...this.snapshot.events.filter((event) => !ids.has(event.id)), ...saved] };
    return true;
  }
  getChangeSet() { return undefined; }
  commitUndo() { return undefined; }
}

let workspace: Workspace;
let root: Root;
let host: HTMLDivElement;

const ics = (...events: string[][]) => [
  "BEGIN:VCALENDAR", ...events.flatMap((lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"]), "END:VCALENDAR",
].join("\r\n");
const meeting = (uid: string, title: string, day = "20260909", ...extra: string[]) => [
  `UID:${uid}`, `SUMMARY:${title}`,
  `DTSTART;TZID=Central Standard Time:${day}T100000`, `DTEND;TZID=Central Standard Time:${day}T110000`, ...extra,
];
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
async function choose(text: string) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [{ name: "calendar.ics", text: async () => text }] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
}
const importButton = () => [...host.querySelectorAll("button")].find((button) => /^(Import |Already)/.test(button.textContent ?? ""));
async function runImport() {
  await act(async () => { importButton()!.click(); });
  await settle();
}
const titles = () => workspace.snapshot.events.map((event) => `${event.title} ${event.start.slice(0, 10)}`).sort();

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => { queueMicrotask(() => run(0)); return 1; });
  workspace = new Workspace();
  io.read.mockReset().mockImplementation(async () => ({ source: "worker", snapshot: structuredClone(workspace.snapshot) }));
  io.propose.mockReset().mockImplementation(async (command: LifeOSCommand) =>
    (await createLifeChangeProposal({ command: parseLifeOSCommand(JSON.parse(JSON.stringify(command))) }, workspace)).proposal);
  io.apply.mockReset().mockImplementation((id: string) => applyLifeChangeProposal(id, workspace));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(OutlookIcsImport)); });
  await settle();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("does not duplicate events when a stopped import is run again", async () => {
  await choose(ics(meeting("a", "First", "20260909"), meeting("b", "Second", "20260910")));
  const before = structuredClone(workspace.snapshot);
  // The connection drops after the first event. Only the copy saved on the device can be read.
  io.propose.mockImplementationOnce(io.propose.getMockImplementation()!).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  io.read.mockResolvedValueOnce({ source: "worker", snapshot: before }).mockResolvedValueOnce({ source: "cache", snapshot: before });
  await runImport();
  expect(titles()).toEqual(["First 2026-09-09"]);
  expect(host.textContent).toContain("Imported 1 of 2 before stopping");

  await runImport();
  expect(titles()).toEqual(["First 2026-09-09", "Second 2026-09-10"]);
});

it("does not import while only a saved copy of the calendar can be read", async () => {
  await choose(ics(meeting("a", "First")));
  io.read.mockResolvedValue({ source: "cache", snapshot: structuredClone(workspace.snapshot) });
  await runImport();
  expect(titles()).toEqual([]);
  expect(host.textContent).toContain("Connect to the internet");
});

it("replaces a repeating event when a later export changes one of its days", async () => {
  const rule = "RRULE:FREQ=WEEKLY;UNTIL=20260923T150000Z;BYDAY=WE";
  await choose(ics(meeting("lab", "Lab", "20260909", rule)));
  await runImport();
  expect(workspace.snapshot.events).toHaveLength(1);

  await choose(ics(meeting("lab", "Lab", "20260909", rule, "EXDATE;TZID=Central Standard Time:20260916T100000")));
  await runImport();
  expect(titles()).toEqual(["Lab 2026-09-09", "Lab 2026-09-23"]);
  expect(workspace.snapshot.events.every((event) => event.recurrence === undefined)).toBe(true);
  expect(importButton()?.textContent).toBe("Already imported");
});

it("stops an event repeating when a later export no longer repeats it", async () => {
  await choose(ics(meeting("talk", "Talk", "20260909", "RRULE:FREQ=WEEKLY;BYDAY=WE")));
  await runImport();
  await choose(ics(meeting("talk", "Talk", "20260909")));
  await runImport();
  expect(workspace.snapshot.events).toHaveLength(1);
  expect(workspace.snapshot.events[0].recurrence).toBeUndefined();
});

it("tells events apart when one id starts with another", async () => {
  await choose(ics(meeting("event-12", "Twelve")));
  await runImport();
  await choose(ics(meeting("event-1", "One", "20260910")));
  await runImport();
  expect(titles()).toEqual(["One 2026-09-10", "Twelve 2026-09-09"]);
});

it("imports an event with a very long description and the ones after it", async () => {
  await choose(ics(
    meeting("long", "Long", "20260909", "LOCATION:SCI 1.210", `DESCRIPTION:${"Join online. ".repeat(600)}`),
    meeting("next", "Next", "20260910"),
  ));
  await runImport();
  expect(titles()).toEqual(["Long 2026-09-09", "Next 2026-09-10"]);
  expect(workspace.snapshot.events[0].notes).toContain("Location: SCI 1.210");
  expect(importButton()?.textContent).toBe("Already imported");
});
