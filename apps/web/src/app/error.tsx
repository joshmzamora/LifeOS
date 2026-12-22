"use client";

/**
 * Shown when a screen can't load or crashes, most often because an update removed a file an
 * open app still asks for. Reloading is always the person's choice, so it can never loop.
 */
import { useEffect, useState } from "react";
import { reloadApp } from "@/lib/pwa/reload-app";

export default function AppError({ error }: { error: unknown }) {
  const [reloading, setReloading] = useState(false);
  useEffect(() => { console.error(error); }, [error]);

  return (
    // A plain link is deliberate: only a full page load leaves the failed screen.
    /* eslint-disable @next/next/no-html-link-for-pages */
    <div className="app-error lifeos-empty" role="alert">
      <h1 className="lifeos-page-title">This screen didn’t load</h1>
      <p>LifeOS may have been updated, or the connection dropped. Your saved data is safe.</p>
      <button type="button" className="lifeos-action button-primary" disabled={reloading}
        onClick={() => { setReloading(true); void reloadApp(); }}>{reloading ? "Reloading…" : "Reload"}</button>
      {/* Reload returns to the same screen, which can't load while offline. */}
      <a className="lifeos-action" href="/?view=upcoming">Open Calendar</a>
    </div>
  );
}
