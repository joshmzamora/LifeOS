/** Kept apart from the document itself, so Settings doesn't load the editor's code to ask about it. */
export const documentDatabaseName = (workspaceId: string) => `lifeos.todo-document.v1.${workspaceId}`;

/** Sends writing a closed document still holds. Resolves to true when nothing is left. */
export async function sendSavedDocument(workspaceId: string): Promise<boolean> {
  // Someone who never opened a document has nothing to send, also without a connection.
  if (typeof indexedDB.databases === "function"
    && !(await indexedDB.databases()).some(({ name }) => name === documentDatabaseName(workspaceId))) return true;
  const { openTodoDocument } = await import("./todo-document-session");
  return openTodoDocument().send();
}
