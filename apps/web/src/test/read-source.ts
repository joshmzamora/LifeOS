import { readFileSync } from "node:fs";

/** Read a repository source fixture relative to the calling test module. */
export function readSource(moduleUrl: string, relativeUrl: string): string {
  return readFileSync(new URL(relativeUrl, moduleUrl), "utf8").replace(/\r\n/g, "\n");
}
