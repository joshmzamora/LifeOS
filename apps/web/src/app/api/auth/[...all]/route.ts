import { createAuth } from "@/lib/auth";

async function handler(request: Request): Promise<Response> {
  return createAuth().handler(request);
}

export { handler as GET, handler as POST };
