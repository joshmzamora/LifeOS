"use client";

import { listLoaders } from "@/lib/navigation/list-preload";
import { Activity, useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { countUse } from "@/lib/stats/count";
import { SimpleTodoView } from "./simple-todo-view";

type Editor = Awaited<ReturnType<typeof listLoaders.TodoDocumentEditor>>["TodoDocumentEditor"];

/** Opens on the task lists, which each profile shares across every device. The document stays private to one workspace. */
export function TodoWorkspace({ trackOpenRequest, onTrackRequestHandled, ...props }: ComponentProps<typeof SimpleTodoView>) {
  const [screen, setScreen] = useState<"tasks" | "document" | "failed">("tasks");
  const [DocumentEditor, setDocumentEditor] = useState<Editor | null>(null);
  const [trackRequest, setTrackRequest] = useState(0);
  const documentOpen = screen !== "tasks";
  // Show the editor as soon as its code arrives. A Suspense fallback can
  // otherwise linger after a short fetch. Only the mounted editor opens data.
  useEffect(() => {
    if (screen !== "document" || DocumentEditor) return;
    let current = true;
    void listLoaders.TodoDocumentEditor().then(module => {
      if (current) setDocumentEditor(() => module.TodoDocumentEditor);
    }, () => {
      if (current) setScreen("failed");
    });
    return () => { current = false; };
  }, [screen, DocumentEditor]);

  // The lists own Track. They already hear shortcuts while visible, but
  // Activity disconnects their listener while the document is open.
  const openTrack = useCallback(() => {
    setScreen("tasks");
    setTrackRequest(previous => previous + 1);
  }, []);
  useEffect(() => {
    if (!documentOpen) return;
    countUse("document");
    window.addEventListener("lifeos:open-track", openTrack);
    return () => window.removeEventListener("lifeos:open-track", openTrack);
  }, [documentOpen, openTrack]);
  const lastRequest = useRef(0);
  useEffect(() => {
    if (!trackOpenRequest || lastRequest.current === trackOpenRequest) return;
    lastRequest.current = trackOpenRequest;
    openTrack();
    onTrackRequestHandled?.(trackOpenRequest);
  }, [trackOpenRequest, onTrackRequestHandled, openTrack]);
  return <>
    {documentOpen && (DocumentEditor
      ? <DocumentEditor originalTasks={props.shared.status.startsWith("All changes saved") ? props.shared.tasks : undefined} openTasks={() => setScreen("tasks")} />
      : <div className="simple-notice lifeos-retry" role="status">
          <span>{screen === "failed" ? "Couldn’t open the document." : "Opening document…"}</span>
          {screen === "failed" && <button type="button" className="lifeos-action" onClick={() => setScreen("document")}>Try again</button>}
          <button type="button" className="lifeos-action" onClick={() => setScreen("tasks")}>Back to tasks</button>
        </div>)}
    {/* Hidden, not removed: a list's entry line can hold text that isn't added yet. */}
    <Activity mode={documentOpen ? "hidden" : "visible"}>
      <div className="view doc-secondary">
        <SimpleTodoView {...props} trackOpenRequest={trackRequest} onOpenDocument={() => setScreen("document")} />
      </div>
    </Activity>
  </>;
}
