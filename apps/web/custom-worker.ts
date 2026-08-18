// The OpenNext worker is generated at build time.
// @ts-expect-error Generated module is not present before the Cloudflare build.
import handler from "./.open-next/worker.js";

export { LifeOSUserWithPersonalState as LifeOSUser } from "./src/worker/lifeos-user-with-personal-state";

interface WorkersAiBinding {
  run(
    model: string,
    input: Record<string, unknown>,
    options?: { returnRawResponse?: boolean },
  ): Promise<unknown>;
}

type LifeOSWorkerEnv = CloudflareEnv & {
  AI?: WorkersAiBinding;
};

const REMOTE_NEURAL_VOICE_MODEL = "@cf/deepgram/aura-2-en";
const REMOTE_NEURAL_SPEAKERS: Record<string, string> = {
  af_heart: "luna",
  af_bella: "aurora",
  af_nicole: "athena",
  am_michael: "apollo",
  am_fenrir: "orion",
};

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

async function neuralVoiceResponse(request: Request, env: LifeOSWorkerEnv): Promise<Response> {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return jsonError("Cross-site neural voice requests are not allowed.", 403);
  }

  if (request.method === "HEAD") {
    if (!env.AI) return jsonError("Neural voice service is not configured.", 503);
    return new Response(null, {
      status: 204,
      headers: { "cache-control": "no-store" },
    });
  }

  if (request.method !== "POST") return jsonError("Method not allowed.", 405);
  if (!env.AI) return jsonError("Neural voice service is not configured.", 503);

  let payload: { text?: unknown; voice?: unknown };
  try {
    payload = await request.json() as { text?: unknown; voice?: unknown };
  } catch {
    return jsonError("Invalid neural voice request.", 400);
  }

  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  const voice = typeof payload.voice === "string" ? payload.voice : "af_heart";
  if (!text) return jsonError("Voice text is required.", 400);
  if (text.length > 1_600) return jsonError("Voice text is too long.", 413);

  const speaker = REMOTE_NEURAL_SPEAKERS[voice] ?? REMOTE_NEURAL_SPEAKERS.af_heart;
  try {
    const result = await env.AI.run(
      REMOTE_NEURAL_VOICE_MODEL,
      {
        text,
        speaker,
        encoding: "mp3",
      },
      { returnRawResponse: true },
    );
    if (!(result instanceof Response)) return jsonError("Neural voice returned an invalid response.", 502);
    if (!result.ok) return jsonError(`Neural voice failed with status ${result.status}.`, 502);

    const headers = new Headers(result.headers);
    if (!headers.has("content-type")) headers.set("content-type", "audio/mpeg");
    headers.set("cache-control", "private, no-store");
    return new Response(result.body, { status: 200, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Neural voice generation failed.";
    return jsonError(message, 502);
  }
}

export default {
  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/neural-voice") {
      return neuralVoiceResponse(request, env as LifeOSWorkerEnv);
    }
    return handler.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<CloudflareEnv>;
