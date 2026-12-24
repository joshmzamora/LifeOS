/** Adding, changing and finishing this profile's private chores, the same way on Chores and on Home. */
import type { Task } from "@lifeos/core";
import type { NewTaskInput, useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { loadPreferences } from "@/lib/preferences/preferences";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

type Store = Pick<ReturnType<typeof useLifeOSStore>, "data" | "proposeTask" | "proposeTaskUpdate" | "applyLifeChangeProposal" | "setChoreDone" | "deleteTask">;

/** Props for SimpleChores. */
export function privateChores(store: Store) {
  return {
    privateTasks: store.data.tasks,
    async onCreatePrivate(input: NewTaskInput): Promise<void> {
      const proposal = await store.proposeTask(input, "capture", new Date(), loadPreferences(profileLocalStorage()));
      if (proposal.status !== "ready_for_review") {
        throw new Error(proposal.clarifications[0]?.question ?? "Pod needs one more detail before adding that chore.");
      }
      await store.applyLifeChangeProposal(proposal.id);
    },
    async onUpdatePrivate(id: string, input: NewTaskInput): Promise<void> {
      const proposal = await store.proposeTaskUpdate(id, input);
      if (proposal.status !== "ready_for_review") {
        throw new Error(proposal.clarifications[0]?.question ?? "Pod needs one more detail before updating that chore.");
      }
      await store.applyLifeChangeProposal(proposal.id);
    },
    async onTogglePrivate(task: Task, done: boolean): Promise<void> { await store.setChoreDone(task.id, done); },
    async onDeletePrivate(id: string): Promise<void> { await store.deleteTask(id); },
  };
}
