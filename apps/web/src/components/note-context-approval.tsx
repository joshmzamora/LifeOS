"use client";

import { BookOpen, CalendarDays, Check, Link2, ListTodo } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { loadAcademicWorkspace } from "@/lib/academics/academic-workspace";
import { suggestNoteContext, type NoteContextSuggestion } from "@/lib/notes/note-context";
import { touchNote, type LifeNote, type NoteLink } from "@/lib/notes/note-model";
import { listNotes, saveNote } from "@/lib/notes/notes-repository";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";
import styles from "./note-context-approval.module.css";

const MIN_CONFIDENCE = 0.8;

function iconFor(kind: NoteContextSuggestion["kind"]) {
  if (kind === "course") return <BookOpen aria-hidden="true" size={15} />;
  if (kind === "event") return <CalendarDays aria-hidden="true" size={15} />;
  return <ListTodo aria-hidden="true" size={15} />;
}

function activeNoteTitle(surface: HTMLElement): string | null {
  const buttons = [...surface.querySelectorAll<HTMLButtonElement>('button[data-active="true"]')];
  for (const button of buttons) {
    const title = button.querySelector("strong")?.textContent?.trim();
    if (title) return title;
  }
  return null;
}

function linkFromSuggestion(suggestion: NoteContextSuggestion): NoteLink {
  return {
    kind: suggestion.kind,
    id: suggestion.id,
    label: suggestion.label,
  };
}

function alreadyLinked(note: LifeNote, suggestion: NoteContextSuggestion): boolean {
  return note.links.some((link) => link.kind === suggestion.kind && link.id === suggestion.id);
}

export function NoteContextApproval() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [note, setNote] = useState<LifeNote | null>(null);
  const [suggestions, setSuggestions] = useState<NoteContextSuggestion[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const lookupGeneration = useRef(0);

  const resolveSelection = useCallback(async (surface: HTMLElement) => {
    const title = activeNoteTitle(surface);
    if (!title) {
      setNote(null);
      setSuggestions([]);
      return;
    }
    const generation = ++lookupGeneration.current;
    const { notes } = await listNotes();
    if (generation !== lookupGeneration.current) return;
    const selected = notes
      .filter((candidate) => candidate.title === title)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0] ?? null;
    setNote(selected);
    if (!selected) {
      setSuggestions([]);
      return;
    }

    try {
      const [snapshot] = await Promise.all([
        new WorkerLifeOSRepository().getSnapshot(),
      ]);
      if (generation !== lookupGeneration.current) return;
      const academics = loadAcademicWorkspace(window.localStorage);
      const next = suggestNoteContext({
        note: selected,
        snapshot,
        courses: academics.courses,
      })
        .filter((suggestion) => suggestion.confidence >= MIN_CONFIDENCE)
        .filter((suggestion) => !alreadyLinked(selected, suggestion))
        .slice(0, 2);
      setSuggestions(next);
    } catch {
      if (generation === lookupGeneration.current) setSuggestions([]);
    }
  }, []);

  useEffect(() => {
    let inserted: HTMLElement | null = null;
    let frame = 0;
    let currentSurface: HTMLElement | null = null;

    const sync = () => {
      frame = 0;
      const surface = document.querySelector<HTMLElement>('section[aria-label="Notes"]');
      currentSurface = surface;
      if (!surface) {
        setHost(null);
        setNote(null);
        setSuggestions([]);
        return;
      }
      const editor = surface.querySelector<HTMLElement>("main");
      const first = editor?.firstElementChild;
      if (!editor || !first || !activeNoteTitle(surface)) {
        setHost(null);
        setNote(null);
        setSuggestions([]);
        return;
      }
      if (!inserted || !inserted.isConnected) {
        inserted = document.createElement("div");
        inserted.dataset.lifeosNoteContextHost = "true";
      }
      first.insertAdjacentElement("afterend", inserted);
      setHost(inserted);
      void resolveSelection(surface);
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-active"],
    });
    const onOpen = () => schedule();
    window.addEventListener("lifeos:open-notes", onOpen);
    schedule();

    return () => {
      lookupGeneration.current += 1;
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("lifeos:open-notes", onOpen);
      inserted?.remove();
      currentSurface = null;
    };
  }, [resolveSelection]);

  async function approve(suggestion: NoteContextSuggestion) {
    if (!note || busyId) return;
    const link = linkFromSuggestion(suggestion);
    if (note.links.some((existing) => existing.kind === link.kind && existing.id === link.id)) return;
    setBusyId(`${suggestion.kind}:${suggestion.id}`);
    setStatus(null);
    const next = touchNote(note, { links: [...note.links, link] });
    try {
      const source = await saveNote(next);
      setNote(next);
      setSuggestions((current) => current.filter((item) => !(item.kind === suggestion.kind && item.id === suggestion.id)));
      setStatus(source === "cloud" ? "Linked" : "Linked · syncing later");
      window.dispatchEvent(new CustomEvent("lifeos:note-context-linked", { detail: { noteId: next.id, link } }));
    } catch {
      setStatus("Couldn’t link yet");
    } finally {
      setBusyId(null);
    }
  }

  if (!host || !note || (suggestions.length === 0 && !status)) return null;

  return createPortal(
    <section className={styles.root} aria-label="Suggested note links">
      {suggestions.length > 0 && (
        <div className={styles.suggestions}>
          <span className={styles.spark}><Link2 aria-hidden="true" size={14} /></span>
          <div className={styles.copy}>
            <small>Looks related</small>
            <div>
              {suggestions.map((suggestion) => {
                const id = `${suggestion.kind}:${suggestion.id}`;
                return (
                  <button key={id} type="button" disabled={Boolean(busyId)} onClick={() => void approve(suggestion)}>
                    {iconFor(suggestion.kind)}
                    <span><strong>Link to {suggestion.label}</strong><small>{suggestion.reason}</small></span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {status && <div className={styles.status} role="status"><Check aria-hidden="true" size={13} />{status}</div>}
    </section>,
    host,
  );
}
