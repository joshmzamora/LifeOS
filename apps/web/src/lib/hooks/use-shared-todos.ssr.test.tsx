import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useSharedTodos } from "./use-shared-todos";

function TodoHookProbe() {
  const todos = useSharedTodos([]);
  return <span>{todos.status}</span>;
}

describe("useSharedTodos server rendering", () => {
  it("does not touch browser storage during render", () => {
    expect(() => renderToString(<TodoHookProbe />)).not.toThrow();
  });
});
