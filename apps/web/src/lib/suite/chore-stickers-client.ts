/** Pod's requests about stickers. Nothing is kept on the device: a sticker only works once the server has it. */
import { SUITE_PROFILE_HEADER } from "@/lib/storage/shared-suite";
import { WORKSPACE_HEADER, getWorkspaceId } from "@/lib/storage/workspace";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";
import { STICKERS_API, STICKER_PAGE, type ChoreSticker } from "@/lib/suite/chore-stickers";

export interface StickerAnswer { stickers: ChoreSticker[]; id?: string }

export const stickerUrl = (sticker: ChoreSticker) => new URL(STICKER_PAGE + sticker.id, location.origin).href;

export async function askStickers(change?: { action: "make"; chore: string } | { action: "off"; id: string }): Promise<StickerAnswer> {
  const response = await fetch(STICKERS_API, {
    method: change ? "POST" : "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    headers: { "content-type": "application/json", [WORKSPACE_HEADER]: getWorkspaceId(), [SUITE_PROFILE_HEADER]: browserActiveProfileId() ?? "none" },
    ...(change ? { body: JSON.stringify(change) } : {}),
  }).catch(() => { throw new Error("Stickers need a connection. Try again once you’re online."); });
  const answer = await response.json().catch(() => null) as (StickerAnswer & { error?: string }) | null;
  if (!response.ok || !Array.isArray(answer?.stickers)) throw new Error(answer?.error ?? "Stickers couldn’t load. Try again.");
  return answer;
}
