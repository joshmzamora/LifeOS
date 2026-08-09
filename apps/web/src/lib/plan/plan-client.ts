import { normalizePlanPayload, type PersistedPlanView } from "./today-execution";

async function responseError(response: Response): Promise<Error> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.trim()) return new Error(body.error);
  } catch {
    // Fall through to the status-based message.
  }
  return new Error(`Plan request failed (${response.status})`);
}

export async function fetchCurrentPlan(fetchImpl: typeof fetch = fetch): Promise<PersistedPlanView | null> {
  const response = await fetchImpl("/api/plan", {
    method: "GET",
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw await responseError(response);
  return normalizePlanPayload(await response.json());
}

export async function requestReplan(
  fetchImpl: typeof fetch = fetch,
  asOf = new Date().toISOString(),
): Promise<PersistedPlanView> {
  const response = await fetchImpl("/api/plan", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({ asOf }),
  });
  if (!response.ok) throw await responseError(response);
  return normalizePlanPayload(await response.json());
}
