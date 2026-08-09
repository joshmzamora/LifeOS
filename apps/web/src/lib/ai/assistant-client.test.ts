import { describe, expect, it, vi } from "vitest";
import {
  AssistantApiError,
  approveAndApplyProposal,
  generateAssistant,
  rejectProposal,
} from "./assistant-client";

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const proposal = {
  id: "proposal-1",
  requestId: "request-1",
  status: "pending_review",
  title: "Prioritize calculus",
  rationale: "Exam is tomorrow.",
  assumptions: [],
  mutations: [],
  schedulePreview: { inputFingerprint: "abc", blocks: [], unscheduled: [], diagnostics: [] },
};

describe("assistant client", () => {
  it("returns read-only answers without touching proposal mutation endpoints", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response({
      requestId: "request-answer",
      kind: "answer",
      content: "Start with the 9 AM block.",
      provider: "hidden",
      model: "hidden",
      costMicrousd: 12,
    }));

    const result = await generateAssistant("explain_day", "What should I do?", fetchImpl);

    expect(result).toEqual({ requestId: "request-answer", kind: "answer", content: "Start with the 9 AM block." });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith("/api/ai/generate", expect.objectContaining({ method: "POST" }));
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes("/api/ai/proposals"))).toBe(false);
  });

  it("returns proposals as pending review without applying them during generation", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response({
      requestId: "request-1",
      kind: "proposal",
      proposal,
      provider: "hidden",
      model: "hidden",
      costMicrousd: 30,
    }));

    const result = await generateAssistant("help_prioritize", "Help prioritize", fetchImpl);

    expect(result.kind).toBe("proposal");
    if (result.kind === "proposal") expect(result.proposal.status).toBe("pending_review");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("requires approve before apply and returns application replan status", async () => {
    const approved = { ...proposal, status: "approved" };
    const applied = { ...proposal, status: "applied" };
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response({ proposal: approved, idempotent: false }))
      .mockResolvedValueOnce(response({ proposal: applied, idempotent: false, replanEnqueued: true }));

    const result = await approveAndApplyProposal("proposal-1", fetchImpl);

    expect(result.replanEnqueued).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({ proposalId: "proposal-1", action: "approve" });
    expect(JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))).toEqual({ proposalId: "proposal-1", action: "apply" });
  });

  it("never applies if approval fails as stale", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response({
      error: "AI proposal is stale because planning state changed",
      code: "proposal_stale",
    }, 409));

    await expect(approveAndApplyProposal("proposal-1", fetchImpl)).rejects.toMatchObject({ code: "proposal_stale" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects a proposal without applying it", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response({
      proposal: { ...proposal, status: "rejected" },
      idempotent: false,
    }));
    const result = await rejectProposal("proposal-1", fetchImpl);
    expect(result.proposal.status).toBe("rejected");
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({ proposalId: "proposal-1", action: "reject" });
  });

  it("normalizes provider, rate, and budget API failures", async () => {
    for (const code of ["provider_unavailable", "ai_rate_limited", "ai_budget_exceeded"]) {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response({ error: "blocked", code }, 503));
      try {
        await generateAssistant("explain_day", "hello", fetchImpl);
        throw new Error("Expected generation to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(AssistantApiError);
        expect(error).toMatchObject({ code });
      }
    }
  });
});
