import { expect, it } from "vitest";
import { wrapTitle } from "./sticker-paper";

const wrap = (title: string, most?: number) => wrapTitle(title, 10, (text) => [...text].length, most);

it("wraps a chore's name on its sticker and shortens only what can't fit", () => {
  expect(wrap("Mop")).toEqual(["Mop"]);
  expect(wrap("Mop the hall")).toEqual(["Mop the", "hall"]);
  expect(wrap("Mop the hall and stairs")).toEqual(["Mop the", "hall and…"]);
  expect(wrap("Mop the hall and stairs", 3)).toEqual(["Mop the", "hall and", "stairs"]);
  expect(wrap("Refrigerators")).toEqual(["Refrigera…"]);
});
