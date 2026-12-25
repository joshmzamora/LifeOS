// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from "vitest";
import { installIconTitles } from "./icon-titles";

let stop: () => void;
beforeEach(() => { stop = installIconTitles(); });
afterEach(() => { stop(); document.body.innerHTML = ""; });

function rest(element: Element, pointerType = "mouse") {
  const event = new Event("pointerover", { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  element.dispatchEvent(event);
}

it("names an icon under a mouse, and follows a name that changes", () => {
  document.body.innerHTML = '<button aria-label="Favorite Pizza"><svg></svg></button>';
  const button = document.querySelector("button")!;
  rest(button.firstElementChild!, "touch");
  expect(button.title).toBe("");
  rest(button.firstElementChild!);
  expect(button.title).toBe("Favorite Pizza");
  button.setAttribute("aria-label", "Remove Pizza");
  rest(button);
  expect(button.title).toBe("Remove Pizza");
});

it("leaves words and a control's own hint alone", () => {
  document.body.innerHTML = '<button aria-label="Start Upper A">Start</button><button aria-label="Retry" title="Saved"></button>';
  const [words, own] = document.querySelectorAll("button");
  rest(words);
  rest(own);
  expect(words.title).toBe("");
  expect(own.title).toBe("Saved");
});
