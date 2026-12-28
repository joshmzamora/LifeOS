"use client";

/**
 * Chores, simple: yours as a checklist, one line per roommate, and a way to add
 * one. Tap a row to check it, hold it to change it. No points and no Tide here;
 * the Detailed layout (suite-chores-board.tsx) has those.
 */
import type { Task } from "@lifeos/core";
import { ArrowLeftRight, CalendarClock, Check, ChevronRight, Lock, Pencil, Plus, QrCode, Trash2, Undo2, Users } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { MoreButton, useHoldMenu, type HoldAction, type HoldMenu } from "@/components/hold-menu";
import { ChoreStickers, StickersLink } from "@/components/chore-stickers";
import { ModalSheet } from "@/components/modal-sheet";
import { TouchClick } from "@/components/touch-click";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import { playHaptic } from "@/lib/haptics";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";
import { SHARED_CHORE_FIELDS, SHARED_CHORE_LIMIT, retainedChores, parseChoreTitle, sharedChoreDone, type SharedChore, type SharedChoreRepeat } from "@/lib/storage/shared-suite";
import { SUITE_PEOPLE, isSuitePersonId, mondayKeyOf, monthKeyOf, personLabel, type SuitePersonId } from "@/lib/suite/suite-model";
import { addedKey, rotationKey } from "@/lib/suite/chore-stickers";
import { sharedCopyOf } from "@/lib/todos/finish-chore";
import { buildChoreNotes, choreMeta, choreTaskInput, choresForToday, dayAhead, firstChoreDue, isChore, nextChoreDue, todayNote } from "@/lib/todos/chore-model";

const REPEATS: Array<{ id: SharedChoreRepeat; label: string }> = [
  { id: "once", label: "Once" },
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "biweekly", label: "Every 2 weeks" },
  { id: "monthly", label: "Monthly" },
];

interface Row {
  key: string;
  title: string;
  note: string;
  /** What a sticker for it is saved under. Private chores have none. */
  sticker?: string;
  done: boolean;
  assignee: SuitePersonId | null;
  toggle(): void;
  menu(): HoldMenu;
}

/** `private`: only on this side. The task being edited, or null for a new one. */
type ChoreDraft = Pick<SharedChore, "title" | "assignee" | "repeat"> & { id: string | null; private?: { task: Task | null } };

interface SimpleChoresProps {
  /** Chores saved in this profile's private workspace, before adding one shared it. */
  privateTasks: Task[];
  onTogglePrivate(task: Task, done: boolean): Promise<void>;
  onDeletePrivate(id: string): Promise<void>;
  /** Without these, nobody can add or change a private one here. */
  onCreatePrivate?(input: NewTaskInput): Promise<void>;
  onUpdatePrivate?(id: string, input: NewTaskInput): Promise<void>;
  /** Only the chores roommates added (Detailed layout), or only yours and today's private ones (Home). */
  show?: "added" | "mine";
}

