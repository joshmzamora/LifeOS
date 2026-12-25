"use client";

/**
 * Press and hold anything to act on it, the same way everywhere: hold on a
 * phone, right-click or the keyboard's menu key on a computer. A tap keeps its
 * normal meaning. The tab bar uses the same hold time (navigation.tsx).
 * On a wide screen a mouse opens it at the pointer, as computers do.
 */
import { Ellipsis, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { ModalSheet } from "@/components/modal-sheet";
import { playHaptic } from "@/lib/haptics";

export const HOLD_MS = 450;
/** A finger that moves this far is scrolling, not holding. */
const SLOP = 10;

export interface HoldAction {
  label: string;
  icon: LucideIcon;
  destructive?: boolean;
  onSelect(): void;
}

/** Where a mouse asked for the menu, or nothing for a finger. */
export interface MenuPoint { x: number; y: number }

export interface HoldMenu {
  title: string;
  detail?: string;
  actions: HoldAction[];
}

/** The gesture alone, for rows that already have their own actions. */
export function useHold() {
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const opened = useRef(false);
  /** Safari's contextmenu event doesn't say what caused it, but the press before it does. */
  const pressedWith = useRef("");

  const cancel = useCallback(() => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  /** Spread on the row. */
  return (onHold: (at?: MenuPoint) => void) => ({
    onPointerDown(event: PointerEvent) {
      pressedWith.current = event.pointerType;
      opened.current = false;
      cancel();
      if (event.button !== 0) return;
      const at = event.pointerType === "mouse" ? { x: event.clientX, y: event.clientY } : undefined;
      hold.current = {
        x: event.clientX,
        y: event.clientY,
        timer: window.setTimeout(() => {
          hold.current = null;
          opened.current = true;
          playHaptic("success");
          onHold(at);
        }, HOLD_MS),
      };
    },
    onPointerMove(event: PointerEvent) {
      if (hold.current && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > SLOP) cancel();
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu(event: MouseEvent) {
      event.preventDefault();
      cancel();
      // Android sends this after the hold has already opened the menu.
      if (!opened.current) onHold(pressedWith.current === "mouse" ? { x: event.clientX, y: event.clientY } : undefined);
    },
    onClickCapture(event: MouseEvent) {
      // Lifting the finger after a hold also clicks the row.
      if (!opened.current || event.detail === 0) return;
      opened.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  });
}

export function useHoldMenu() {
  const [shown, setShown] = useState<{ menu: HoldMenu; at?: MenuPoint } | null>(null);
  const hold = useHold();
  const open = (menu: HoldMenu, at?: MenuPoint) => setShown({ menu, at });
  const bind = (content: () => HoldMenu) => hold((at) => open(content(), at));

  return { bind, open, sheet: shown && <HoldMenuSheet menu={shown.menu} at={shown.at} onClose={() => setShown(null)} /> };
}

/** Beside the pointer, and on its other side where the window ends. Only the wide layout uses it. */
function placeAt(sheet: HTMLElement, { x, y }: MenuPoint) {
  const along = (from: number, size: number, room: number) => Math.max(8, from + size + 8 <= room ? from : Math.min(from, room - 8) - size);
  sheet.style.setProperty("--at-x", `${along(x, sheet.offsetWidth, window.innerWidth)}px`);
  sheet.style.setProperty("--at-y", `${along(y, sheet.offsetHeight, window.innerHeight)}px`);
}

export function HoldMenuSheet({ menu, at, onClose }: { menu: HoldMenu; at?: MenuPoint; onClose(): void }) {
  const title = useRef<HTMLElement>(null);
  useEffect(() => {
    const sheet = title.current?.closest("dialog");
    if (sheet && at) placeAt(sheet, at);
  }, [at]);
  return (
    <ModalSheet label={menu.title} className={at ? "hold-menu hold-menu_at" : "hold-menu"} onClose={onClose}>
      <header ref={title}><h2>{menu.title}</h2>{menu.detail && <p>{menu.detail}</p>}</header>
      <div className="hold-menu_actions">
        {menu.actions.map(({ label, icon: Icon, destructive, onSelect }) => (
          <button type="button" key={label} data-destructive={destructive || undefined}
            onClick={() => { onClose(); onSelect(); }}>
            <Icon size={19} aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      <button type="button" className="lifeos-action hold-menu_cancel" onClick={onClose}>Cancel</button>
    </ModalSheet>
  );
}

/** The same menu as a button, shown where a mouse can hover over the row. */
export function MoreButton({ label, onClick }: { label: string; onClick(at?: MenuPoint): void }) {
  return <button type="button" className="hold-more" aria-label={`More for ${label}`} onClick={(event) => {
    const box = event.currentTarget.getBoundingClientRect();
    onClick(matchMedia("(hover: hover)").matches ? { x: box.left, y: box.bottom + 4 } : undefined);
  }}><Ellipsis size={18} aria-hidden="true" /></button>;
}
