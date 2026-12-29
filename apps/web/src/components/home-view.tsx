"use client";

/**
 * Home: the whole day on one screen, made for a computer. Each profile chooses
 * its cards, their order and which are wide. Phones can add it as a tab.
 */
import { ArrowLeft, ArrowRight, EyeOff, Maximize2, Minimize2, Plus, SlidersHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { MoreButton, useHoldMenu, type HoldMenu } from "@/components/hold-menu";
import { ChoresCard, DiningCard, EventsCard, GymCard, TideCard, TodoCard } from "@/components/home-cards";
import { openDestination, pressForDestination } from "@/components/navigation";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import type { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { HOME_CARDS, type HomeCardId, type LifeOSPreferences } from "@/lib/preferences/preferences";

const LABELS: Record<HomeCardId, string> = {
  todo: "To Do", chores: "Your chores", gym: "Next workout", calendar: "Coming up", dining: "Dining Hall West", tide: "Tide",
};

interface HomeViewProps {
  profileName: string;
  preferences: LifeOSPreferences;
  /** This profile's private workspace, for the chores only it can see. */
  store: ReturnType<typeof useLifeOSStore>;
  shared: ReturnType<typeof useSharedTodos>;
  onChange(patch: Partial<LifeOSPreferences>): void;
  onOpenTask(id: string): void;
}

function withCardAt(cards: HomeCardId[], card: HomeCardId, to: number): HomeCardId[] {
  const rest = cards.filter((item) => item !== card);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, card);
  return rest;
}

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 5) return "Good night";
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export function HomeView({ profileName, preferences, store, shared, onChange, onOpenTask }: HomeViewProps) {
  const { homeCards: cards, homeWide: wide } = preferences;
  const [editing, setEditing] = useState(false);
  /** The card being dragged and the order as it would be now. Saved when it is dropped. */
  const [drag, setDrag] = useState<{ card: HomeCardId; order: HomeCardId[] } | null>(null);
  /** The last place that was tried and didn't fit. */
  const refused = useRef("");
  const grid = useRef<HTMLDivElement>(null);
  const { bind, open, sheet } = useHoldMenu();
  const { now } = useSuite();
  useLocalDay();

  const move = (card: HomeCardId, to: number) => onChange({ homeCards: withCardAt(cards, card, to) });
  /** The card under the pointer. By place: what is inside a card is inert here, and Safari then sees no card at all. */
  const cardAt = (event: DragEvent) => [...grid.current!.children].map((element) => ({ card: (element as HTMLElement).dataset.card as HomeCardId, box: element.getBoundingClientRect() }))
    .find(({ box }) => event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom)?.card;
  /** Makes room where the dragged card is held, but only if it then lies under the pointer. Otherwise the
   * next card would, and the two would keep trading places under a hand that isn't moving. */
  const dragOver = (event: DragEvent) => {
    if (!drag) return;
    event.preventDefault();
    const target = cardAt(event);
    const place = `${target} ${event.clientX} ${event.clientY}`;
    if (!target || target === drag.card || refused.current === place) return;
    flushSync(() => setDrag({ ...drag, order: withCardAt(drag.order, drag.card, drag.order.indexOf(target)) }));
    if (cardAt(event) === drag.card) return;
    refused.current = place;
    flushSync(() => setDrag(drag));
  };
  const drop = (event: DragEvent) => {
    if (!drag) return;
    event.preventDefault();
    const target = cardAt(event);
    const order = target && target !== drag.card ? withCardAt(drag.order, drag.card, drag.order.indexOf(target)) : drag.order;
    if (order.join() !== cards.join()) onChange({ homeCards: order });
    setDrag(null);
  };
  const toggleWide = (card: HomeCardId) => onChange({ homeWide: wide.includes(card) ? wide.filter((item) => item !== card) : [...wide, card] });
  const menu = (card: HomeCardId) => (): HoldMenu => {
    const at = cards.indexOf(card);
    return {
      title: LABELS[card],
      actions: [
        ...(at > 0 ? [{ label: "Move earlier", icon: ArrowLeft, onSelect: () => move(card, at - 1) }] : []),
        ...(at < cards.length - 1 ? [{ label: "Move later", icon: ArrowRight, onSelect: () => move(card, at + 1) }] : []),
        wide.includes(card)
          ? { label: "Make narrow", icon: Minimize2, onSelect: () => toggleWide(card) }
          : { label: "Make wide", icon: Maximize2, onSelect: () => toggleWide(card) },
        { label: "Remove from Home", icon: EyeOff, onSelect: () => onChange({ homeCards: cards.filter((item) => item !== card) }) },
      ],
    };
  };

  function body(card: HomeCardId): ReactNode {
    switch (card) {
      case "todo": return <TodoCard shared={shared} onOpenTask={onOpenTask} />;
      case "chores": return <ChoresCard store={store} />;
      case "gym": return <GymCard />;
      case "calendar": return <EventsCard />;
      case "dining": return <DiningCard />;
      case "tide": return <TideCard />;
    }
  }

  // Cards of different heights pack without holes: each says how tall it is, and the wide grid counts in pixels.
  useLayoutEffect(() => {
    const element = grid.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = (card: Element) => (card as HTMLElement).style.setProperty("--rows", String((card as HTMLElement).offsetHeight));
    [...element.children].forEach(measure);
    element.dataset.packed = "";
    const heights = new ResizeObserver((entries) => entries.forEach(({ target }) => measure(target)));
    [...element.children].forEach((card) => heights.observe(card));
    return () => heights.disconnect();
  }, [cards]);

  const hidden = HOME_CARDS.filter((card) => !cards.includes(card));
  return (
    <div className="view home" onDragOver={dragOver} onDrop={drop}>
      <header className="lifeos-page-header">
        <div>
          <h1 className="lifeos-page-title">{greeting(now)}, {profileName}</h1>
          <p>{now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
        </div>
        <button type="button" className="lifeos-action" aria-pressed={editing} onClick={() => setEditing((value) => !value)}>
          <SlidersHorizontal size={16} aria-hidden="true" /> {editing ? "Done" : "Customize"}
        </button>
      </header>

      {editing && (
        <section className="home-editor" aria-label="Customize Home">
          <p>Drag a card to move it. Use its ⋯ button to make it wide or remove it.</p>
          {hidden.length > 0 && (
            <div className="simple-choices">
              {hidden.map((card) => (
                <button type="button" key={card} aria-label={`Add ${LABELS[card]}`} onClick={() => onChange({ homeCards: [...cards, card] })}>
                  <Plus size={15} aria-hidden="true" /> {LABELS[card]}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {cards.length === 0 && !editing && <p className="lifeos-empty">Home is empty. Choose Customize to add cards.</p>}
      <div className="home-grid" ref={grid} data-editing={editing || undefined}>
        {cards.map((card) => (
          <section key={card} className="home-card" aria-label={LABELS[card]} data-card={card}
            data-wide={wide.includes(card) || undefined} data-dragging={drag?.card === card || undefined}
            // The page keeps its order during a drag, or the browser could let go of the card.
            draggable={editing} style={drag ? { order: drag.order.indexOf(card) } : undefined}
            onDragStart={(event) => {
              refused.current = "";
              setDrag({ card, order: cards });
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", card);
            }}
            onDragEnd={() => setDrag(null)}>
            <header>
              {/* While arranging, holding a card starts a drag. */}
              <button type="button" className="home-card_title"
                {...(editing ? { onContextMenu: bind(menu(card)).onContextMenu } : bind(menu(card)))}
                {...(!editing && pressForDestination(card))}
                onClick={() => { if (!editing) openDestination(card); }}>{LABELS[card]}</button>
              <MoreButton label={LABELS[card]} onClick={(at) => open(menu(card)(), at)} />
            </header>
            {/* Nothing inside reacts while cards are being arranged. */}
            <div className="home-card_body" inert={editing}>{body(card)}</div>
          </section>
        ))}
      </div>
      {sheet}
    </div>
  );
}
