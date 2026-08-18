import type { LifeNote } from "./note-model";

export interface NoteActionCandidate {
  id: string;
  noteId: string;
  title: string;
  confidence: number;
  evidence: string;
  sourceIndex: number;
}

interface ActionPattern {
  pattern: RegExp;
  confidence: number;
}

const ACTION_PATTERNS: ActionPattern[] = [
  { pattern: /^\s*(?:todo|to-do)\s*[:\-]\s*(.+)$/i, confidence: 0.99 },
  { pattern: /^\s*(?:remind me to|remember to|don['’]t forget to)\s+(.+)$/i, confidence: 0.98 },
  { pattern: /^\s*(?:i|we)\s+(?:need|have)\s+to\s+(.+)$/i, confidence: 0.96 },
  { pattern: /^\s*(?:need|have)\s+to\s+(.+)$/i, confidence: 0.94 },
  { pattern: /^\s*(?:i|we)\s+must\s+(.+)$/i, confidence: 0.95 },
  { pattern: /^\s*must\s+(.+)$/i, confidence: 0.93 },
  { pattern: /^\s*(?:i|we)\s+should\s+(.+)$/i, confidence: 0.82 },
];

const BULLET_ACTION_VERBS = new Set([
  "add",
  "apply",
  "ask",
  "book",
  "buy",
  "call",
  "check",
  "complete",
  "email",
  "finish",
  "follow",
  "message",
  "pay",
  "practice",
  "prepare",
  "read",
  "register",
  "reply",
  "review",
  "schedule",
  "send",
  "submit",
  "study",
  "update",
  "upload",
  "visit",
  "write",
]);

const NEGATIVE_PREFIX = /^(?:i|we)?\s*(?:do not|don['’]t|didn['’]t|shouldn['’]t|should not|won['’]t|will not|no need to|never)\b/i;
const TRAILING_FILLER = /\s+(?:okay|ok|yeah|right)\s*$/i;

function segments(transcript: string): string[] {
  return transcript
    .replace(/\r/g, "")
    .split(/\n+|(?<=[.!?])\s+/)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function cleanActionTitle(value: string): string {
  let title = value
    .replace(TRAILING_FILLER, "")
    .replace(/^[\s:;,.–—-]+|[\s:;,.–—-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!title) return "";
  title = title.charAt(0).toUpperCase() + title.slice(1);
  return title.length > 140 ? `${title.slice(0, 139).trimEnd()}…` : title;
}

function normalizedTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stableId(noteId: string, title: string): string {
  const input = `${noteId}|${normalizedTitle(title)}`;
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `note-action-${(hash >>> 0).toString(36)}`;
}

function bulletAction(segment: string): { title: string; confidence: number } | null {
  const match = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/.exec(segment);
  if (!match) return null;
  const body = match[1].trim();
  const firstWord = body.toLowerCase().match(/^[a-z]+/)?.[0];
  if (!firstWord || !BULLET_ACTION_VERBS.has(firstWord)) return null;
  return { title: body, confidence: 0.88 };
}

function candidateFromSegment(segment: string): { title: string; confidence: number } | null {
  if (NEGATIVE_PREFIX.test(segment)) return null;

  for (const entry of ACTION_PATTERNS) {
    const match = entry.pattern.exec(segment);
    if (!match?.[1]) continue;
    const title = cleanActionTitle(match[1]);
    if (title) return { title, confidence: entry.confidence };
  }

  const bullet = bulletAction(segment);
  if (!bullet) return null;
  const title = cleanActionTitle(bullet.title);
  return title ? { title, confidence: bullet.confidence } : null;
}

export function extractNoteActionCandidates(note: LifeNote): NoteActionCandidate[] {
  const transcript = note.transcript?.trim();
  if (!transcript) return [];

  const found = new Map<string, NoteActionCandidate>();
  segments(transcript).forEach((segment, sourceIndex) => {
    const action = candidateFromSegment(segment);
    if (!action) return;
    const key = normalizedTitle(action.title);
    if (!key || key.length < 3) return;

    const candidate: NoteActionCandidate = {
      id: stableId(note.id, action.title),
      noteId: note.id,
      title: action.title,
      confidence: action.confidence,
      evidence: segment.slice(0, 240),
      sourceIndex,
    };
    const existing = found.get(key);
    if (!existing || candidate.confidence > existing.confidence) found.set(key, candidate);
  });

  return [...found.values()]
    .sort((left, right) => right.confidence - left.confidence || left.sourceIndex - right.sourceIndex)
    .slice(0, 8);
}

export function approvedNoteActionCandidates(
  candidates: NoteActionCandidate[],
  approvedIds: Iterable<string>,
): NoteActionCandidate[] {
  const approved = new Set(approvedIds);
  return candidates.filter((candidate) => approved.has(candidate.id));
}
