export type NativeTabletShortcut =
  | { kind: "view"; index: 0 | 1 | 2 | 3 | 4 }
  | { kind: "new" }
  | null;

export interface TabletShortcutInput {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  editable: boolean;
}

export function isNativeTabletViewport(width: number, maxTouchPoints: number): boolean {
  return width >= 721 && width <= 1366 && maxTouchPoints > 1;
}

export function resolveNativeTabletShortcut(input: TabletShortcutInput): NativeTabletShortcut {
  if (input.editable || input.altKey || input.shiftKey || (!input.metaKey && !input.ctrlKey)) return null;

  switch (input.key.toLowerCase()) {
    case "1": return { kind: "view", index: 0 };
    case "2": return { kind: "view", index: 1 };
    case "3": return { kind: "view", index: 2 };
    case "4": return { kind: "view", index: 3 };
    case "5": return { kind: "view", index: 4 };
    case ",": return { kind: "view", index: 4 };
    case "n": return { kind: "new" };
    default: return null;
  }
}
