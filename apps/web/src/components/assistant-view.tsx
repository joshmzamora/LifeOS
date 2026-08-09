"use client";

import { AlertTriangle, ArrowUp, Check, Sparkles, X } from "lucide-react";
import { FormEvent, useMemo, useState } from "react";
import type { AIProposal } from "@/worker/ai/contracts";
import {
  approveAndApplyProposal,
  generateAssistant,
  rejectProposal,
  type AssistantCapabilityId,
} from "@/lib/ai/assistant-client";
import {
  ASSISTANT_CAPABILITIES,
  applicationStatusMessage,
  assistantErrorMessage,
  buildProposalReviewModel,
} from "@/lib/ai/assistant-ui-model";

interface AssistantViewProps {
  onApplied?(): void | Promise<void>;
}

type AssistantEntry =
  | { id: string; type: "answer"; content: string }
  | { id: string; type: "refusal"; content: string }
  | { id: string; type: "proposal"; proposal: AIProposal; statusMessage?: string; error?: string };

export function AssistantView({ onApplied }: AssistantViewProps) {
  const [capabilityId, setCapabilityId] = useState<AssistantCapabilityId>("explain_day");
  const [message, setMessage] = useState("");
  const [entries, setEntries] = useState<AssistantEntry[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [actingProposalId, setActingProposalId] = useState<string | null>(null);
  const capability = useMemo(
    () => ASSISTANT_CAPABILITIES.find((item) => item.id === capabilityId) ?? ASSISTANT_CAPABILITIES[0],
    [capabilityId],
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = message.trim();
    if (!trimmed || generating) return;
    setGenerating(true);
    setGenerationError(null);
    try {
      const result = await generateAssistant(capabilityId, trimmed);
      if (result.kind === "answer") {
        setEntries((current) => [...current, { id: result.requestId, type: "answer", content: result.content }]);
      } else if (result.kind === "refusal") {
        setEntries((current) => [...current, { id: result.requestId, type: "refusal", content: result.message }]);
      } else {
        setEntries((current) => [...current, { id: result.requestId, type: "proposal", proposal: result.proposal }]);
      }
      setMessage("");
    } catch (error) {
      setGenerationError(assistantErrorMessage(error));
    } finally {
      setGenerating(false);
    }
  }

  function replaceProposal(id: string, update: (entry: Extract<AssistantEntry, { type: "proposal" }>) => AssistantEntry) {
    setEntries((current) => current.map((entry) => entry.type === "proposal" && entry.proposal.id === id ? update(entry) : entry));
  }

  async function approve(proposal: AIProposal) {
    setActingProposalId(proposal.id);
    replaceProposal(proposal.id, (entry) => ({ ...entry, error: undefined, statusMessage: undefined }));
    try {
      const result = await approveAndApplyProposal(proposal.id);
      replaceProposal(proposal.id, (entry) => ({
        ...entry,
        proposal: result.proposal,
        statusMessage: applicationStatusMessage(result.replanEnqueued),
      }));
      await onApplied?.();
    } catch (error) {
      replaceProposal(proposal.id, (entry) => ({ ...entry, error: assistantErrorMessage(error) }));
    } finally {
      setActingProposalId(null);
    }
  }

  async function reject(proposal: AIProposal) {
    setActingProposalId(proposal.id);
    replaceProposal(proposal.id, (entry) => ({ ...entry, error: undefined, statusMessage: undefined }));
    try {
      const result = await rejectProposal(proposal.id);
      replaceProposal(proposal.id, (entry) => ({ ...entry, proposal: result.proposal, statusMessage: "Proposal rejected. No LifeOS state was changed." }));
    } catch (error) {
      replaceProposal(proposal.id, (entry) => ({ ...entry, error: assistantErrorMessage(error) }));
    } finally {
      setActingProposalId(null);
    }
  }

  return (
    <div className="view assistant-view">
      <header className="view-header assistant-header">
        <div>
          <p className="eyebrow">Reviewed AI</p>
          <h1>Assistant</h1>
        </div>
        <div className="assistant-safety"><Sparkles aria-hidden="true" size={15} /> Suggestions never apply themselves</div>
      </header>

      <section className="assistant-intro" aria-labelledby="assistant-capability-heading">
        <div>
          <p className="eyebrow" id="assistant-capability-heading">What do you need?</p>
          <div className="assistant-capability-grid">
            {ASSISTANT_CAPABILITIES.map((item) => (
              <button
                type="button"
                key={item.id}
                data-active={capabilityId === item.id}
                onClick={() => setCapabilityId(item.id)}
              >
                <strong>{item.label}</strong>
                <span>{item.description}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="assistant-thread" aria-live="polite">
        {entries.length === 0 && (
          <div className="assistant-empty">
            <Sparkles aria-hidden="true" size={22} />
            <h2>Ask LifeOS about your actual plan.</h2>
            <p>Read-only capabilities answer directly. Any consequential suggestion becomes a proposal you must review before it can change LifeOS.</p>
          </div>
        )}

        {entries.map((entry) => {
          if (entry.type === "answer") {
            return <article className="assistant-response" key={entry.id}><p className="eyebrow">LifeOS</p><div>{entry.content}</div></article>;
          }
          if (entry.type === "refusal") {
            return <article className="assistant-response assistant-response-muted" key={entry.id}><p className="eyebrow">Unable to help with that</p><div>{entry.content}</div></article>;
          }
          return (
            <ProposalReview
              key={entry.id}
              entry={entry}
              acting={actingProposalId === entry.proposal.id}
              onApprove={() => void approve(entry.proposal)}
              onReject={() => void reject(entry.proposal)}
            />
          );
        })}
      </section>

      {generationError && <div className="assistant-error" role="alert"><AlertTriangle aria-hidden="true" size={16} />{generationError}</div>}

      <form className="assistant-composer" onSubmit={submit}>
        <label htmlFor="assistant-message">{capability.label}</label>
        <div className="assistant-compose-row">
          <textarea
            id="assistant-message"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Describe what you want help with…"
            rows={3}
            disabled={generating}
          />
          <button type="submit" disabled={generating || message.trim().length === 0} aria-label="Send to LifeOS assistant">
            {generating ? <span className="assistant-spinner" aria-hidden="true" /> : <ArrowUp aria-hidden="true" size={19} />}
          </button>
        </div>
        <p>LifeOS chooses the provider and model. AI cannot directly edit your plan or data.</p>
      </form>
    </div>
  );
}

function ProposalReview({
  entry,
  acting,
  onApprove,
  onReject,
}: {
  entry: Extract<AssistantEntry, { type: "proposal" }>;
  acting: boolean;
  onApprove(): void;
  onReject(): void;
}) {
  const model = buildProposalReviewModel(entry.proposal);
  const pending = entry.proposal.status === "pending_review";

  return (
    <article className="assistant-proposal">
      <div className="assistant-proposal-heading">
        <div>
          <p className="eyebrow">Review required</p>
          <h2>{model.title}</h2>
        </div>
        <span data-status={entry.proposal.status}>{entry.proposal.status.replace(/_/g, " ")}</span>
      </div>
      <p className="assistant-rationale">{model.rationale}</p>

      {model.assumptions.length > 0 && (
        <div className="assistant-assumptions"><strong>Assumptions</strong><ul>{model.assumptions.map((item) => <li key={item}>{item}</li>)}</ul></div>
      )}

      <div className="assistant-review-section">
        <div className="section-heading"><h3>Exact changes</h3><span>{model.mutations.length}</span></div>
        <ol className="assistant-mutations">
          {model.mutations.map((mutation) => (
            <li key={mutation.index}>
              <strong>{mutation.label}</strong>
              <details><summary>View exact mutation</summary><pre>{mutation.detail}</pre></details>
            </li>
          ))}
        </ol>
      </div>

      <div className="assistant-review-section">
        <div className="section-heading"><h3>Schedule preview</h3><span>Not persisted</span></div>
        <div className="assistant-preview-summary">
          <div><strong>{model.scheduledCount}</strong><span>planned blocks</span></div>
          <div><strong>{model.unscheduledCount}</strong><span>unscheduled</span></div>
          <div><strong>{model.diagnosticsCount}</strong><span>diagnostics</span></div>
        </div>
        {entry.proposal.schedulePreview.blocks.slice(0, 6).map((block) => (
          <div className="assistant-preview-row" key={`${block.entityType}:${block.entityId}:${block.start}`}>
            <span>{new Date(block.start).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>
            <strong>{block.entityType} · {block.entityId}</strong>
          </div>
        ))}
        {entry.proposal.schedulePreview.unscheduled.map((item) => (
          <div className="assistant-preview-row assistant-preview-warning" key={`${item.entityType}:${item.entityId}:${item.occurrenceKey ?? ""}`}>
            <span>{item.code.replace(/_/g, " ")}</span><strong>{item.message}</strong>
          </div>
        ))}
      </div>

      {entry.error && <div className="assistant-error" role="alert"><AlertTriangle aria-hidden="true" size={16} />{entry.error}</div>}
      {entry.statusMessage && <div className="assistant-success" role="status"><Check aria-hidden="true" size={16} />{entry.statusMessage}</div>}

      {pending && (
        <div className="assistant-proposal-actions">
          <button className="assistant-reject" type="button" onClick={onReject} disabled={acting}><X aria-hidden="true" size={17} />Reject</button>
          <button className="assistant-approve" type="button" onClick={onApprove} disabled={acting}><Check aria-hidden="true" size={17} />{acting ? "Applying…" : "Approve changes"}</button>
        </div>
      )}
    </article>
  );
}
