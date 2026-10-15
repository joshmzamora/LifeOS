import { makeTodoDeviceLinkCode } from "@/lib/storage/profile-todos-routing";

export const TODO_SYNC_LINK_PARAM = "todo-sync";

/** A pairing URL is a private capability link, not a public profile identifier. */
export function makeTodoSyncLink(origin: string, code: string): string {
  const parts = code.split(":");
  if (parts.length !== 3 || makeTodoDeviceLinkCode(parts[1], parts[2]) !== code) {
    throw new Error("Invalid device sync code.");
  }
  const url = new URL("/", origin);
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("Invalid LifeOS origin.");
  url.searchParams.set("view", "settings");
  url.searchParams.set(TODO_SYNC_LINK_PARAM, code);
  return url.toString();
}

/** Accept the historical code or a link from the current LifeOS origin only. */
export function readTodoSyncInput(value: string, currentOrigin: string): string | null {
  const input = value.trim();
  if (input.startsWith("lifeos1:")) return input;
  try {
    const url = new URL(input);
    if (url.origin !== new URL(currentOrigin).origin || url.pathname !== "/") return null;
    return url.searchParams.get(TODO_SYNC_LINK_PARAM);
  } catch {
    return null;
  }
}
