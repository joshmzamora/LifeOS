import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

function readWorker(): string {
  return readSource(import.meta.url, "../../custom-worker.ts");
}

describe("neural voice worker request validation", () => {
  it("rejects null, primitive, and array JSON payloads before reading fields", () => {
    const worker = readWorker();
    const parse = worker.indexOf("payload = await request.json();");
    const guard = worker.indexOf('if (!payload || typeof payload !== "object" || Array.isArray(payload))', parse);
    const bodyCast = worker.indexOf("const body = payload as", guard);
    const textRead = worker.indexOf("body.text", bodyCast);

    expect(parse).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(parse);
    expect(bodyCast).toBeGreaterThan(guard);
    expect(textRead).toBeGreaterThan(bodyCast);
    expect(worker.slice(guard, bodyCast)).toContain('jsonError("Invalid neural voice request.", 400)');
  });
});
