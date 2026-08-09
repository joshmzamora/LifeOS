import { getAuth } from "@/lib/auth";

export async function getAuthenticatedUserId(request: Request): Promise<string | null> {
  const session = await getAuth().api.getSession({ headers: request.headers });
  return session?.user.id ?? null;
}
