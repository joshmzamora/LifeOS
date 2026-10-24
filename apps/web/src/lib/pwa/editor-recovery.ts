import { profileSessionStorage } from "@/lib/storage/profile-storage";
export type EditorRecoveryState =
  | { type: "item"; kind: "event" | "task"; editingId?: string }
  | { type: "routine"; editingId?: string };

export type FormDraft = Record<string, string | string[]>;

export const EDITOR_RECOVERY_STORAGE_KEY = "lifeos.editor-recovery.v1";
const ITEM_DRAFT_PREFIX = "lifeos.item-draft.v1:";
const ROUTINE_DRAFT_PREFIX = "lifeos.routine-draft.v1:";

export function isStandaloneLifeOS(): boolean {
  return typeof document !== "undefined"
    && document.documentElement.dataset.lifeosStandalone === "true";
}

function sessionStorageOrNull(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return profileSessionStorage();
  } catch {
    return null;
  }
}

export function readEditorRecoveryState(): EditorRecoveryState | null {
  if (!isStandaloneLifeOS()) return null;
  const storage = sessionStorageOrNull();
  if (!storage) return null;
  try {
    const raw = storage.getItem(EDITOR_RECOVERY_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<EditorRecoveryState>;
    if (value.type === "item" && (value.kind === "event" || value.kind === "task")) {
      return {
        type: "item",
        kind: value.kind,
        ...(typeof value.editingId === "string" ? { editingId: value.editingId } : {}),
      };
    }
    if (value.type === "routine") {
      return {
        type: "routine",
        ...(typeof value.editingId === "string" ? { editingId: value.editingId } : {}),
      };
    }
  } catch {
    // Corrupt recovery state should never keep LifeOS from opening normally.
  }
  return null;
}

export function writeEditorRecoveryState(state: EditorRecoveryState): void {
  if (!isStandaloneLifeOS()) return;
  const storage = sessionStorageOrNull();
  if (!storage) return;
  try {
    storage.setItem(EDITOR_RECOVERY_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Recovery is best-effort; the editor remains fully usable without storage.
  }
}

export function clearEditorRecoveryState(): void {
  const storage = sessionStorageOrNull();
  if (!storage) return;
  try {
    storage.removeItem(EDITOR_RECOVERY_STORAGE_KEY);
  } catch {
    // Nothing else should depend on recovery cleanup succeeding.
  }
}

export function itemDraftStorageKey(kind: "event" | "task", editingId?: string): string {
  return `${ITEM_DRAFT_PREFIX}${kind}:${editingId ?? "new"}`;
}

export function routineDraftStorageKey(editingId?: string): string {
  return `${ROUTINE_DRAFT_PREFIX}${editingId ?? "new"}`;
}

export function readFormDraft(key: string): FormDraft | null {
  if (!isStandaloneLifeOS()) return null;
  const storage = sessionStorageOrNull();
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    // Draft field names can be arbitrary; a null prototype prevents special names
    // such as __proto__ or toString from corrupting recovered values.
    const result: FormDraft = Object.create(null);
    for (const [name, value] of Object.entries(parsed)) {
      if (typeof value === "string") result[name] = value;
      else if (Array.isArray(value) && value.every((item) => typeof item === "string")) result[name] = value;
    }
    return result;
  } catch {
    return null;
  }
}

export function writeFormDraft(key: string, draft: FormDraft): void {
  if (!isStandaloneLifeOS()) return;
  const storage = sessionStorageOrNull();
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(draft));
  } catch {
    // Draft persistence is deliberately best-effort.
  }
}

export function clearFormDraft(key: string): void {
  const storage = sessionStorageOrNull();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // The editor can still close if cleanup is unavailable.
  }
}

export function formDraftFromData(data: FormData): FormDraft {
  const draft: FormDraft = Object.create(null);
  for (const [name, value] of data.entries()) {
    if (typeof value !== "string") continue;
    const existing = draft[name];
    if (existing === undefined) draft[name] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else draft[name] = [existing, value];
  }
  return draft;
}

export function draftString(draft: FormDraft | null, name: string, fallback: string): string {
  const value = draft?.[name];
  return typeof value === "string" ? value : fallback;
}

export function draftStrings(draft: FormDraft | null, name: string, fallback: string[]): string[] {
  const value = draft?.[name];
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return [value];
  return fallback;
}

export function draftHas(draft: FormDraft | null, name: string, fallback: boolean): boolean {
  if (!draft) return fallback;
  return Object.hasOwn(draft, name);
}
