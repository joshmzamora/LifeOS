/** @vitest-environment jsdom */
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { getWorkspaceId } from "@/lib/storage/workspace";
import RootLayout from "./layout";

vi.mock("@/components/native-app-chrome", () => ({ NativeAppChrome: () => null }));
vi.mock("@/components/native-motion", () => ({ NativeMotion: () => null }));

function initScript(node: ReactNode): string | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement(child)) continue;
    const { props } = child as ReactElement<{ id?: string; children?: ReactNode; dangerouslySetInnerHTML?: { __html: string } }>;
    const found = props.id === "lifeos-init" ? props.dangerouslySetInnerHTML?.__html : initScript(props.children);
    if (found) return found;
  }
}
const SCRIPT = initScript(RootLayout({ children: null }))!;
const CHOICE = "lifeos.personal-profile.v1";
const PENDING = "pod.profile-pending.v1";
const LOOKED = "pod.front-door.v1";
const OLD = "old_workspace_123456";
type Where = "phone" | "computer" | "installed";

function memory(initial: Record<string, string>): Storage {
  const values = new Map(Object.entries(initial));
  const storage: Storage = { get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null, getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => { values.set(k, v); }, removeItem: (k) => { values.delete(k); }, clear: () => values.clear() };
  // Object.keys lists what is saved, as it does for a browser's own storage.
  return new Proxy(storage, { ownKeys: () => [...values.keys()], getOwnPropertyDescriptor: (_, key) => ({ value: values.get(String(key)), enumerable: true, configurable: true }) });
}

/** Runs the page's own opening script against one browser, then the app's storage code, as one load does. */
function load(storage: Storage, where: Where, url: string, cookies = "") {
  const jar = { value: cookies };
  const document = { documentElement: window.document.createElement("html"), head: window.document.createElement("head"),
    createElement: window.document.createElement.bind(window.document), get cookie() { return jar.value; }, set cookie(next: string) { jar.value = next.split(";")[0]; } };
  const { pathname, search, hash } = new URL(url, "https://pod.example");
  const replace = vi.fn();
  const matchMedia = (query: string) => ({ matches: query.includes("standalone") ? where === "installed" : query.includes("min-width") && where === "computer", addEventListener() {} });
  const navigator = { userAgent: where === "computer" ? "Macintosh" : "iPhone", platform: "", maxTouchPoints: 0 };
  new Function("localStorage", "document", "navigator", "matchMedia", "location", SCRIPT)(storage, document, navigator, matchMedia, { pathname, search, hash, replace });
  const { dataset } = document.documentElement;
  if (replace.mock.calls.length || pathname !== "/") return { website: true, look: { ...dataset }, painted: dataset.lifeosProfile, asks: false, workspace: undefined, jar };
  vi.stubGlobal("window", { localStorage: storage, sessionStorage: memory({}), location: { protocol: "https:" } });
  vi.stubGlobal("document", document);
  const profile = resolvePersonalProfile(profileLocalStorage())?.id ?? "none";
  // Code that reads the raw storage agrees with the scoped storage and the first paint.
  expect(resolvePersonalProfile(storage)?.id ?? "none").toBe(profile);
  expect(dataset.lifeosProfile).toBe(profile);
  const result = { website: false, look: { ...dataset }, painted: profile, asks: document.documentElement.hasAttribute("data-lifeos-new"), workspace: getWorkspaceId(), jar };
  vi.unstubAllGlobals();
  return result;
}
afterEach(() => vi.unstubAllGlobals());

const bridge = (value: string) => `lifeos_workspace_bridge=${encodeURIComponent(value)}`;
const DEEP = "/?view=todo";
const PAIR = "/?view=settings#pair=ABCDEFGH23456789&profile=joel";

