// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChoreSticker } from "@/lib/suite/chore-stickers";

const server = vi.hoisted(() => ({ ask: vi.fn(), pages: vi.fn() }));
vi.mock("@/lib/suite/chore-stickers-client", () => ({ askStickers: server.ask, stickerUrl: ({ id }: ChoreSticker) => `https://pod.test/t/${id}` }));
vi.mock("@/lib/suite/sticker-paper", () => ({ makeStickerPages: server.pages }));
import { ChoreStickers } from "./chore-stickers";

const trash: ChoreSticker = { id: "a".repeat(16), chore: "rotation:trash-mon", title: "Trash" };
const gone: ChoreSticker = { id: "b".repeat(16), chore: "added:1", title: "Old chore", removed: true };
let root: Root;
const button = (name: string) => [...document.querySelectorAll("button")].find((item) => item.textContent === name)!;
const click = (name: string) => act(async () => button(name).click());
const draw = (make: string | null) => act(async () => root.render(<ChoreStickers make={make} chores={[{ key: "rotation:trash-mon", title: "Trash" }, { key: "rotation:mop", title: "Mop" }]} onClose={() => undefined} />));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  HTMLDialogElement.prototype.scrollTo = () => undefined;
  URL.createObjectURL = () => "blob:page";
  URL.revokeObjectURL = () => undefined;
  HTMLImageElement.prototype.decode = async () => undefined;
  window.matchMedia = ((query: string) => ({ matches: query.includes("coarse") })) as unknown as typeof window.matchMedia;
  window.print = vi.fn();
  server.ask.mockReset().mockResolvedValue({ stickers: [trash, gone], id: trash.id });
  server.pages.mockReset().mockResolvedValue([new File(["x"], "pod-stickers.png")]);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  delete document.documentElement.dataset.lifeosStandalone;
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "canShare");
});

it("opens on the code of the chore it was asked for", async () => {
  await draw("rotation:trash-mon");
  expect(server.ask).toHaveBeenCalledWith({ action: "make", chore: "rotation:trash-mon" });
  expect(document.querySelector("svg[role=img]")!.getAttribute("aria-label")).toBe("Code for Trash");
});

it("lists stickers, offers only chores without one, and never prints a removed chore's", async () => {
  await draw(null);
  expect(document.querySelector("nav")!.textContent).toContain("Old choreThis chore was removed");
  expect(document.querySelector("section")!.textContent).toBe("Make one forMop");
  await click("Print");
  expect(server.pages).toHaveBeenLastCalledWith([{ title: "Trash", url: `https://pod.test/t/${trash.id}` }]);
});

it("prints in a browser, and opens the share sheet in the app on the Home Screen", async () => {
  await draw(null);
  await click("Print");
  await click("Print");
  expect(window.print).toHaveBeenCalledOnce();
  const share = vi.fn(async () => undefined);
  Object.assign(navigator, { share, canShare: () => true });
  document.documentElement.dataset.lifeosStandalone = "true";
  await click("Stickers");
  await click("Print");
  await click("Share to print");
  expect(share).toHaveBeenCalledOnce();
  expect(window.print).toHaveBeenCalledOnce();
});

it("asks before turning one off", async () => {
  await draw("rotation:trash-mon");
  await click("Turn off");
  expect(server.ask).toHaveBeenCalledTimes(1);
  server.ask.mockResolvedValue({ stickers: [gone] });
  await click("Turn off");
  expect(server.ask).toHaveBeenLastCalledWith({ action: "off", id: trash.id });
  expect(document.querySelector("section")!.textContent).toBe("Make one forTrashMop");
});
