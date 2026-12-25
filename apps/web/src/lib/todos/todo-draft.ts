/**
 * Multiline task draft validation; after partial failure retain only unsaved tasks.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
/** A newline is a task boundary. Preserve repeated titles: they may be intentional. */
export function todoDraftTitles(draft: string): string[] {
  return draft.split(/\r?\n/)
    // The box of a pasted checklist goes with its bullet. On its own, "[x]" may be meant.
    .map(line => line.trim().replace(/^(?:[-*•](?:\s+\[[ xX]?\](?=\s|$))?|\d+[.)])(?:\s+|$)/, "").trim())
    .filter(Boolean);
}

export async function submitTodoDraft(draft: string, create: (title: string) => Promise<void>) {
  const titles = todoDraftTitles(draft);
  if (titles.length > 100) throw new Error("Add up to 100 tasks at a time.");
  if (titles.some(title => title.length > 500)) throw new Error("Keep each task under 500 characters.");

  for (let index = 0; index < titles.length; index++) {
    try {
      // Each create acknowledges durable local queueing, rather than waiting for the network.
      await create(titles[index]);
    } catch (error) {
      return {
        added: index,
        remaining: titles.slice(index).join("\n"),
        error: error instanceof Error ? error.message : "Could not add tasks. Your remaining tasks are still here.",
      };
    }
  }
  return { added: titles.length, remaining: "", error: null };
}
