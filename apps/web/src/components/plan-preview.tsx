import { AlertTriangle, Clock3 } from "lucide-react";
import { formatTime } from "../lib/dates/calendar";
import type { PlanPreviewViewModel } from "../lib/planning/plan-preview-client";

export type PlanPreviewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; preview: PlanPreviewViewModel }
  | { status: "error"; message: string };

interface PlanPreviewProps {
  state: PlanPreviewState;
}

export function PlanPreview({ state }: PlanPreviewProps) {
  if (state.status === "idle") return null;

  if (state.status === "error") {
    return (
      <section className="task-section" aria-labelledby="plan-preview-title">
        <div className="section-heading">
          <h2 id="plan-preview-title">Plan preview</h2>
          <span>Not applied</span>
        </div>
        <div className="error-banner" role="alert">{state.message}</div>
      </section>
    );
  }

  if (state.status === "loading") {
    return (
      <section className="task-section" aria-labelledby="plan-preview-title" aria-busy="true">
        <div className="section-heading">
          <h2 id="plan-preview-title">Plan preview</h2>
          <span>Building</span>
        </div>
        <div className="empty-line">
          <span />
          <p>Finding conflict-free time for this day…</p>
        </div>
      </section>
    );
  }

  const { preview } = state;

  return (
    <section className="task-section" aria-labelledby="plan-preview-title">
      <div className="section-heading">
        <h2 id="plan-preview-title">Plan preview</h2>
        <span>{preview.blocks.length} proposed · Not applied</span>
      </div>

      {preview.isEmpty ? (
        <div className="empty-line">
          <span />
          <p>Nothing needs planning for this day.</p>
        </div>
      ) : preview.blocks.length > 0 ? (
        <ol className="timeline" aria-label="Proposed task and routine blocks">
          {preview.blocks.map((block) => (
            <li key={block.id} className="timeline-item">
              <time dateTime={block.start}>{formatTime(new Date(block.start))}</time>
              <div className="timeline-marker" data-type={block.schedulingType} />
              <div className="timeline-content">
                <div>
                  <h3>{block.title}</h3>
                  <p>
                    {formatTime(new Date(block.end))} · {block.entityType === "task" ? "Task" : "Routine"} preview
                  </p>
                </div>
                <span className="type-label" data-type={block.schedulingType}>Preview</span>
              </div>
            </li>
          ))}
        </ol>
      ) : null}

      {preview.warnings.length > 0 && (
        <div aria-label="Unscheduled plan items">
          <div className="section-heading" style={{ marginTop: 24 }}>
            <h2>Needs attention</h2>
            <span>{preview.warnings.length} unscheduled</span>
          </div>
          {preview.warnings.map((warning) => (
            <div className="empty-line" key={warning.key}>
              <AlertTriangle aria-hidden="true" size={17} />
              <p>
                <strong>{warning.title}</strong>{warning.occurrenceDate ? ` · ${warning.occurrenceDate}` : ""}
                <br />
                {warning.detail}
              </p>
            </div>
          ))}
        </div>
      )}

      {!preview.isEmpty && (
        <div className="empty-line" aria-label="Preview only notice">
          <Clock3 aria-hidden="true" size={17} />
          <p>This is a preview only. Nothing has been added to your schedule or changed.</p>
        </div>
      )}
    </section>
  );
}
