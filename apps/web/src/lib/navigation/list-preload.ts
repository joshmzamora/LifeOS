/** Keep the private editor and Track in the To Do bundle graph. Moving
 * these imports to the shell duplicates code already loaded by the lists. */
import { prepareOnPress, settleViewPreload, shareViewLoad } from "./view-preload";

export const listLoaders = {
  TodoDocumentEditor: shareViewLoad(() => import("@/components/todo-document-editor")),
  TrackerDashboardV2: shareViewLoad(() => import("@/components/tracker-dashboard-v2")),
};

export const listPress = {
  document: prepareOnPress(() => { void settleViewPreload(listLoaders.TodoDocumentEditor()); }),
  track: prepareOnPress(() => { void settleViewPreload(listLoaders.TrackerDashboardV2()); }),
};
