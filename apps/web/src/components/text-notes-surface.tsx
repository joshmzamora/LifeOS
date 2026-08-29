"use client";

import {
  ArrowLeft,
  Check,
  Copy,
  FileAudio,
  FileText,
  MessageCircle,
  NotebookPen,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createTextNote,
  noteSearchText,
  touchNote,
  type LifeNote,
} from "@/lib/notes/note-model";
import { deleteNote, listNotes, saveNote, syncPendingNotes } from "@/lib/notes/notes-repository";
import { askBrowserAssistant, pingBrowserAssistantBridge } from "@/lib/coordinator/browser-assistant-bridge";
import styles from "./text-notes-surface.module.css";

type SaveState = "saved" | "saving" | "offline";

const CHATGPT_URL = "https://chatgpt.com/";

function sortedNotes(notes: LifeNote[]): LifeNote[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function timestamp(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function notePreview(note: LifeNote): string {
  if (note.mode === "text") return (note.content ?? "").replace(/\s+/g, " ").trim() || "Empty note";
  if (note.mode === "voice") return (note.transcript ?? "").replace(/\s+/g, " ").trim() || "Voice note";
  return `${note.ink?.pages.length ?? 1} handwritten page${(note.ink?.pages.length ?? 1) === 1 ? "" : "s"}`;
}

function noteContext(note: LifeNote): string {
  const body = note.mode === "text"
    ? note.content ?? ""
    : note.mode === "voice"
      ? note.transcript ?? ""
      : "[This note is handwritten. Its ink has not been converted to searchable text yet.]";
  return [
    `Title: ${note.title}`,
    (note.tags ?? []).length ? `Tags: ${(note.tags ?? []).join(", ")}` : "",
    note.links.length ? `LifeOS links: ${note.links.map((link) => `${link.kind}: ${link.label}`).join(", ")}` : "",
    "",
    "Note:",
    body,
  ].filter(Boolean).join("\n");
}

function modeIcon(note: LifeNote) {
  if (note.mode === "text") return <FileText size={17} />;
  if (note.mode === "voice") return <FileAudio size={17} />;
  return <NotebookPen size={17} />;
}

export function TextNotesSurface() {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<LifeNote[]>([]);
  const notesRef = useRef<LifeNote[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [mobileList, setMobileList] = useState(true);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const saveTimers = useRef(new Map<string, number>());

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantQuestion, setAssistantQuestion] = useState("");
  const [assistantAnswer, setAssistantAnswer] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantStatus, setAssistantStatus] = useState("");
  const [manualChatGPT, setManualChatGPT] = useState(false);

  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);

  useEffect(() => {
    const show = () => {
      setLoading(true);
      setOpen(true);
    };
    const hide = () => setOpen(false);
    window.addEventListener("lifeos:open-notes", show);
    window.addEventListener("lifeos:close-notes", hide);
    return () => {
      window.removeEventListener("lifeos:open-notes", show);
      window.removeEventListener("lifeos:close-notes", hide);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void listNotes().then(({ notes: loaded, source }) => {
      if (cancelled) return;
      const next = sortedNotes(loaded);
      setNotes(next);
      notesRef.current = next;
      setSelectedId((current) => current && next.some((note) => note.id === current) ? current : next[0]?.id ?? null);
      setSaveState(source === "cloud" ? "saved" : "offline");
      setLoading(false);
    }).catch(() => {
      if (!cancelled) {
        setSaveState("offline");
        setLoading(false);
      }
    });
    const online = () => void syncPendingNotes().then(() => setSaveState("saved"));
    window.addEventListener("online", online);
    return () => {
      cancelled = true;
      window.removeEventListener("online", online);
    };
  }, [open]);

  const selected = notes.find((note) => note.id === selectedId) ?? null;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return notes;
    return notes.filter((note) => noteSearchText(note).includes(query));
  }, [notes, search]);

  const cancelPendingSave = useCallback((id: string) => {
    const timer = saveTimers.current.get(id);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    saveTimers.current.delete(id);
  }, []);

  const persistSoon = useCallback((next: LifeNote) => {
    cancelPendingSave(next.id);
    setSaveState("saving");
    const timer = window.setTimeout(() => {
      saveTimers.current.delete(next.id);
      void saveNote(next).then((source) => setSaveState(source === "cloud" ? "saved" : "offline"));
    }, 450);
    saveTimers.current.set(next.id, timer);
  }, [cancelPendingSave]);

  const replaceNote = useCallback((next: LifeNote, immediate = false) => {
    setNotes((current) => sortedNotes([next, ...current.filter((note) => note.id !== next.id)]));
    notesRef.current = sortedNotes([next, ...notesRef.current.filter((note) => note.id !== next.id)]);
    if (immediate) {
      cancelPendingSave(next.id);
      setSaveState("saving");
      void saveNote(next).then((source) => setSaveState(source === "cloud" ? "saved" : "offline"));
    } else {
      persistSoon(next);
    }
  }, [cancelPendingSave, persistSoon]);

  const createNote = useCallback(() => {
    const note = createTextNote();
    setSelectedId(note.id);
    setMobileList(false);
    replaceNote(note, true);
    setAssistantOpen(false);
  }, [replaceNote]);

  const patchSelected = useCallback((patch: Partial<LifeNote>) => {
    const current = notesRef.current.find((note) => note.id === selectedId);
    if (!current) return;
    replaceNote(touchNote(current, patch));
  }, [replaceNote, selectedId]);

  useEffect(() => {
    if (!open) return;
    const keyboard = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        createNote();
      }
      if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        setMobileList(true);
        window.setTimeout(() => searchRef.current?.focus(), 20);
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [createNote, open]);

  async function removeSelected() {
    if (!selected || !window.confirm(`Delete “${selected.title}”?`)) return;
    cancelPendingSave(selected.id);
    const next = notes.filter((note) => note.id !== selected.id);
    setNotes(next);
    notesRef.current = next;
    setSelectedId(next[0]?.id ?? null);
    setAssistantOpen(false);
    setSaveState("saving");
    const source = await deleteNote(selected.id);
    setSaveState(source === "cloud" ? "saved" : "offline");
  }

  function togglePin() {
    if (!selected) return;
    replaceNote(touchNote(selected, { pinned: !selected.pinned }), true);
  }

  async function copyCurrentNote() {
    if (!selected) return;
    await navigator.clipboard.writeText(noteContext(selected));
    setAssistantStatus("Note copied.");
  }

  async function askChatGPT(question: string) {
    if (!selected || assistantBusy) return;
    const request = question.trim() || "Help me understand and improve these notes.";
    const prompt = [
      noteContext(selected),
      "",
      "User request:",
      request,
    ].join("\n");

    setAssistantOpen(true);
    setAssistantBusy(true);
    setAssistantAnswer("");
    setManualChatGPT(false);
    setAssistantStatus("Checking for the LifeOS ChatGPT bridge…");

    try {
      const bridge = await pingBrowserAssistantBridge();
      if (bridge.available && bridge.providers?.includes("chatgpt")) {
        setAssistantStatus("ChatGPT is reading this note…");
        const answer = await askBrowserAssistant("chatgpt", prompt);
        setAssistantAnswer(answer);
        setAssistantStatus("Answer returned from ChatGPT.");
        return;
      }

      await navigator.clipboard.writeText(prompt);
      setManualChatGPT(true);
      setAssistantStatus("Automatic bridge is not available on this browser. The note and request are copied for ChatGPT.");
    } catch (error) {
      setAssistantStatus(error instanceof Error ? error.message : "ChatGPT handoff failed.");
    } finally {
      setAssistantBusy(false);
    }
  }

  function addAssistantAnswer() {
    if (!assistantAnswer.trim()) return;
    if (selected?.mode === "text") {
      const current = selected.content?.trimEnd() ?? "";
      patchSelected({ content: `${current}${current ? "\n\n" : ""}ChatGPT\n${assistantAnswer.trim()}\n` });
      setAssistantStatus("Added to note.");
      return;
    }
    const note = createTextNote();
    const next = touchNote(note, {
      title: `ChatGPT · ${selected?.title ?? "Note"}`,
      content: assistantAnswer.trim(),
      tags: selected?.tags ?? [],
      links: selected?.links ?? note.links,
    });
    setSelectedId(next.id);
    setMobileList(false);
    replaceNote(next, true);
    setAssistantStatus("Created a text note from the answer.");
  }

  if (!open) return null;

  return (
    <section className={styles.surface} aria-label="LifeOS Notes">
      <header className={styles.topbar}>
        <button type="button" className={styles.iconButton} onClick={() => setOpen(false)} aria-label="Close Notes"><X size={19} /></button>
        <div className={styles.heading}><strong>Notes</strong><small data-state={saveState}>{saveState === "saving" ? "Saving…" : saveState === "offline" ? "Saved offline" : "Synced"}</small></div>
        <button type="button" className={styles.newButton} onClick={createNote}><Plus size={17} /><span>New note</span></button>
      </header>

      <div className={styles.workspace} data-mobile-list={mobileList || !selected}>
        <aside className={styles.sidebar}>
          <div className={styles.sidebarTop}>
            <label className={styles.search}><Search size={15} /><input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search notes" /></label>
            <span>{notes.length} {notes.length === 1 ? "note" : "notes"}</span>
          </div>
          <div className={styles.noteList}>
            {loading && <p className={styles.empty}>Loading notes…</p>}
            {!loading && filtered.length === 0 && <p className={styles.empty}>No notes yet. Make one in a second.</p>}
            {filtered.map((note) => (
              <button key={note.id} type="button" data-active={note.id === selectedId} onClick={() => { setSelectedId(note.id); setMobileList(false); setAssistantOpen(false); }}>
                <span className={styles.noteIcon}>{modeIcon(note)}</span>
                <span className={styles.noteCopy}><strong>{note.title || "Untitled note"}</strong><small>{notePreview(note)}</small></span>
                <span className={styles.noteTime}>{note.pinned && <Pin size={10} />} {timestamp(note.updatedAt)}</span>
              </button>
            ))}
          </div>
        </aside>

        <main className={styles.editor}>
          {!selected ? (
            <div className={styles.emptyEditor}><FileText size={32} /><strong>Start a note</strong><p>Fast text notes that sync with the rest of LifeOS.</p><button type="button" onClick={createNote}><Plus size={17} /> New note</button></div>
          ) : (
            <>
              <div className={styles.editorToolbar}>
                <button type="button" className={styles.mobileBack} onClick={() => setMobileList(true)} aria-label="Back to notes"><ArrowLeft size={18} /></button>
                <div className={styles.editorMeta}><span>{selected.mode === "text" ? "Text note" : selected.mode === "voice" ? "Voice note" : "Handwritten note"}</span><small>Updated {timestamp(selected.updatedAt)}</small></div>
                <div className={styles.editorActions}>
                  <button type="button" onClick={() => void copyCurrentNote()} aria-label="Copy note"><Copy size={16} /></button>
                  <button type="button" className={styles.chatButton} onClick={() => setAssistantOpen((value) => !value)} aria-label="Ask ChatGPT"><MessageCircle size={16} /><span>Ask ChatGPT</span></button>
                  <button type="button" data-active={selected.pinned} onClick={togglePin} aria-label="Pin note"><Pin size={16} /></button>
                  <button type="button" onClick={() => void removeSelected()} aria-label="Delete note"><Trash2 size={16} /></button>
                </div>
              </div>

              {selected.mode === "text" ? (
                <div className={styles.textEditor}>
                  <input className={styles.titleInput} value={selected.title} onChange={(event) => patchSelected({ title: event.target.value })} placeholder="Note title" />
                  <input className={styles.tagsInput} value={(selected.tags ?? []).join(", ")} onChange={(event) => patchSelected({ tags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean) })} placeholder="Tags: physics, exam 1, gu lab" />
                  <textarea className={styles.bodyInput} value={selected.content ?? ""} onChange={(event) => patchSelected({ content: event.target.value })} placeholder="Start typing…" autoFocus />
                </div>
              ) : selected.mode === "voice" ? (
                <div className={styles.legacyNote}><FileAudio size={30} /><strong>{selected.title}</strong><span>Transcript</span><p>{selected.transcript || "No transcript was captured."}</p></div>
              ) : (
                <div className={styles.legacyNote}><NotebookPen size={30} /><strong>{selected.title}</strong><p>This handwritten note has {selected.ink?.pages.length ?? 1} page{(selected.ink?.pages.length ?? 1) === 1 ? "" : "s"}. Handwriting stays preserved in LifeOS.</p></div>
              )}

              {assistantOpen && (
                <aside className={styles.assistantPanel} aria-label="Ask ChatGPT about note">
                  <div className={styles.assistantHeader}><div><Sparkles size={16} /><strong>ChatGPT</strong></div><button type="button" onClick={() => setAssistantOpen(false)} aria-label="Close ChatGPT panel"><X size={16} /></button></div>
                  <div className={styles.quickPrompts}>
                    {["Summarize this", "Explain this simply", "Quiz me on this", "Find gaps or mistakes"].map((prompt) => <button key={prompt} type="button" onClick={() => { setAssistantQuestion(prompt); void askChatGPT(prompt); }} disabled={assistantBusy}>{prompt}</button>)}
                  </div>
                  <div className={styles.askRow}><input value={assistantQuestion} onChange={(event) => setAssistantQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void askChatGPT(assistantQuestion); }} placeholder="Ask anything about this note…" /><button type="button" onClick={() => void askChatGPT(assistantQuestion)} disabled={assistantBusy}>{assistantBusy ? "Asking…" : "Ask"}</button></div>
                  {assistantStatus && <p className={styles.assistantStatus}>{assistantStatus}</p>}
                  {manualChatGPT && <button type="button" className={styles.openChatGPT} onClick={() => window.open(CHATGPT_URL, "_blank", "noopener,noreferrer")}><MessageCircle size={15} /> Open ChatGPT</button>}
                  {assistantAnswer && <div className={styles.answer}><p>{assistantAnswer}</p><button type="button" onClick={addAssistantAnswer}><Check size={14} /> Add to note</button></div>}
                </aside>
              )}
            </>
          )}
        </main>
      </div>
    </section>
  );
}
