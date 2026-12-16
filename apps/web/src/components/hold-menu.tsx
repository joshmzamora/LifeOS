"use client";

/**
 * Press and hold anything to act on it, the same way everywhere: hold on a
 * phone, right-click or the keyboard's menu key on a computer. A tap keeps its
 * normal meaning. The tab bar uses the same hold time (navigation.tsx).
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

export interface HoldMenu {
  title: string;
  detail?: string;
  actions: HoldAction[];
}

/** The gesture alone, for rows that already have their own actions. */
export function useHold() {
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const opened = useRef(false);

  const cancel = useCallback(() => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  /** Spread on the row. */
  return (onHold: () => void) => ({
    onPointerDown(event: PointerEvent) {
      opened.current = false;
      cancel();
      if (event.button !== 0) return;
      hold.current = {
        x: event.clientX,
        y: event.clientY,
        timer: window.setTimeout(() => {
          hold.current = null;
          opened.current = true;
          playHaptic("success");
          onHold();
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
      if (!opened.current) onHold();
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
  const [menu, setMenu] = useState<HoldMenu | null>(null);
  const hold = useHold();
  const bind = (content: () => HoldMenu) => hold(() => setMenu(content()));

  return { bind, open: setMenu, sheet: menu && <HoldMenuSheet menu={menu} onClose={() => setMenu(null)} /> };
}

export function HoldMenuSheet({ menu, onClose }: { menu: HoldMenu; onClose(): void }) {
  return (
    <ModalSheet label={menu.title} className="hold-menu" onClose={onClose}>
      <header><h2>{menu.title}</h2>{menu.detail && <p>{menu.detail}</p>}</header>
      <div className="hold-menu_actions">
        {menu.actions.map(({ label, icon: Icon, destructive, onSelect }) => (
          <button type="button" key={label} data-destructive={destructive || undefined}
            onClick={() => { onClose(); onSelect(); }}>
            <Icon size={19} aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      <button type="button" className="lifeos-action" onClick={onClose}>Cancel</button>
    </ModalSheet>
  );
}

/** The same menu as a button, shown where a mouse can hover over the row. */
export function MoreButton({ label, onClick }: { label: string; onClick(): void }) {
  return <button type="button" className="hold-more" aria-label={`More for ${label}`} onClick={onClick}><Ellipsis size={18} aria-hidden="true" /></button>;
}
