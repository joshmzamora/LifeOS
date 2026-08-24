import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("notes worker payload validation", () => {
  it("rejects null, primitive, and array JSON before reading note identity fields", () => {
    const source = read("./lifeos-user-with-notes.ts");
    const parse = source.indexOf("parsed = JSON.parse(text)");
    const shapeGuard = source.indexOf('if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))', parse);
    const identityRead = source.indexOf("payload.id !== noteId", shapeGuard);

    expect(parse).toBeGreaterThan(-1);
    expect(shapeGuard).toBeGreaterThan(parse);
    expect(identityRead).toBeGreaterThan(shapeGuard);
    expect(source.slice(shapeGuard, identityRead)).toContain('return json({ error: "Invalid note payload" }, 400);');
  });
});