export function SimpleChores({ privateTasks, onTogglePrivate, onDeletePrivate, onCreatePrivate, onUpdatePrivate, show }: SimpleChoresProps) {
  const [me] = useState<SuitePersonId>(() => {
    const active = browserActiveProfileId();
    return isSuitePersonId(active) ? active : "josh";
  });
  const { snapshot, ready, now, status, issue, retry, mutate, confirmedChores, copyChore, completeInstance, uncompleteInstance, reassignInstance } = useSuite();
  const [draft, setDraft] = useState<ChoreDraft | null>(null);
  /** The open stickers sheet: for one chore, or null for all of them. */
  const [stickers, setStickers] = useState<{ make: string | null } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Private chores tapped but not saved yet, shown as they will be. */
  const [flipped, setFlipped] = useState<ReadonlyMap<string, boolean>>(new Map());
  const lastTap = useRef(new Map<string, symbol>());
  const saving = useRef<Promise<void>>(Promise.resolve());
  /** Chores being moved to the shared list, so two attempts don't remove the same original. */
  const moving = useRef(new Set<string>());
  const latestTasks = useRef(privateTasks);
  const { bind, open, sheet } = useHoldMenu();
  const roommates = SUITE_PEOPLE.filter((person) => person !== me);

  function giveTo(assignee: SuitePersonId | null, move: (person: SuitePersonId) => void): HoldAction[] {
    return SUITE_PEOPLE.filter((person) => person !== assignee).map((person) => ({
      label: person === me ? "I'll do it" : `Give to ${personLabel(person)}`, icon: ArrowLeftRight, onSelect: () => move(person),
    }));
  }
  const checkAction = (done: boolean, toggle: () => void): HoldAction =>
    ({ label: done ? "Mark not done" : "Mark done", icon: done ? Undo2 : Check, onSelect: toggle });

  const stickerAction = (key: string): HoldAction => ({ label: "Make a sticker", icon: QrCode, onSelect: () => setStickers({ make: key }) });

  const weekKey = mondayKeyOf(now);
  const monthKey = monthKeyOf(now);
  const rotation: Row[] = snapshot.instances
    .filter((item) => item.periodKey === (item.cadence === "weekly" ? weekKey : monthKey))
    .sort((left, right) => right.cadence.localeCompare(left.cadence))
    .map((item) => {
      const done = item.completedBy !== null;
      const toggle = () => done ? uncompleteInstance(item.id, me) : completeInstance(item.id, me);
      return {
        key: item.id, title: item.title, sticker: rotationKey(item.templateId), done, assignee: item.assignee, toggle,
        note: done ? doneBy(item.completedBy, item.assignee) : item.cadence === "monthly" ? "Any time this month" : "",
        menu: () => ({
          title: item.title,
          actions: [checkAction(done, toggle), ...(done ? [] : giveTo(item.assignee, (person) => reassignInstance(item.id, person))), stickerAction(rotationKey(item.templateId))],
        }),
      };
    });
  const added: Row[] = (snapshot.chores ?? [])
    // A finished one-off stays for the rest of the week, then leaves the list.
    .filter((chore) => chore.repeat !== "once" || !chore.completedAt || mondayKeyOf(chore.completedAt) === weekKey)
    .map((chore) => {
      const done = sharedChoreDone(chore, now);
      const giveToPerson = (assignee: SuitePersonId | null) =>
        mutate({ kind: "save-chore", choreId: chore.id, title: chore.title, assignee, repeat: chore.repeat, changed: ["assignee"] });
      const toggle = () => {
        if (done && chore.completedAt) mutate({ kind: "uncomplete-chore", choreId: chore.id, completedAt: chore.completedAt });
        else mutate({ kind: "complete-chore", choreId: chore.id, actor: me });
      };
      return {
        key: chore.id, title: chore.title, sticker: addedKey(chore.id), done, assignee: chore.assignee, toggle,
        note: done ? doneBy(chore.completedBy, chore.assignee) : chore.repeat === "once" ? "" : REPEATS.find((item) => item.id === chore.repeat)!.label,
        menu: () => ({
          title: chore.title,
          actions: [
            checkAction(done, toggle),
            { label: "Edit", icon: Pencil, onSelect: () => setDraft(chore) },
            ...giveTo(chore.assignee, giveToPerson),
            stickerAction(addedKey(chore.id)),
            { label: "Remove for everyone", icon: Trash2, destructive: true, onSelect: () => mutate({ kind: "delete-chore", choreId: chore.id }) },
          ],
        }),
      };
    });
  const rows = [...rotation, ...added];
  const mine = rows.filter((row) => row.assignee === me);
  const anyone = rows.filter((row) => row.assignee === null);

  const older = privateTasks.filter(isChore);
  const unshared = older.filter((task) => !task.completed && choreMeta(task).scope === "shared" && !(confirmedChores && sharedCopyOf(task, confirmedChores)));
  const { today, later } = choresForToday(older.filter((task) => choreMeta(task).scope === "personal"), now);
  const personalRow = (task: Task, note: string): Row => {
    const done = flipped.get(task.id) ?? task.completed;
    const toggle = () => togglePrivate(task);
    const move = (due: string) => void runPrivate(() => onUpdatePrivate!(task.id, choreTaskInput(task, choreMeta(task), due)));
    return {
      key: task.id, title: task.title, note, done, assignee: me, toggle,
      menu: () => ({
        title: task.title, detail: "Only you can see this one.",
        actions: [
          checkAction(done, toggle),
          ...(done || !onUpdatePrivate ? [] : [
            { label: "Edit", icon: Pencil, onSelect: () => setDraft({ id: task.id, title: task.title, assignee: me, repeat: choreMeta(task).frequency, private: { task } }) },
            ...(later.includes(task) ? [] : [{ label: "Do it tomorrow", icon: CalendarClock, onSelect: () => move(nextChoreDue("daily", now)) }]),
          ]),
          ...(done ? [] : [{ label: "Share with roommates", icon: Users, onSelect: () => void share([task]) }]),
          { label: "Remove", icon: Trash2, destructive: true, onSelect: () => void runPrivate(() => onDeletePrivate(task.id)) },
        ],
      }),
    };
  };
  const personal = today.map((task) => personalRow(task, todayNote(task, now)));
  const waiting = later.map((task) => personalRow(task, dayAhead(task, now)));

  /** The row changes under the finger; saving follows, one after another, so none is lost. */
  function togglePrivate(task: Task) {
    const done = !(flipped.get(task.id) ?? task.completed);
    const tap = Symbol();
    lastTap.current.set(task.id, tap);
    setFlipped((current) => new Map(current).set(task.id, done));
    void runPrivate(() => onTogglePrivate(task, done)).finally(() => {
      // Tapped again meanwhile: keep showing that until it is saved too.
      if (lastTap.current.get(task.id) !== tap) return;
      setFlipped((current) => { const next = new Map(current); next.delete(task.id); return next; });
    });
  }

  /** Changes wait their turn instead of being dropped. False when it didn't work. */
  function runPrivate(action: () => Promise<void>): Promise<boolean> {
    setMessage(null);
    setBusy(true);
    const result = saving.current.then(action).then(() => true, (error) => {
      setMessage(error instanceof Error ? error.message : "That chore could not be changed.");
      return false;
    });
    saving.current = result.then(() => undefined);
    void saving.current.finally(() => setBusy(false));
    return result;
  }

  function share(tasks: Task[]) {
    return runPrivate(async () => {
      for (const task of tasks) {
        const { assignee, frequency } = choreMeta(task);
        if (!parseChoreTitle(task.title)) throw new Error("Use a title of up to 120 characters before sharing.");
        moving.current.add(task.id);
        try {
          // Its earlier round can already be shared; that is the same chore.
          const choreId = sharedCopyOf(task, snapshot.chores ?? [])?.id ?? `task:${task.id}`;
          await copyChore({ kind: "save-chore", choreId, title: task.title, assignee: assignee === "unassigned" ? null : assignee, repeat: frequency });
          await onDeletePrivate(task.id);
        } catch (error) {
          moving.current.delete(task.id);
          throw error;
        }
      }
    });
  }

  /** Sharing that was still pending finishes by itself once the suite has the copy. */
  const finishSharing = useEffectEvent((shared: SharedChore[]) => {
    for (const task of older) {
      const copy = task.completed || moving.current.has(task.id) ? undefined : sharedCopyOf(task, shared);
      if (!copy) continue;
      moving.current.add(task.id);
      // The original was checked off here meanwhile: that counts for the shared one.
      const original = copy.id === `task:${task.id}` ? undefined : older.find((other) => copy.id === `task:${other.id}`);
      if (original?.completedAt && !sharedChoreDone(copy, now) && sharedChoreDone({ ...copy, completedBy: me, completedAt: original.completedAt }, now)) {
        mutate({ kind: "complete-chore", choreId: copy.id, actor: me });
      }
      void runPrivate(async () => {
        // Checked off or renamed while this waited its turn.
        const current = latestTasks.current.find((other) => other.id === task.id);
        if (!current || current.completed || !sharedCopyOf(current, shared)) moving.current.delete(task.id);
        // Nobody asked for this just now, so a failure only leaves the original where it is.
        else await onDeletePrivate(task.id).catch(() => undefined);
      });
    }
  });
  useEffect(() => {
    latestTasks.current = privateTasks;
    if (confirmedChores) finishSharing(confirmedChores);
  }, [confirmedChores, privateTasks, busy]);

  /** What stopped it, for the form to show, or null once it is saved. */
  function saveDraft(next: ChoreDraft): string | null {
    if (next.private) {
      const { task } = next.private;
      const meta = { scope: "personal" as const, frequency: next.repeat, assignee: me };
      // A different rhythm can bring it forward, never push it back.
      const sooner = task?.due && next.repeat !== "once" && next.repeat !== choreMeta(task).frequency
        ? [task.due, nextChoreDue(next.repeat, now)].sort((left, right) => Date.parse(left) - Date.parse(right))[0] : task?.due;
      void runPrivate(() => task
        ? onUpdatePrivate!(task.id, { ...choreTaskInput(task, { ...choreMeta(task), ...meta }, sooner), title: next.title })
        : onCreatePrivate!({ title: next.title, due: firstChoreDue(now), priority: "normal", schedulingType: "flexible", notes: buildChoreNotes(meta) }))
        // Nothing typed is lost: the form comes back as it was.
        .then((saved) => { if (!saved) setDraft((current) => current ?? next); });
      setDraft(null);
      return null;
    }
    const chores = snapshot.chores ?? [];
    const { title, assignee, repeat } = next;
    if (!next.id) {
      if (retainedChores(chores, now.getTime()).length >= SHARED_CHORE_LIMIT) return "The list is full. Remove a chore you no longer need first.";
      mutate({ kind: "save-chore", choreId: `chore:${crypto.randomUUID()}`, title, assignee, repeat });
    } else {
      // Only what was changed here, so it can't undo a roommate's change made while the form was open.
      const changed = SHARED_CHORE_FIELDS.filter((field) => next[field] !== draft?.[field]);
      if (!chores.some((chore) => chore.id === next.id)) return "This chore was removed, so it can’t be changed.";
      if (changed.length) mutate({ kind: "save-chore", choreId: next.id, title, assignee, repeat, changed });
    }
    setDraft(null);
    return null;
  }

  const overlays = <>
    {draft && <ChoreForm key={draft.id ?? "new"} draft={draft} me={me} allowPrivate={onCreatePrivate !== undefined} onSave={saveDraft} onClose={() => setDraft(null)} />}
    {stickers && <ChoreStickers make={stickers.make} chores={rows.map((row) => ({ key: row.sticker!, title: row.title }))} onClose={() => setStickers(null)} />}
    {sheet}
  </>;
  const addButton = (
    <button type="button" className="simple-add" onClick={() => setDraft({ id: null, title: "", assignee: me, repeat: "once" })}>
      <Plus size={18} aria-hidden="true" /> Add a chore
    </button>
  );

  const stickersLink = <StickersLink onOpen={() => setStickers({ make: null })} />;

  function list(items: Row[], label: string) {
    return (
      <ul className="simple-list" aria-label={label}>
        {items.map((row) => (
          <li key={row.key} className="simple-row" data-done={row.done || undefined}>
            <button type="button" className="simple-check" aria-pressed={row.done} onClick={() => { playHaptic("confirm"); row.toggle(); }} {...bind(row.menu)}>
              <span className="suite-instance-check" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
              <span className="simple-copy"><strong>{row.title}</strong>{row.note && <small>{row.note}</small>}</span>
              <TouchClick />
            </button>
            <MoreButton label={row.title} onClick={(at) => open(row.menu(), at)} />
          </li>
        ))}
      </ul>
    );
  }

  if (!ready && !snapshot.instances.length) {
    if (issue === "load") return <div className="simple-notice lifeos-retry" role="status"><span>{status}</span><button type="button" className="lifeos-action" onClick={() => void retry()}>Try again</button></div>;
    return <div className="suite-skeleton" role="status" aria-label="Loading chores"><span /><span /><span /></div>;
  }

  const laterList = waiting.length > 0 && (
    <div className="simple-list">
      <details className="simple-person">
        <summary><strong>Later</strong><span>{waiting.length}</span><ChevronRight size={17} aria-hidden="true" /></summary>
        {list(waiting, "Private chores for later")}
      </details>
    </div>
  );

  if (show === "mine") {
    return (
      <div className="home-chores" data-lifeos-haptic="manual">
        {message && <p className="chore-board_message" role="alert">{message}</p>}
        {mine.length > 0 ? list(mine, "Your chores") : personal.length + waiting.length === 0 && <p className="home-note">Nothing to do this week.</p>}
        {personal.length + waiting.length > 0 && (
          <section aria-label="Just you">
            <h3><Lock size={13} aria-hidden="true" /> Just you</h3>
            {personal.length > 0 && list(personal, "Private chores for today")}
            {laterList}
          </section>
        )}
        {addButton}
        {overlays}
      </div>
    );
  }

  if (show === "added") {
    const named = added.map((row) => ({ ...row, note: [row.assignee ? personLabel(row.assignee) : "Anyone", row.note].filter(Boolean).join(" · ") }));
    return (
      <section className="simple-group" aria-label="Added chores" data-lifeos-haptic="manual">
        <header><h2>Added chores</h2><span>{progress(added)}</span></header>
        {named.length > 0 && list(named, "Added chores")}
        {addButton}
        {stickersLink}
        {overlays}
      </section>
    );
  }

  return (
    <div className="simple-screen" data-lifeos-haptic="manual">
      {message && <p className="chore-board_message" role="alert">{message}</p>}

      <div className="simple-main">
      <section className="simple-group" aria-label="Your chores">
        <header><h2>Yours</h2><span data-done={left(mine) === 0 || undefined}>{progress(mine)}</span></header>
        {mine.length > 0 && list(mine, "Your chores")}
        {addButton}
      </section>

      {personal.length + waiting.length > 0 && (
        <section className="simple-group" aria-label="Just you">
          <header><h2>Just you</h2><span data-done={left(personal) === 0 || undefined}>{personal.length ? progress(personal) : "Nothing today"}</span></header>
          {personal.length > 0 && list(personal, "Private chores for today")}
          {laterList}
        </section>
      )}

      {anyone.length > 0 && (
        <section className="simple-group" aria-label="Anyone can do">
          <header><h2>Anyone</h2><span data-done={left(anyone) === 0 || undefined}>{progress(anyone)}</span></header>
          {list(anyone, "Chores anyone can do")}
        </section>
      )}

      </div>

      <div className="simple-side">
      <section className="simple-group" aria-label="Roommates">
        <header><h2>Roommates</h2></header>
        <div className="simple-list">
          {roommates.map((person) => {
            const theirs = rows.filter((row) => row.assignee === person);
            return (
              <details key={person} className="simple-person">
                <summary><strong>{personLabel(person)}</strong><span data-done={left(theirs) === 0 || undefined}>{progress(theirs)}</span><ChevronRight size={17} aria-hidden="true" /></summary>
                {list(theirs, `${personLabel(person)}'s chores`)}
              </details>
            );
          })}
        </div>
      </section>

      {unshared.length > 0 && (
        <section className="simple-notice" aria-label="Chores only you can see">
          <p><strong>{unshared.length === 1 ? "1 older chore is" : `${unshared.length} older chores are`} only on your side.</strong> Your roommates can&apos;t see {unshared.length === 1 ? "it" : "them"} yet.</p>
          <button type="button" className="lifeos-action" disabled={busy} onClick={() => void share(unshared)}>Share</button>
        </section>
      )}

      {stickersLink}

      <p className="simple-hint">
        <span className="simple-hint_touch">Press and hold a chore to swap or change it.</span>
        {status !== "All changes saved" && ready && <span role="status">{status}</span>}
        {issue === "storage" && <button type="button" className="lifeos-action" onClick={() => void retry()}>Retry</button>}
      </p>
      </div>

      {overlays}
    </div>
  );
}

