import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { qrCode, qrPath } from "./qr-code";

const print = (text: string) => createHash("sha256").update(qrCode(text).map((row) => row.map(Number).join("")).join("\n")).digest("hex").slice(0, 16);

// The expected values come from another encoder (python-qrcode), given the same version, level and mask,
// and OpenCV reads each of these codes back as its text.
it.each([
  ["Pod", 21, "5546961ccbe29387"],
  ["https://pod.example/t/ü✓", 29, "68616289a6d6d296"],
  ["https://pod.example/t/", 25, "d6342cec1a992e59"],
  ["https://pod.example.workers.dev/t/", 29, "08ddab46415154b0"],
  ["https://pod.example.workers.dev/t/AbCdEfGh01234_-9", 33, "c6200417bb6b76c2"],
  ["https://pod.example/t/01234567890123456789012345678901234567890123456789", 37, "18e5102c33cfec10"],
  ["https://pod.example/t/01234567890123456789012345678901234567890123456789012345678901234567890123456789", 41, "386b276db99baa66"],
  ["https://pod.example/t/0123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789", 45, "f86e3bf5f6d0d6e9"],
  ["https://pod.example/t/0123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890123456789", 49, "6430c7c16f0e2067"],
] as Array<[string, number, string]>)("draws the standard code for %s", (text, size, expected) => {
  expect(qrCode(text)).toHaveLength(size);
  expect(print(text)).toBe(expected);
});

it("refuses an address that doesn't fit", () => {
  expect(() => qrCode("a".repeat(153))).toThrow("too long");
});

it("leaves a white edge around the drawn path", () => {
  expect(qrPath([[true, true], [false, true]])).toBe("M4 4h2v1h-2zM5 5h1v1h-1z");
});
