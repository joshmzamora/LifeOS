"use client";

import { startTransition, useEffect, useState } from "react";

const FIRST_BATCH = 40;
const NEXT_BATCH = 80;

/**
 * Paint the first screenful of long lists before mounting their tail.
 * Append only, never evict mounted rows (focus, draft inputs, native find and
 * drag targets remain ordinary DOM). The latest items are sliced by the caller.
 */
export function useProgressiveList(total: number, minimum = 0): number {
  const [limit, setLimit] = useState(FIRST_BATCH);
  // Keep the high-water mark when a drag or an expanded workout forces an
  // immediate reveal. Never remove those rows when that interaction ends.
  const immediate = Math.max(minimum, total <= NEXT_BATCH ? total : 0);
  if (immediate > limit) setLimit(immediate);
  const visible = Math.min(total, Math.max(limit, immediate));
  useEffect(() => {
    if (visible >= total) return;
    // Yield a browser paint between batches; the transition allows urgent
    // input and navigation to interrupt a pending render. Larger later
    // batches avoid repeatedly reconciling an already substantial prefix.
    const timer = window.setTimeout(() => {
      const batch = visible >= FIRST_BATCH + NEXT_BATCH ? NEXT_BATCH * 2 : NEXT_BATCH;
      startTransition(() => setLimit(previous => Math.max(previous, visible + batch)));
    }, 32);
    return () => window.clearTimeout(timer);
  }, [total, visible]);
  return visible;
}
