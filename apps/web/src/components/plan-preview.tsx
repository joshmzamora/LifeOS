import { AlertTriangle, CalendarClock, Check, CheckCircle2, Clock3, Play, SkipForward } from "lucide-react";
import { formatTime } from "../lib/dates/calendar";
import type { TimeFormat } from "../lib/preferences/preferences";
import type {
  CommittedPlanBlock,
  PlanPreviewViewModel,
} from "../lib/planning/plan-preview-client";
import executionStyles from "./plan-execution.module.css";

export type PlanPreviewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; preview: PlanPreviewViewModel }
  | { status: "applying"; preview: PlanPreviewViewModel }
  | { status: "applied"; count: number; duplicate: boolean }
  | { status: "error"; message: string };

interface PlanPreviewProps {
  state: PlanPreviewState;
  timeFormat?: TimeFormat;
  onApply?(): void;
}

export function PlanPreview({ state, timeFormat = "12-hour", onApply }: PlanPreviewProps) {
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

  if (state.status === "applied") {
    return (
      <section className="task-section" aria-labelledby="plan-preview-title">
        <div className="section-heading">
          <h2 id="plan-preview-title">Plan applied</h2>
          <span>{state.count} committed</span>
        </div>
        <div className="empty-line" role="status">
          <CheckCircle2 aria-hidden="true" size={17} />
          <p>
            {state.duplicate
              ? "This exact plan was already applied. No duplicate blocks were created."
              : "Accepted blocks are now committed to their tasks and routines."}
          </p>
        </div>
      </section>
    );
  }

  const { preview } = state;
  const applying = state.status === "applying";

  return (
    <section className="task-section" aria-labelledby="plan-preview-title" aria-busy={applying}>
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
              <time dateTime={block.start}>{formatTime(new Date(block.start), timeFormat)}</time>
              <div className="timeline-marker" data-type={block.schedulingType} />
              <div className="timeline-content">
                <div>
                  <h3>{block.title}</h3>
                  <p>
                    {formatTime(new Date(block.end), timeFormat)} · {block.entityType === "workSession" ? "Work session" : "Routine"} preview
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
          <p>This is a preview only until you explicitly apply it.</p>
        </div>
      )}

      {preview.blocks.length > 0 && onApply && (
        <button className="add-button" type="button" onClick={onApply} disabled={applying}>
          <CheckCircle2 aria-hidden="true" size={17} />
          <span>{applying ? "Applying…" : "Apply Plan"}</span>
        </button>
      )}
    </section>
  );
}

export function CommittedPlan({
  blocks,
  timeFormat = "12-hour",
  onStartSession,
  onCompleteSession,
  onSkipSession,
  onDeferSession,
}: {
  blocks: CommittedPlanBlock[];
  timeFormat?: TimeFormat;
  onStartSession?(id: string): void;
  onCompleteSession?(id: string): void;
  onSkipSession?(id: string): void;
  onDeferSession?(id: string): void;
}) {
  if (blocks.length === 0) return null;

  return (
    <section className="task-section" aria-labelledby="committed-plan-title">
      <div className="section-heading">
        <h2 id="committed-plan-title">Committed plan</h2>
        <span>{blocks.length} applied</span>
      </div>
      <ol className="timeline" aria-label="Committed task and routine blocks">
        {blocks.map((block) => (
          <li
            key={block.id}
            className="timeline-item"
            data-work-session-id={block.entityType === "workSession" ? block.entityId : undefined}
          >
            <time dateTime={block.start}>{formatTime(new Date(block.start), timeFormat)}</time>
            <div className="timeline-marker" data-type={block.schedulingType} />
            <div className="timeline-content">
              <div>
                <h3>{block.title}</h3>
                <p>
                  {formatTime(new Date(block.end), timeFormat)} · {block.entityType === "workSession" ? "Work session" : "Routine"}
                </p>
              </div>
              <div className={executionStyles.actions}>
                {block.entityType === "workSession" && block.status === "planned" && onStartSession && (
                  <button type="button" onClick={() => onStartSession(block.entityId)}>
                    <Play aria-hidden="true" size={13} fill="currentColor" /> Start
                  </button>
                )}
                {block.entityType === "workSession" && block.status === "in_progress" && onCompleteSession && (
                  <button
                    type="button"
                    className={executionStyles.complete}
                    onClick={() => onCompleteSession(block.entityId)}
                  >
                    <Check aria-hidden="true" size={14} /> Complete
                  </button>
                )}
                {block.entityType === "workSession" && block.status === "planned" && onSkipSession && (
                  <button type="button" onClick={() => onSkipSession(block.entityId)}>
                    <SkipForward aria-hidden="true" size={13} /> Skip
                  </button>
                )}
                {block.entityType === "workSession" && block.status === "planned" && onDeferSession && (
                  <button type="button" onClick={() => onDeferSession(block.entityId)}>
                    <CalendarClock aria-hidden="true" size={13} /> Move
                  </button>
                )}
                <span className="type-label" data-type={block.schedulingType}>
                  {block.entityType === "routine"
                    ? "Committed"
                    : block.status === "in_progress"
                      ? "In progress"
                      : block.status === "completed"
                        ? "Completed"
                        : block.status === "skipped"
                          ? "Skipped"
                          : "Planned"}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
