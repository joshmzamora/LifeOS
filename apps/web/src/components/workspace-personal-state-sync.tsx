"use client";

import { useWorkspacePersonalStateSync } from "@/lib/storage/use-workspace-personal-state-sync";

export function WorkspacePersonalStateSync() {
  useWorkspacePersonalStateSync();
  return null;
}
