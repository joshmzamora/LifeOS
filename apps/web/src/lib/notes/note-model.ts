export type LifeNoteMode = "handwriting" | "voice" | "text";
export type InkTool = "pen" | "highlighter";
export type NoteLinkKind = "date" | "task" | "event" | "routine" | "course";

export interface InkPoint {
  x: number;
  y: number;
  pressure: number;
  t: number;
}

export interface InkStroke {
  id: string;
  tool: InkTool;
  width: number;
  points: InkPoint[];
}

export interface InkPage {
  id: string;
  strokes: InkStroke[];
}

export interface NoteLink {
  kind: NoteLinkKind;
  id: string;
  label: string;
}

export interface VoiceAudioMetadata {
  mimeType: string;
  durationMs: number;
  byteLength: number;
  available: boolean;
}

export interface LifeNote {
  version: 1;
  id: string;
  mode: LifeNoteMode;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  links: NoteLink[];
  tags?: string[];
  content?: string;
  ink?: {
    pages: InkPage[];
  };
  transcript?: string;
  audio?: VoiceAudioMetadata;
}

export const NOTE_PAPER_WIDTH = 1200;
export const NOTE_PAPER_HEIGHT = 1600;

function timestampTitle(prefix: string, now: Date): string {
  return `${prefix} · ${new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(now)}`;
}

export function createTextNote(now = new Date()): LifeNote {
  const iso = now.toISOString();
  return {
    version: 1,
    id: crypto.randomUUID(),
    mode: "text",
    title: "Untitled note",
    createdAt: iso,
    updatedAt: iso,
    pinned: false,
    links: [{ kind: "date", id: iso.slice(0, 10), label: "Today" }],
    tags: [],
    content: "",
  };
}

export function createHandwritingNote(now = new Date()): LifeNote {
  const iso = now.toISOString();
  return {
    version: 1,
    id: crypto.randomUUID(),
    mode: "handwriting",
    title: timestampTitle("Notebook", now),
    createdAt: iso,
    updatedAt: iso,
    pinned: false,
    links: [{ kind: "date", id: iso.slice(0, 10), label: "Today" }],
    ink: {
      pages: [{ id: crypto.randomUUID(), strokes: [] }],
    },
  };
}

export function createVoiceNote(now = new Date()): LifeNote {
  const iso = now.toISOString();
  return {
    version: 1,
    id: crypto.randomUUID(),
    mode: "voice",
    title: timestampTitle("Voice note", now),
    createdAt: iso,
    updatedAt: iso,
    pinned: false,
    links: [{ kind: "date", id: iso.slice(0, 10), label: "Today" }],
    transcript: "",
  };
}

export function noteTitleFromTranscript(transcript: string, fallback: string): string {
  const normalized = transcript.replace(/\s+/g, " ").trim();
  if (!normalized) return fallback;
  const firstSentence = normalized.split(/(?<=[.!?])\s/)[0] ?? normalized;
  const words = firstSentence.replace(/[.!?]+$/, "").split(" ").filter(Boolean).slice(0, 8);
  const title = words.join(" ");
  if (!title) return fallback;
  return title.length > 58 ? `${title.slice(0, 57).trimEnd()}…` : title;
}

export function touchNote(note: LifeNote, patch: Partial<LifeNote>, now = new Date()): LifeNote {
  return {
    ...note,
    ...patch,
    id: note.id,
    version: 1,
    updatedAt: now.toISOString(),
  };
}

export function isLifeNote(value: unknown): value is LifeNote {
  if (!value || typeof value !== "object") return false;
  const note = value as Partial<LifeNote>;
  return note.version === 1
    && typeof note.id === "string"
    && (note.mode === "handwriting" || note.mode === "voice" || note.mode === "text")
    && typeof note.title === "string"
    && typeof note.createdAt === "string"
    && typeof note.updatedAt === "string"
    && Array.isArray(note.links);
}

export function noteSearchText(note: LifeNote): string {
  return [
    note.title,
    note.content ?? "",
    note.transcript ?? "",
    ...(note.tags ?? []),
    ...note.links.map((link) => link.label),
  ].join(" ").toLowerCase();
}