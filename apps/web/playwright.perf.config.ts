import base from "./playwright.config";

/**
 * Opt-in performance profiling (`npm run test:perf`), kept out of CI's `test:e2e`.
 * Specs in `e2e/*.perf.ts` seed thousands of tasks and workouts and log timings;
 * they assert bounded rendering, not speed. Compare runs on the same machine only.
 */
const perfConfig = {
  ...base,
  testMatch: "**/*.perf.ts",
  retries: 0,
  timeout: 300_000,
};

export default perfConfig;
