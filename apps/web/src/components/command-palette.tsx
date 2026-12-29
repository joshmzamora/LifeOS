"use client";

/** Ctrl+K (or ⌘K): go anywhere, add a task or start a workout from the keyboard. Number keys switch screens. */
import type { Task } from "@lifeos/core";
import { isChore } from "@/lib/todos/chore-model";
import { NotebookPen, X, CornerDownLeft, Dumbbell, Moon, Plus, Users, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { COMET_LINKS } from "@/components/comet-links";
import { ModalSheet } from "@/components/modal-sheet";
import { DESTINATIONS, OPEN_COMMANDS_EVENT, openDestination, pressForDestination } from "@/components/navigation";
import { gymRotation, readGymScreen } from "@/lib/gym/gym-model";
import { pressFor } from "@/lib/navigation/view-preload";
import { useTaskEditorPress } from "./task-editor-press";
import { requestGymOpen } from "@/lib/gym/gym-open-request";
import { saveAppearance } from "@/lib/preferences/appearance";
import type { TabKey } from "@/lib/preferences/preferences";

interface Command { href?: string; label: string; /** Another name it is found by. */ also?: string; hint: string; icon: LucideIcon; press?: ReturnType<typeof pressForDestination>; run(): void }

interface CommandPaletteProps {
  /** Sidebar order, so 1 is the first screen listed there. */
  destinations: TabKey[];
  tasks: readonly Task[];
  onOpenTask(id: string): void;
  onAddTask(title: string): Promise<void>;
}

const aliases: Partial<Record<TabKey, string>> = {
  todo: "todo tasks homework assignments", dining: "food meals menu breakfast lunch dinner",
  gym: "workout exercise", chores: "roommates cleaning", calendar: "calendar", settings: "preferences",
};

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}
/** Another sheet or the full-screen workout is already in charge of the keyboard. */
const covered = () => [...document.querySelectorAll('dialog[open], [aria-modal="true"], .gym-surface_shell')].some((element) => element.getClientRects().length > 0);

/** An open workout is the only one that can be opened, so nothing offers to start another. */
function workoutCommands(): Command[] {
  const gym = readGymScreen();
  const command = (label: string, routineId?: string): Command =>
    ({ label, hint: "Workout", icon: Dumbbell, press: pressFor.workout, run: () => { openDestination("gym"); requestGymOpen(routineId ?? {}); } });
  return gym.activeWorkout ? [command(`Continue ${gym.activeWorkout.name}`)] : gymRotation(gym).map((routine) => command(`Start ${routine.name}`, routine.id));
}

export function CommandPalette(props: CommandPaletteProps) {
  const { destinations } = props;
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = () => setOpen(true);
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        // The To Do document uses the same keys to insert a link.
        if (event.target instanceof Element && event.target.closest(".todo-doc")) return;
        event.preventDefault();
        if (!covered()) setOpen(true);
        return;
      }
      if (!/^[1-9]$/.test(event.key) || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || covered()) return;
      const tab = destinations[Number(event.key) - 1];
      if (tab) {
        event.preventDefault();
        openDestination(tab);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_COMMANDS_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_COMMANDS_EVENT, show);
    };
  }, [destinations]);

  return open ? <Palette {...props} onClose={() => setOpen(false)} /> : null;
}