// saved data | cookie | where | address | who it is | what else must hold
const STATES: [string, Record<string, string>, string, Where, string, { is: string; website?: boolean; asks?: boolean; keeps?: string }][] = [
  // Someone new.
  ["new phone, bare address", {}, "", "phone", "/", { is: "none", website: true }],
  ["new computer, bare address", {}, "", "computer", "/", { is: "none", website: true }],
  ["new phone, link to a screen", {}, "", "phone", DEEP, { is: "none" }],
  ["new computer, link to a screen", {}, "", "computer", DEEP, { is: "none" }],
  ["new phone, pairing link", {}, "", "phone", PAIR, { is: "none" }],
  ["new computer, pairing link", {}, "", "computer", PAIR, { is: "none" }],
  ["the website itself", {}, "", "phone", "/get", { is: "none", website: true }],
  ["new phone that looked around", { [LOOKED]: "1" }, "", "phone", "/", { is: "none" }],
  ["another app's data only", { "other.token": "x" }, "", "phone", DEEP, { is: "none" }],
  ["unreadable cookie", {}, "lifeos_workspace_bridge=%", "phone", DEEP, { is: "none" }],
  // Installed, not answered yet.
  ["first launch", {}, "", "installed", "/", { is: "none", asks: true }],
  ["first launch from an icon page", {}, "", "installed", "/?icon=arcade-rings", { is: "none", asks: true }],
  ["interrupted before answering", { [PENDING]: "1", "lifeos.workspace": OLD, "lifeos.profile-workspace.none.v1": OLD }, bridge(`none:${OLD}`), "installed", "/", { is: "none", asks: true, keeps: OLD }],
  ["interrupted in the version that guessed", { [PENDING]: "1", "lifeos.workspace": OLD, "lifeos.profile-workspace.josh.v1": OLD }, bridge(`josh:${OLD}`), "installed", "/", { is: "none", asks: true }],
  ["unanswered install sharing this browser's storage", { [PENDING]: "1", "lifeos.workspace": OLD }, "", "computer", DEEP, { is: "none" }],
  // Existing devices without a saved choice.
  ["before profiles existed", { "lifeos.workspace": OLD, "lifeos.gym.v1": "workouts" }, "", "phone", DEEP, { is: "josh", keeps: OLD }],
  ["before profiles existed, installed", { "lifeos.workspace": OLD, "lifeos.gym.v1": "workouts" }, "", "installed", "/", { is: "josh", asks: false, keeps: OLD }],
  ["before profiles existed, computer", { "lifeos.workspace": OLD }, "", "computer", "/", { is: "josh", keeps: OLD }],
  ["old settings without a workspace key", { "lifeos.preferences": "{}" }, "", "computer", "/", { is: "josh" }],
  ["profiles, but never chose", { "lifeos.workspace": OLD, "lifeos.profile-workspace.josh.v1": OLD, "lifeos.profile-state.josh.v1:lifeos.gym.v1": "workouts" }, bridge(`josh:${OLD}`), "installed", "/", { is: "josh", asks: false, keeps: OLD }],
  ["old phone browser, bare address", { "lifeos.workspace": OLD }, "", "phone", "/", { is: "josh", website: true }],
  ["never chose, linked", { "lifeos.workspace": "own_workspace_12345", "lifeos.profile-workspace.josh.linked.v1": OLD }, "", "phone", DEEP, { is: "josh", keeps: OLD }],
  // Installs carried over by the cookie.
  ["first cookie format", {}, bridge(OLD), "installed", "/", { is: "josh", asks: false, keeps: OLD }],
  ...["josh", "joel", "arav", "none"].map((id): typeof STATES[number] => [`${id}'s cookie`, {}, bridge(`${id}:${OLD}`), "installed", "/", { is: id, asks: false, keeps: OLD }]),
  ["Joel's cookie after losing storage, link", {}, bridge(`joel:${OLD}`), "phone", DEEP, { is: "joel", keeps: OLD }],
  ["Joel's cookie, unanswered marker without a workspace", { [PENDING]: "1" }, bridge(`joel:${OLD}`), "installed", "/", { is: "joel", asks: false, keeps: OLD }],
  // A saved choice always wins.
  ...["josh", "joel", "arav", "none"].map((id): typeof STATES[number] => [`chose ${id}`, { [CHOICE]: id, [PENDING]: "1", "lifeos.workspace": "other_workspace_1234", [`lifeos.profile-workspace.${id}.v1`]: OLD }, bridge("josh:other_workspace_1234"), "installed", "/", { is: id, asks: false, keeps: OLD }]),
  ...["josh", "joel", "arav", "none"].map((id): typeof STATES[number] => [`chose ${id}, pairing link`, { [CHOICE]: id, [`lifeos.profile-workspace.${id}.v1`]: OLD }, "", "phone", PAIR, { is: id, keeps: OLD }]),
  ["an old way to turn profiles off", { [CHOICE]: "off" }, "", "phone", DEEP, { is: "none" }],
  ["an emptied choice", { [CHOICE]: "" }, "", "phone", DEEP, { is: "none" }],
];

it.each(STATES)("%s", (_name, saved, cookie, where, url, expected) => {
  const storage = memory(saved);
  const first = load(storage, where, url, cookie);
  expect(first.painted).toBe(expected.is);
  expect(first.website).toBe(expected.website ?? false);
  if (expected.asks !== undefined) expect(first.asks).toBe(expected.asks);
  if (expected.keeps) expect(first.workspace).toBe(expected.keeps);
  // Nothing saved is lost, apart from the marker of a question that has been answered.
  for (const [key, value] of Object.entries(saved)) {
    if (key !== PENDING && key !== "lifeos.workspace") expect(storage.getItem(key)).toBe(value);
  }
  // Opening Pod writes keys of its own. They must not turn this browser into someone else next time.
  const again = load(storage, where, url, first.jar.value);
  expect(again).toMatchObject({ painted: expected.is, website: expected.website ?? false });
  expect(again.workspace).toBe(first.workspace);
  if (where !== "installed" && first.website && !cookie && !Object.keys(saved).length) expect(storage.length).toBe(0);
});

it("is nobody's when the browser allows no storage", () => {
  const blocked = { getItem() { throw new Error("blocked"); } } as unknown as Storage;
  expect(resolvePersonalProfile(blocked)).toBeNull();
  expect(resolvePersonalProfile()).toBeNull();
});

it("opens a linked device in the look of the copy it uses, not the one it had before", () => {
  const look = (theme: string, accent: string) => ({ "lifeos.appearance.v1": theme, "lifeos.preferences": JSON.stringify({ accent, lettering: "typed" }) });
  const scoped = (scope: string, values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`lifeos.profile-state.${scope}:${key}`, value]));
  const saved = { [CHOICE]: "joel", "lifeos.workspace": OLD, ...scoped("joel.v1", look("dark", "green")), ...scoped(`joel.linked.${OLD}`, look("light", "pink")) };
  expect(load(memory(saved), "phone", DEEP).look).toMatchObject({ lifeosTheme: "dark", lifeosAccent: "green" });
  expect(load(memory({ ...saved, "lifeos.profile-workspace.joel.linked.v1": OLD }), "phone", DEEP).look).toMatchObject({ lifeosTheme: "light", lifeosAccent: "pink" });
  // An unreadable link is no link, as in profile-storage.ts.
  expect(load(memory({ ...saved, "lifeos.profile-workspace.joel.linked.v1": "?" }), "phone", DEEP).look).toMatchObject({ lifeosTheme: "dark", lifeosAccent: "green" });
});
