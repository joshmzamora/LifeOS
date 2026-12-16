"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type ComponentProps } from "react";
import type { SimpleTodoView } from "./simple-todo-view";
import { TodoDocumentEditor } from "./todo-document-editor";

const TaskLists = dynamic(() => import("./simple-todo-view").then(module => module.SimpleTodoView));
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
  const [lastRequest, setLastRequest] = useState(0);
  if (trackOpenRequest && lastRequest !== trackOpenRequest) {
    setLastRequest(trackOpenRequest);
    setScreen("track");
  }
  useEffect(() => {
    if (trackOpenRequest) onTrackRequestHandled?.(trackOpenRequest);
  }, [trackOpenRequest, onTrackRequestHandled]);
  if (screen === "document") return <TodoDocumentEditor originalTasks={props.shared.status.startsWith("All changes saved") ? props.shared.tasks : undefined} openTasks={() => setScreen("tasks")} />;
  return <div className="view doc-secondary">
    {screen === "track"
      ? <button type="button" className="lifeos-action" onClick={() => setScreen("tasks")}>Back to tasks</button>
      : <button type="button" className="lifeos-action" onClick={() => setScreen("document")}>Open document</button>}
    {screen === "track" ? <section aria-label="Daily tracking"><Tracker embedded compact /></section>
      : <TaskLists {...props} trackOpenRequest={0} />}
  </div>;
}
