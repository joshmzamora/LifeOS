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

function sameImportedEvent(event: Event, item: OutlookIcsImportItem): boolean {
  const notes = event.notes ?? "";
  if (!notes.includes(`Outlook ICS UID: ${item.uid}`)) return false;
  if (item.recurrenceKey) return notes.includes(`Outlook recurrence: ${item.recurrenceKey}`);
  return !notes.includes("Outlook recurrence:");
}

function equivalentImportedInput(event: Event, input: EventInput): boolean {
  return exactCalendarMatch(event, input) &&
    event.category === input.category &&
    event.schedulingType === input.schedulingType &&
    (event.notes ?? "") === (input.notes ?? "");
}

function importPlan(events: Event[], parsed: OutlookIcsImportResult): PlannedImport[] {
  return parsed.items.map((item) => {
    const imported = events.find((event) => sameImportedEvent(event, item));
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
      ? { kind: "update_event", eventId: plan.existingId!, patch: plan.item.input }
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
    const pending = plan.filter((item) => item.action !== "skip");
    if (!pending.length || busy) {
      if (!busy) setMessage("Everything in this file is already in LifeOS.");
      return;
    }
    setBusy(true);
    setMessage(null);
    const workspaceId = getWorkspaceId();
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
      setMessage(`Imported ${counts.create} new event${counts.create === 1 ? "" : "s"}${counts.update ? ` and updated ${counts.update}` : ""}. ${counts.skip ? `${counts.skip} already matched LifeOS and were skipped.` : ""}`.trim());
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
    <div className={styles.card}>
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
