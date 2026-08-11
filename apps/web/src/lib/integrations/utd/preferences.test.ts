import { describe, expect, it } from "vitest";
import {
  DEFAULT_UTD_INTEGRATION_PREFERENCES,
  loadUtdIntegrationPreferences,
  normalizeUtdIntegrationPreferences,
  PUBLIC_UTD_INTEGRATION_IDS,
  saveUtdIntegrationPreferences,
  setUtdIntegrationEnabled,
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

  it("turns on every public source when the user opts in", () => {
    expect(setUtdIntegrationEnabled(DEFAULT_UTD_INTEGRATION_PREFERENCES, true)).toEqual({
      enabled: true,
      sourceIds: PUBLIC_UTD_INTEGRATION_IDS,
    });
  });

  it("restores all public sources when the master integration is re-enabled", () => {
    const customized = { enabled: false, sourceIds: ["dining", "career-events"] };
    expect(setUtdIntegrationEnabled(customized, true)).toEqual({
      enabled: true,
      sourceIds: PUBLIC_UTD_INTEGRATION_IDS,
    });
  });

  it("keeps source choices while the master integration is off", () => {
    const customized = { enabled: true, sourceIds: ["dining", "career-events"] };
    expect(setUtdIntegrationEnabled(customized, false)).toEqual({
      enabled: false,
      sourceIds: ["dining", "career-events"],
    });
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
