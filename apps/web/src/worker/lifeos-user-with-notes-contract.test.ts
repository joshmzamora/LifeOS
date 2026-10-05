import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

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
