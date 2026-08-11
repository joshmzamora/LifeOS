import { describe, expect, it } from "vitest";
import {
  DEFAULT_UTD_INTEGRATION_PREFERENCES,
  loadUtdIntegrationPreferences,
  normalizeUtdIntegrationPreferences,
  saveUtdIntegrationPreferences,
  toggleUtdIntegrationSource,
} from "./preferences";

function storage(initial: string | null = null) {
  let value = initial;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
  };
}

describe("UTD integration preferences", () => {
  it("stays fully opt in by default", () => {
    expect(loadUtdIntegrationPreferences(storage())).toEqual(DEFAULT_UTD_INTEGRATION_PREFERENCES);
  });

  it("drops unknown integrations from persisted state", () => {
    expect(normalizeUtdIntegrationPreferences({
      enabled: true,
      sourceIds: ["dining", "not-a-real-source", "comet-calendar"],
    })).toEqual({ enabled: true, sourceIds: ["dining", "comet-calendar"] });
  });

  it("toggles sources without enabling the master switch implicitly", () => {
    const next = toggleUtdIntegrationSource(DEFAULT_UTD_INTEGRATION_PREFERENCES, "ecs-events", true);
    expect(next).toEqual({ enabled: false, sourceIds: ["ecs-events"] });
  });

  it("round trips selected integrations", () => {
    const memory = storage();
    saveUtdIntegrationPreferences(memory, { enabled: true, sourceIds: ["dining", "career-events"] });
    expect(loadUtdIntegrationPreferences(memory)).toEqual({ enabled: true, sourceIds: ["dining", "career-events"] });
  });
});
