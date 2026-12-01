import { afterEach, describe, expect, it, vi } from "vitest";
import { createProfileStorage, listStorageKeys, profileLocalStorage, profileSessionStorage, profileStorageEventKey } from "./profile-storage";

function memory(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return { get length() { return values.size; }, key: i => [...values.keys()][i] ?? null, getItem: k => values.get(k) ?? null,
    setItem: (k, v) => { values.set(k, v); }, removeItem: k => { values.delete(k); }, clear: () => values.clear() };
}
afterEach(() => vi.unstubAllGlobals());
describe("profile-local state", () => {
  it("enumerates a large scoped queue in one pass and sees new writes immediately", () => {
    const raw = memory(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`lifeos.profile-state.josh.v1:lifeos.queue.${i}`, "value"])));
    const read = vi.spyOn(raw, "key");
    const storage = createProfileStorage(raw, "josh");
    expect(listStorageKeys(storage)).toHaveLength(200);
    expect(read).toHaveBeenCalledTimes(200);
    raw.setItem("lifeos.profile-state.josh.v1:lifeos.queue.new", "new");
    raw.setItem("lifeos.profile-state.joel.v1:lifeos.queue.secret", "other");
    expect(listStorageKeys(storage)).toContain("lifeos.queue.new");
    expect(listStorageKeys(storage)).not.toContain("lifeos.queue.secret");
  });
  it("preserves the original phone data and isolates late writes while linking and returning", () => {
    const raw = memory({ "lifeos.gym.v1": "old phone workout", "lifeos.personal-profile.v1": "josh" });
    vi.stubGlobal("window", { localStorage: raw, sessionStorage: memory() });
    const original = profileLocalStorage();
    raw.setItem("lifeos.profile-workspace.josh.linked.v1", "laptop_workspace_id");
    original.setItem("lifeos.preferences", "phone late edit");
    const linked = createProfileStorage(raw, "josh", "laptop_workspace_id");
    expect(linked.getItem("lifeos.gym.v1")).toBeNull();
    expect(linked.getItem("lifeos.preferences")).toBeNull();
    linked.setItem("lifeos.gym.v1", "laptop workout");
    expect(original.getItem("lifeos.gym.v1")).toBe("old phone workout");
    expect(listStorageKeys(original)).not.toContain("lifeos.profile-workspace.josh.linked.v1");
    expect(listStorageKeys(linked)).toEqual(["lifeos.gym.v1"]);
  });

  it("scopes a newly installed iOS page to the bridged person before any preferences are read", () => {
    const raw = memory();
    vi.stubGlobal("window", { localStorage: raw, sessionStorage: memory() });
    vi.stubGlobal("document", { cookie: "lifeos_workspace_bridge=arav%3Aarav_workspace_123456" });
    expect(profileLocalStorage().getItem("lifeos.personal-profile.v1")).toBe("arav");
    expect(raw.getItem("lifeos.profile-workspace.arav.v1")).toBe("arav_workspace_123456");
    profileLocalStorage().setItem("lifeos.preferences", "Arav preferences");
    expect(createProfileStorage(raw, "josh").getItem("lifeos.preferences")).toBeNull();
  });
  it("does not enumerate, migrate, or clear storage belonging to other apps", () => {
    const raw = memory({
      "another-app.token": "keep",
      "unrelated-setting": "keep",
      "lifeos.gym.v1": "Legacy Josh workout",
      "lifeos.profile-state.josh.v1:lifeos.preferences": "Josh preferences",
      "lifeos.profile-state.joel.v1:lifeos.preferences": "Joel preferences",
    });
    const josh = createProfileStorage(raw, "josh");
    expect(Array.from({ length: josh.length }, (_, index) => josh.key(index)).sort()).toEqual([
      "lifeos.gym.v1",
      "lifeos.preferences",
    ]);
    expect(josh.getItem("another-app.token")).toBeNull();
    expect(raw.getItem("another-app.token")).toBe("keep");
    josh.removeItem("another-app.token");
    expect(raw.getItem("another-app.token")).toBe("keep");
    josh.clear();
    expect(raw.getItem("another-app.token")).toBe("keep");
    expect(raw.getItem("unrelated-setting")).toBe("keep");
    expect(raw.getItem("lifeos.profile-state.joel.v1:lifeos.preferences")).toBe("Joel preferences");
    expect(raw.getItem("lifeos.gym.v1")).toBeNull();
    expect(raw.getItem("lifeos.profile-state.josh.v1:lifeos.preferences")).toBeNull();
  });
  it("preserves legacy Josh data without copying it to Joel or Arav", () => {
    const raw = memory({ "lifeos.gym.v1": "Josh workout", "lifeos.shared-josh-todos.op.v1:a": "queued edit" });
    const josh = createProfileStorage(raw, "josh"), joel = createProfileStorage(raw, "joel"), arav = createProfileStorage(raw, "arav");
    expect(joel.getItem("lifeos.gym.v1")).toBeNull();
    expect(arav.length).toBe(0);
    expect(josh.getItem("lifeos.gym.v1")).toBe("Josh workout");
    expect(raw.getItem("lifeos.gym.v1")).toBeNull();
    expect(josh.getItem("lifeos.shared-josh-todos.op.v1:a")).toBe("queued edit");
    expect(joel.getItem("lifeos.shared-josh-todos.op.v1:a")).toBeNull();
  });
  it("isolates preferences, tasks, integrations, drafts and queue enumeration", () => {
    const raw = memory({ "lifeos.profile-workspace.josh.v1": "josh-workspace" });
    const profiles = ["josh", "joel", "arav"].map(id => createProfileStorage(raw, id));
    const keys = ["lifeos.preferences", "lifeos.appearance.v1", "lifeos.academics.v1", "lifeos.trackers.v1", "lifeos.outlook.tokens", "lifeos.item-draft.v1:task:new", "lifeos.shared-josh-todos.op.v1:a", "lifeos.calendar-compare.v1"];
    profiles.forEach((storage, i) => keys.forEach(key => storage.setItem(key, String(i))));
    profiles.forEach((storage, i) => {
      keys.forEach(key => expect(storage.getItem(key)).toBe(String(i)));
      expect(Array.from({ length: storage.length }, (_, n) => storage.key(n)).sort()).toEqual([...keys].sort());
    });
    profiles[1].clear();
    expect(profiles[1].length).toBe(0);
    expect(profiles[0].getItem(keys[0])).toBe("0");
    expect(profiles[2].getItem(keys[0])).toBe("2");
    expect(raw.getItem("lifeos.profile-workspace.josh.v1")).toBe("josh-workspace");
  });
  it("ignores unrelated cross-tab storage events while retaining Josh legacy notifications", () => {
    const raw = memory({ "lifeos.personal-profile.v1": "josh" });
    vi.stubGlobal("window", { localStorage: raw, sessionStorage: memory() });
    vi.stubGlobal("document", { cookie: "" });

    expect(profileStorageEventKey("another-app.token")).toBeNull();
    expect(profileStorageEventKey("unrelated-setting")).toBeNull();
    expect(profileStorageEventKey("lifeos.profile-state.joel.v1:lifeos.preferences")).toBeNull();
    expect(profileStorageEventKey("lifeos.profile-state.josh.v1:lifeos.preferences")).toBe("lifeos.preferences");
    expect(profileStorageEventKey("lifeos.preferences")).toBe("lifeos.preferences");
    expect(profileStorageEventKey("lifeos.workspace")).toBe("lifeos.workspace");
    expect(profileStorageEventKey(null)).toBeNull();
  });
  it("keeps an in-flight page's writes on its original profile until reload", () => {
    const raw = memory({ "lifeos.personal-profile.v1": "joel" });
    vi.stubGlobal("window", { localStorage: raw, sessionStorage: memory() });
    const storage = profileLocalStorage();
    raw.setItem("lifeos.personal-profile.v1", "arav");
    profileLocalStorage().setItem("lifeos.preferences", "Joel late save");
    profileSessionStorage().setItem("lifeos.week-anchor.v1", "Joel date");
    expect(storage.getItem("lifeos.personal-profile.v1")).toBe("joel");
    expect(createProfileStorage(raw, "arav").getItem("lifeos.preferences")).toBeNull();
    expect(profileStorageEventKey("lifeos.profile-state.arav.v1:lifeos.preferences")).toBeNull();
    expect(profileStorageEventKey("lifeos.profile-state.joel.v1:lifeos.preferences")).toBe("lifeos.preferences");
  });
});
