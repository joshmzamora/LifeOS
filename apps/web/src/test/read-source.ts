import { readFileSync } from "node:fs";

function readNormalized(url: URL): string {
  return readFileSync(url, "utf8").replace(/\r\n/g, "\n");
}

function readResolvedCss(url: URL, parents = new Set<string>()): string {
  if (parents.has(url.href)) throw new Error(`Circular CSS import in test fixture: ${url.href}`);
  const nextParents = new Set(parents);
  nextParents.add(url.href);
  const source = readNormalized(url);
  return source.replace(
    /^\s*@import\s+["']([^"']+[.]css)["'];?\s*$/gm,
    (_match, relativeUrl: string) => readResolvedCss(new URL(relativeUrl, url), nextParents),
  );
}

/** Read a repository source fixture relative to the calling test module.
 * CSS entrypoints are expanded so source-contract tests see the logical cascade
 * instead of depending on physical stylesheet boundaries.
 */
export function readSource(moduleUrl: string, relativeUrl: string): string {
  const url = new URL(relativeUrl, moduleUrl);
  return url.pathname.endsWith(".css") ? readResolvedCss(url) : readNormalized(url);
}
