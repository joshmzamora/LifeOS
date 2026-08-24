import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("browser bridge request validation", () => {
  it("rejects inherited provider keys and malformed requests before opening a provider tab", () => {
    const background = read("../../../browser-bridge/background.js");

    expect(background).toContain('Object.hasOwn(PROVIDERS, value)');
    expect(background).toContain('if (!isNonEmptyString(message.requestId))');
    expect(background).toContain('if (!isProvider(message.provider))');
    expect(background).toContain('if (!isNonEmptyString(message.prompt))');

    const requestValidation = background.indexOf('if (!isNonEmptyString(message.requestId))');
    const providerTab = background.indexOf('const tab = await createProviderTab(message.provider);');
    expect(requestValidation).toBeGreaterThan(-1);
    expect(providerTab).toBeGreaterThan(requestValidation);
  });
});