/** The check already says it is done; only name someone else. */
function doneBy(completedBy: SuitePersonId | null, assignee: SuitePersonId | null): string {
  return !completedBy || completedBy === assignee ? "" : `Done by ${personLabel(completedBy)}`;
}
function left(rows: Row[]): number {
  return rows.filter((row) => !row.done).length;
}
function progress(rows: Row[]): string {
  if (!rows.length) return "Nothing to do";
  return left(rows) === 0 ? "All done" : `${left(rows)} left`;
}

function ChoreForm({ draft, me, allowPrivate, onSave, onClose }: { draft: ChoreDraft; me: SuitePersonId; allowPrivate: boolean; onSave(draft: ChoreDraft): string | null; onClose(): void }) {
  const [title, setTitle] = useState(draft.title);
  const [assignee, setAssignee] = useState(draft.assignee);
  const [repeat, setRepeat] = useState(draft.repeat);
  const [secret, setSecret] = useState(draft.private !== undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const name = parseChoreTitle(title);
  return (
    <ModalSheet label={draft.id ? "Edit chore" : "Add a chore"} className="chore-form" onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); if (name) setProblem(onSave({ id: draft.id, title: name, assignee, repeat, ...(secret ? { private: draft.private ?? { task: null } } : {}) })); }}>
        <h2>{draft.id ? "Edit chore" : "Add a chore"}</h2>
        <input className="lifeos-field" autoFocus value={title} maxLength={120} enterKeyHint="done" placeholder="Take out the trash"
          aria-label="Chore name" onChange={(event) => setTitle(event.target.value)} />
        {!draft.private && <fieldset>
          <legend>Who</legend>
          <div className="simple-choices">
            {[...SUITE_PEOPLE, null].map((person) => (
              <button type="button" key={person ?? "anyone"} aria-pressed={!secret && assignee === person} onClick={() => { setAssignee(person); setSecret(false); }}>
                {person === null ? "Anyone" : person === me ? "Me" : personLabel(person)}
              </button>
            ))}
            {allowPrivate && !draft.id && <button type="button" aria-pressed={secret} onClick={() => setSecret(true)}><Lock size={14} aria-hidden="true" /> Just me</button>}
          </div>
        </fieldset>}
        <fieldset>
          <legend>How often</legend>
          <div className="simple-choices">
            {REPEATS.map((item) => <button type="button" key={item.id} aria-pressed={repeat === item.id} onClick={() => setRepeat(item.id)}>{item.label}</button>)}
          </div>
        </fieldset>
        <p>{secret ? repeat === "once" ? "Only you see this." : "Only you see this. It comes back when it’s due again." : "Everyone in the suite sees this."}</p>
        {problem && <p className="chore-board_message" role="alert">{problem}</p>}
        <div className="chore-form_actions">
          <button type="button" className="lifeos-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="lifeos-action button-primary" disabled={!name}>{draft.id ? "Save" : "Add"}</button>
        </div>
      </form>
    </ModalSheet>
  );
}
