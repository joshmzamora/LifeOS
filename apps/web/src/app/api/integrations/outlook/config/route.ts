import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  // Microsoft OAuth client IDs are public identifiers, not secrets. Keep the
  // deployment setting on the server so the LifeOS UI never asks the user to
  // configure or paste one.
  const clientId = (
    process.env.MICROSOFT_CLIENT_ID
    ?? process.env.NEXT_PUBLIC_MICROSOFT_CLIENT_ID
    ?? ""
  ).trim();

  return NextResponse.json(
    {
      configured: Boolean(clientId),
      clientId: clientId || null,
    },
    {
      headers: {
        "cache-control": "no-store, max-age=0",
      },
    },
  );
}
