/**
 * Chore stickers: a printed code or NFC tag that finishes one chore. A sticker is only a random id
 * and the chore it belongs to; names, dates and progress always come from the suite as it is now,
 * so a renamed chore, a new week or a removed one is right without touching the sticker.
 */
import { sharedChoreDone, type SuiteOperation, type SuiteSnapshot } from "@/lib/storage/shared-suite";
import { mondayKeyOf, monthKeyOf, weekIndexForMonday, type SuitePersonId } from "@/lib/suite/suite-model";

export const STICKERS_API = "/api/chore-stickers";
/** Short, because a shorter address makes a coarser code that scans from further away. */
export const STICKER_PAGE = "/t/";
export const STICKER_LIMIT = 200;
/** 12 random bytes. */
export const STICKER_ID = /^[\w-]{16}$/;

export interface ChoreSticker {
  id: string;
  /** `rotation:<template id>` or `added:<shared chore id>`. */
  chore: string;
  title: string;
  /** The chore is gone, so the sticker does nothing. */
  removed?: true;
}

export const rotationKey = (templateId: string) => `rotation:${templateId}`;
export const addedKey = (choreId: string) => `added:${choreId}`;
export const isStickerChore = (value: unknown): value is string => typeof value === "string" && /^(rotation|added):[\w:-]{1,200}$/.test(value);

export interface StickerChore {
  title: string;
  /** null: whoever gets to it first. */
  assignee: SuitePersonId | null;
  /** Set while it is done for this day, week or month. */
  done: { by: SuitePersonId; at: string } | null;
  period: "today" | "this week" | "this month" | "";
  /** When a finished one comes back; empty for a one-off. */
  back: string;
  /** Only the rotation feeds Tide. */
  feedsTide: boolean;
  complete(id: string, actor: SuitePersonId): SuiteOperation;
  undo(id: string, actor: SuitePersonId, completedAt: string): SuiteOperation;
}

/** The chore as the suite has it at that moment, or null once it was removed. */
export function stickerChore(key: string, snapshot: SuiteSnapshot, when: Date): StickerChore | null {
  const split = key.indexOf(":");
  const [kind, ref, at] = [key.slice(0, split), key.slice(split + 1), when.getTime()];
  if (kind === "rotation") {
    const item = snapshot.instances.find((instance) => instance.templateId === ref
      && instance.periodKey === (instance.cadence === "weekly" ? mondayKeyOf(when) : monthKeyOf(when)));
    if (!item) return null;
    return {
      title: item.title, assignee: item.assignee, feedsTide: true,
      done: item.completedBy && item.completedAt ? { by: item.completedBy, at: item.completedAt } : null,
      period: item.cadence === "weekly" ? "this week" : "this month",
      back: item.cadence === "weekly" ? "next week" : "next month",
      complete: (id, actor) => ({ id, kind: "complete-instance", instanceId: item.id, actor, at }),
      undo: (id, actor, completedAt) => ({ id, kind: "uncomplete-instance", instanceId: item.id, actor, completedAt }),
    };
  }
  const chore = snapshot.chores?.find((entry) => entry.id === ref);
  if (!chore) return null;
  const secondWeek = chore.completedAt !== null && weekIndexForMonday(mondayKeyOf(when)) > weekIndexForMonday(mondayKeyOf(chore.completedAt));
  return {
    title: chore.title, assignee: chore.assignee, feedsTide: false,
    done: sharedChoreDone(chore, when) ? { by: chore.completedBy!, at: chore.completedAt! } : null,
    period: ({ once: "", daily: "today", weekly: "this week", biweekly: "", monthly: "this month" } as const)[chore.repeat],
    back: { once: "", daily: "tomorrow", weekly: "next week", biweekly: secondWeek ? "next week" : "in two weeks", monthly: "next month" }[chore.repeat],
    complete: (id, actor) => ({ id, kind: "complete-chore", choreId: chore.id, actor, at }),
    undo: (id, _actor, completedAt) => ({ id, kind: "uncomplete-chore", choreId: chore.id, completedAt }),
  };
}
