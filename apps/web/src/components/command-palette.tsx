"use client";

/** Ctrl+K (or ⌘K): go anywhere, add a task or start a workout from the keyboard. Number keys switch screens. */
import { CornerDownLeft, Dumbbell, Moon, Plus, Users, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { COMET_LINKS } from "@/components/comet-links";
import { ModalSheet } from "@/components/modal-sheet";
import { DESTINATIONS, OPEN_COMMANDS_EVENT, openDestination } from "@/components/navigation";
import { gymRotation, loadGymState } from "@/lib/gym/gym-model";
import { requestGymOpen } from "@/lib/gym/gym-open-request";
import { saveAppearance } from "@/lib/preferences/appearance";
import type { TabKey } from "@/lib/preferences/preferences";

interface Command { href?: string; label: string; /** Another name it is found by. */ also?: string; hint: string; icon: LucideIcon; run(): void }

interface CommandPaletteProps {
  /** Sidebar order, so 1 is the first screen listed there. */
  destinations: TabKey[];
  onAddTask(title: string): Promise<void>;
}

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}
/** Another sheet or the full-screen workout is already in charge of the keyboard. */
const covered = () => [...document.querySelectorAll('dialog[open], [aria-modal="true"], .gym-surface_shell')].some((element) => element.getClientRects().length > 0);

/** An open workout is the only one that can be opened, so nothing offers to start another. */
function workoutCommands(): Command[] {
  const gym = loadGymState();
  const command = (label: string, routineId?: string): Command =>
    ({ label, hint: "Workout", icon: Dumbbell, run: () => { openDestination("gym"); requestGymOpen(routineId ?? {}); } });
  return gym.activeWorkout ? [command(`Continue ${gym.activeWorkout.name}`)] : gymRotation(gym).map((routine) => command(`Start ${routine.name}`, routine.id));
}

export function CommandPalette({ destinations, onAddTask }: CommandPaletteProps) {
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
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || covered()) return;
      const tab = /^[1-9]$/.test(event.key) ? destinations[Number(event.key) - 1] : undefined;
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

  return open ? <Palette destinations={destinations} onAddTask={onAddTask} onClose={() => setOpen(false)} /> : null;
}

function Palette({ destinations, onAddTask, onClose }: CommandPaletteProps & { onClose(): void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const commands = useMemo<Command[]>(() => [
    ...destinations.map((tab, index) => ({
      label: DESTINATIONS[tab].label, also: DESTINATIONS[tab].title, hint: index < 9 ? String(index + 1) : "", icon: DESTINATIONS[tab].icon, run: () => openDestination(tab),
    })),
    ...COMET_LINKS.map(({ label, hint, icon, href }) => ({
      label, hint, icon, href, run: () => window.open(href, "_blank", "noopener,noreferrer"),
    })),
    ...workoutCommands(),
    { label: "Switch profile", hint: "", icon: Users, run: () => window.dispatchEvent(new Event("lifeos:open-profiles")) },
    {
      label: "Switch light or dark", hint: "", icon: Moon,
      run: () => saveAppearance(document.documentElement.dataset.lifeosTheme === "light" ? "dark" : "light"),
    },
  ], [destinations]);
  const task = query.trim();
  const words = task.toLocaleLowerCase().split(/\s+/);
  const matches = commands.filter((command) => words.every((word) => [command.label, command.also, command.href && command.hint].join(" ").toLocaleLowerCase().includes(word)));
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
      <input className="lifeos-field" autoFocus role="combobox" aria-expanded="true" aria-controls="lifeos-commands"
        aria-activedescendant={shown.length ? `lifeos-command-${selected}` : undefined}
        aria-label="Go to or add" placeholder="Go to a screen, or type a task to add" value={query} maxLength={500}
        onChange={(event) => { setQuery(event.target.value); setAt(0); setError(null); }}
        onKeyDown={(event) => {
          const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (step && shown.length) {
            event.preventDefault();
            const next = (selected + step + shown.length) % shown.length;
            setAt(next);
            document.getElementById(`lifeos-command-${next}`)?.scrollIntoView?.({ block: "nearest" });
          } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void choose(selected);
          }
        }} />
      {error && <p className="home-note" role="alert">{error}</p>}
      <ul id="lifeos-commands" role="listbox" aria-label="Results">
        {shown.map(({ label, hint, icon: Icon }, index) => (
          <li key={label} id={`lifeos-command-${index}`} role="option" aria-selected={index === selected}
            onPointerMove={() => { if (index !== selected) setAt(index); }} onClick={() => void choose(index)}>
            <Icon size={17} aria-hidden="true" /><span>{label}</span>{hint && <kbd>{hint}</kbd>}
            {index === selected && <CornerDownLeft size={14} aria-hidden="true" />}
          </li>
        ))}
      </ul>
    </ModalSheet>
  );
}
