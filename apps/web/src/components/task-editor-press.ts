import { createContext, useContext } from "react";
import type { prepareOnPress } from "@/lib/navigation/view-preload";

// The app shell owns the imports. Screens share the handlers without
// bundling another copy of the editors' dependencies in every entry point.
type Press = ReturnType<typeof prepareOnPress>;
export const TaskEditorPress = createContext<{ task?: Press; add?: Press }>({});
export const useTaskEditorPress = () => useContext(TaskEditorPress);
