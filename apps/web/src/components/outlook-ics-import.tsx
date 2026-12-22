"use client";

import type { LifeOSCommand } from "@lifeos/commands";
import type { Event } from "@lifeos/core";
import { CalendarPlus, FileUp } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  requestApplyLifeChangeProposal,
  requestLifeChangeProposal,
} from "@/lib/commands/life-change-client";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import {
  parseOutlookIcs,
  type OutlookIcsImportItem,
  type OutlookIcsImportResult,
} from "@/lib/integrations/calendar-feed/ics-import";
import type { EventInput } from "@/lib/items/item-operations";
import { getWorkspaceId } from "@/lib/storage/workspace";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";
import { calendarFeedSettingsStyles as styles } from "@/components/lifeos-style-classes";

type ImportAction = "create" | "update" | "skip";

interface PlannedImport {
  item: OutlookIcsImportItem;
  action: ImportAction;
  existingId?: string;
}

function stable(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(",")}}`;
}

function sameTiming(event: Event, input: EventInput): boolean {
  return event.title.trim() === input.title.trim() &&
    event.start === input.start &&
    event.end === input.end;
}

function exactCalendarMatch(event: Event, input: EventInput): boolean {
  return sameTiming(event, input) && stable(event.recurrence) === stable(input.recurrence);
}

/** The import identity saved in an event's notes. Whole lines, because one UID can start with another. */
function importedIdentity(event: Event): { uid?: string; recurrenceKey?: string } {
  const lines = (event.notes ?? "").split("\n").map((line) => line.trim());
  const value = (label: string) => lines.filter((line) => line.startsWith(label)).at(-1)?.slice(label.length);
  return { uid: value("Outlook ICS UID: "), recurrenceKey: value("Outlook recurrence: ") };
}

function equivalentImportedInput(event: Event, input: EventInput): boolean {
  return exactCalendarMatch(event, input) &&
    event.category === input.category &&
    event.schedulingType === input.schedulingType &&
    (event.notes ?? "") === (input.notes ?? "");
}

function importPlan(events: Event[], parsed: OutlookIcsImportResult): PlannedImport[] {
  const identities = new Map(events.map((event) => [event.id, importedIdentity(event)]));
  const replaced = new Set<string>();
  const importedAs = (uid: string, recurrenceKey?: string) => events.find((event) => {
    const identity = identities.get(event.id);
    return identity?.uid === uid && identity.recurrenceKey === recurrenceKey && !replaced.has(event.id);
  });
  return parsed.items.map((item) => {
    let imported = importedAs(item.uid, item.recurrenceKey);
    if (!imported && item.recurrenceKey) {
      // A series saved as one repeating event now arrives as separate days. Turn
      // the repeating event into the first of them so its days are not doubled.
      const series = importedAs(item.uid);
      if (series?.recurrence) {
        imported = series;
        replaced.add(series.id);
      }
    }
    if (imported) {
      return {
        item,
        action: equivalentImportedInput(imported, item.input) ? "skip" : "update",
        existingId: imported.id,
      };
    }

    // Events exported by LifeOS in the first place should never be duplicated on
    // the round trip through Outlook. Match title and the first occurrence even
    // if an older LifeOS export encoded the recurrence end slightly differently.
    if (item.uid.toLowerCase().endsWith("@lifeos") && events.some((event) => sameTiming(event, item.input))) {
      return { item, action: "skip" };
    }

    if (events.some((event) => exactCalendarMatch(event, item.input))) {
      return { item, action: "skip" };
    }
    return { item, action: "create" };
  });
}

function extracted(input: EventInput) {
  return [
    { path: "event.title", value: input.title },
    { path: "event.start", value: input.start },
    { path: "event.end", value: input.end },
    { path: "event.category", value: input.category },
  ];
}

/** Null ends a repeat. An omitted field would keep the saved one. */
function withClearedRecurrence(input: EventInput): EventInput {
  return { ...input, recurrence: input.recurrence ?? null } as EventInput;
}

function commandFor(plan: PlannedImport): LifeOSCommand {
  const now = new Date().toISOString();
  const updating = plan.action === "update" && plan.existingId;
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    receivedAt: now,
    input: { modality: "file" },
    source: {
      clientId: "lifeos-outlook-ics-import",
      clientKind: "integration",
      implementation: "outlook-ics",
    },
    intent: updating
      ? { kind: "update_event", eventId: plan.existingId!, patch: withClearedRecurrence(plan.item.input) }
      : { kind: "create_event", event: plan.item.input },
    interpretation: {
      summary: updating
        ? `Update imported calendar event “${plan.item.input.title}”.`
        : `Import calendar event “${plan.item.input.title}”.`,
      extracted: extracted(plan.item.input),
      missing: [],
      clarifications: [],
    },
  };
}

export function OutlookIcsImport() {
  const inputRef = useRef<HTMLInputElement>(null);
  const { data, refresh } = useLifeOSStore();
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<OutlookIcsImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const plan = useMemo(() => parsed ? importPlan(data.events, parsed) : [], [data.events, parsed]);
  const counts = useMemo(() => ({
    create: plan.filter((item) => item.action === "create").length,
    update: plan.filter((item) => item.action === "update").length,
    skip: plan.filter((item) => item.action === "skip").length,
  }), [plan]);

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    setProgress(null);
    setFileName(file.name);
    try {
      const result = parseOutlookIcs(await file.text());
      setParsed(result);
      if (!result.items.length) setMessage("No importable calendar events were found in this file.");
    } catch (error) {
      setParsed(null);
      setMessage(error instanceof Error ? error.message : "LifeOS could not read this calendar file.");
    }
  }

  async function runImport() {
    if (!parsed || busy) return;
    setBusy(true);
    setMessage(null);
    const workspaceId = getWorkspaceId();
    let pending: PlannedImport[];
    let skipped: number;
    try {
      // Compare with the saved calendar, not the copy on screen. After a lost
      // connection that copy lacks events that were already imported.
      const repository = new WorkerLifeOSRepository();
      const latest = await repository.getSnapshot();
      if (repository.lastReadSource !== "worker") throw new Error("LifeOS is offline.");
      const current = importPlan(latest.events, parsed);
      pending = current.filter((item) => item.action !== "skip");
      skipped = current.length - pending.length;
    } catch {
      setMessage("LifeOS can’t reach your calendar. Connect to the internet and import again.");
      setBusy(false);
      return;
    }
    const updates = pending.filter((item) => item.action === "update").length;
    const created = pending.length - updates;
    let completed = 0;
    try {
      for (const item of pending) {
        setProgress(`Importing ${completed + 1} of ${pending.length}…`);
        const proposal = await requestLifeChangeProposal(commandFor(item), { workspaceId });
        await requestApplyLifeChangeProposal(proposal.id, { workspaceId });
        completed += 1;
      }
      await refresh();
      setProgress(null);
      setMessage(`Imported ${created} new event${created === 1 ? "" : "s"}${updates ? ` and updated ${updates}` : ""}. ${skipped ? `${skipped} already matched LifeOS and were skipped.` : ""}`.trim());
    } catch (error) {
      await refresh();
      setProgress(null);
      const detail = error instanceof Error ? error.message : "The import stopped unexpectedly.";
      setMessage(`Imported ${completed} of ${pending.length} before stopping. Re-importing the same file is safe; completed events will be skipped. ${detail}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`lifeos-panel ${styles.card}`}>
      <div className={styles.heading}>
        <div className={styles.icon} aria-hidden="true"><CalendarPlus size={16} /></div>
        <div>
          <strong>Make LifeOS your calendar</strong>
          <p>
            Import an Outlook <code>.ics</code> export once. The file is parsed in your browser, then its events are saved to your LifeOS workspace so Outlook is no longer required.
          </p>
        </div>
      </div>

      <input
        ref={inputRef}
        className="lifeos-visually-hidden"
        tabIndex={-1}
        aria-label="Choose Outlook calendar file"
        type="file"
        accept=".ics,text/calendar"
        onChange={(event) => {
          void chooseFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />

      <div className={styles.actions}>
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}>
          <FileUp aria-hidden="true" size={15} /> {fileName ? "Choose another .ics" : "Choose Outlook .ics"}
        </button>
        {parsed && parsed.items.length > 0 && (
          <button type="button" className={styles.primary} onClick={() => void runImport()} disabled={busy || counts.create + counts.update === 0}>
            <CalendarPlus aria-hidden="true" size={15} />
            {busy ? "Importing…" : counts.create + counts.update === 0 ? "Already imported" : `Import ${counts.create + counts.update} changes`}
          </button>
        )}
      </div>

      {parsed && (
        <div className="lifeos-inline-summary">
          <strong>{fileName}</strong>
          <span>{parsed.sourceEventCount} Outlook entries read</span>
          <span>{counts.create} new · {counts.update} updates · {counts.skip} already in LifeOS</span>
          {parsed.warnings.slice(0, 3).map((warning) => <span key={warning}>{warning}</span>)}
          {parsed.warnings.length > 3 && <span>{parsed.warnings.length - 3} more import notes</span>}
        </div>
      )}

      {progress && <p className={styles.message} role="status">{progress}</p>}
      {message && <p className={styles.message} role="status">{message}</p>}
    </div>
  );
}
