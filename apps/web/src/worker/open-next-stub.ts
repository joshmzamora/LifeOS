/** Stands in for the generated OpenNext worker, so a test can drive custom-worker.ts without a build (vitest.config.mts). */
const stub = { fetch: async (): Promise<Response> => new Response(null, { status: 404 }) };
export default stub;