function Palette({ destinations, tasks, onOpenTask, onAddTask, onClose }: CommandPaletteProps & { onClose(): void }) {
  const { task: taskPress } = useTaskEditorPress();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const searching = !!query.trim();
  const workouts = useMemo(() => searching ? workoutCommands() : [], [searching]);
  const commands = useMemo<Command[]>(() => [
    ...destinations.map((tab, index) => ({
      label: DESTINATIONS[tab].label, also: [DESTINATIONS[tab].title, aliases[tab]].join(" "), hint: index < 9 ? String(index + 1) : "", icon: DESTINATIONS[tab].icon, press: pressForDestination(tab), run: () => openDestination(tab),
    })),
    ...COMET_LINKS.map(({ label, hint, icon, href }) => ({
      label, hint, icon, href, run: () => window.open(href, "_blank", "noopener,noreferrer"),
    })),
    ...workouts,
    { label: "Switch profile", hint: "", icon: Users, run: () => window.dispatchEvent(new Event("lifeos:open-profiles")) },
    {
      label: "Switch light or dark", hint: "", icon: Moon,
      run: () => saveAppearance(document.documentElement.dataset.lifeosTheme === "light" ? "dark" : "light"),
    },
  ], [destinations, workouts]);
  const task = query.trim();
  const matches = useMemo(() => {
    const words = task.toLocaleLowerCase().split(/\s+/);
    const results = commands.filter((command) => words.every((word) => [command.label, command.also, command.href && command.hint].join(" ").toLocaleLowerCase().includes(word)));
    if (task) {
      let remaining = 6;
      for (const item of tasks) {
        if (item.completed || isChore(item)) continue;
        const title = item.title.toLocaleLowerCase();
        if (!words.every(word => title.includes(word))) continue;
        results.push({ label: item.title, hint: "Task", icon: NotebookPen, press: taskPress, run: () => onOpenTask(item.id) });
        if (--remaining === 0) break;
      }
    }
    return results;
  }, [commands, task, tasks, onOpenTask, taskPress]);
  const shown = [...matches.map(({ label, hint, icon }) => ({ label, hint, icon })), ...(task ? [{ label: `Add task “${task}”`, hint: "To Do", icon: Plus }] : [])];
  const selected = Math.max(0, Math.min(at, shown.length - 1));

  async function choose(index: number) {
    const command = matches[index];
    if (command) {
      onClose();
      // Let the sheet close first, so it doesn't take focus back from what opens next.
      if (command.href) command.run(); // Keep new tabs inside the user gesture.
      else window.setTimeout(command.run, 0);
    } else if (task) {
      try {
        await onAddTask(task);
        onClose();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "That task could not be saved.");
      }
    }
  }

  return (
    <ModalSheet label="Go to or add" className="commands" onClose={onClose}>
      <div className="commands-search">
        <input className="lifeos-field" autoFocus role="combobox" aria-expanded="true" aria-controls="lifeos-commands"
          aria-activedescendant={shown.length ? `lifeos-command-${selected}` : undefined}
          aria-label="Go to or add" placeholder="Find a screen or task, or add one" value={query} maxLength={500}
          onChange={(event) => { document.getElementById("lifeos-commands")?.scrollTo(0, 0); setQuery(event.target.value); setAt(0); setError(null); }}
          onKeyDown={(event) => {
            const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (step && shown.length) {
              event.preventDefault();
              const next = (selected + step + shown.length) % shown.length;
              setAt(next);
              document.getElementById(`lifeos-command-${next}`)?.scrollIntoView?.({ block: "nearest" });
            } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              matches[selected]?.press?.onKeyDownCapture(event);
              void choose(selected);
            }
          }} />
        <button type="button" aria-label="Close search" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </div>
      {error && <p className="home-note" role="alert">{error}</p>}
      <ul id="lifeos-commands" role="listbox" aria-label="Results">
        {shown.map(({ label, hint, icon: Icon }, index) => (
          <li key={`${index}-${label}`} id={`lifeos-command-${index}`} role="option" aria-selected={index === selected}
            {...matches[index]?.press} onPointerMove={() => { if (index !== selected) setAt(index); }} onClick={() => void choose(index)}>
            <Icon size={17} aria-hidden="true" /><span>{label}</span>{hint && <kbd data-shortcut={/^[1-9]$/.test(hint) || undefined}>{hint}</kbd>}
            {index === selected && <CornerDownLeft size={14} aria-hidden="true" />}
          </li>
        ))}
      </ul>
    </ModalSheet>
  );
}
