"use client";

import dynamic from "next/dynamic";
import { Activity, useEffect, useState, type ComponentProps } from "react";
import { countUse } from "@/lib/stats/count";
import { SimpleTodoView } from "./simple-todo-view";

const TodoDocumentEditor = dynamic(() => import("./todo-document-editor").then(module => module.TodoDocumentEditor), {
  loading: () => <p role="status">Opening document…</p>,
});
const Tracker = dynamic(() => import("./tracker-dashboard-v2").then(module => module.TrackerDashboardV2));

/** Opens on the task lists, which each profile shares across every device. The document stays private to one workspace. */
export function TodoWorkspace(props: ComponentProps<typeof SimpleTodoView>) {
  const [screen, setScreen] = useState<"document" | "tasks" | "track">("tasks");
  const { trackOpenRequest, onTrackRequestHandled } = props;
  useEffect(() => {
    const open = () => setScreen("track");
    window.addEventListener("lifeos:open-track", open);
    return () => window.removeEventListener("lifeos:open-track", open);
  }, []);
  useEffect(() => { if (screen !== "tasks") countUse(screen); }, [screen]);
  const [lastRequest, setLastRequest] = useState(0);
  if (trackOpenRequest && lastRequest !== trackOpenRequest) {
    setLastRequest(trackOpenRequest);
    setScreen("track");
  }
  useEffect(() => {
    if (trackOpenRequest) onTrackRequestHandled?.(trackOpenRequest);
  }, [trackOpenRequest, onTrackRequestHandled]);
  return <>
    {screen === "document" && <TodoDocumentEditor originalTasks={props.shared.status.startsWith("All changes saved") ? props.shared.tasks : undefined} openTasks={() => setScreen("tasks")} />}
    {screen === "track" && <div className="view doc-secondary">
      <button type="button" className="lifeos-action" onClick={() => setScreen("tasks")}>Back to tasks</button>
      <section aria-label="Daily tracking"><Tracker embedded compact /></section>
    </div>}
    {/* Hidden, not removed: a list's entry line can hold text that isn't added yet. */}
    <Activity mode={screen === "tasks" ? "visible" : "hidden"}>
      <div className="view doc-secondary">
        <button type="button" className="lifeos-action" onClick={() => setScreen("document")}>Open document</button>
        <SimpleTodoView {...props} trackOpenRequest={0} />
      </div>
    </Activity>
  </>;
}
