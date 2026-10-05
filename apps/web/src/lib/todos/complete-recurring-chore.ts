/** Do not create another occurrence until the original completion has saved. */
export async function completeRecurringChore(actions: {
  complete(): Promise<void>;
  createNext(): Promise<void>;
  restore(): Promise<void>;
}): Promise<void> {
  await actions.complete();
  try {
    await actions.createNext();
  } catch (error) {
    try {
      await actions.restore();
    } catch {
      throw new Error("The chore was completed, but its next occurrence could not be saved or the original restored. Refresh and check the chore before trying again.");
    }
    throw error;
  }
}
