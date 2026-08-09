"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function SignInView({ configured = true }: { configured?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signIn() {
    if (!configured) return;
    setPending(true);
    setError(null);
    const result = await authClient.signIn.social({
      provider: "google",
      callbackURL: "/",
      errorCallbackURL: "/",
    });

    if (result.error) {
      setError(result.error.message ?? "Google sign-in failed.");
      setPending(false);
    }
  }

  return (
    <main className="app-loading">
      <span className="brand-mark" aria-hidden="true">L</span>
      <h1>LifeOS</h1>
      <p>
        {configured
          ? "Sign in to open your schedule on any device."
          : "Sign-in is awaiting production authentication credentials."}
      </p>
      <button
        className="sidebar-add"
        type="button"
        disabled={pending || !configured}
        onClick={() => void signIn()}
      >
        {!configured ? "Google sign-in unavailable" : pending ? "Opening Google…" : "Continue with Google"}
      </button>
      {error && <div className="error-banner" role="alert">{error}</div>}
    </main>
  );
}
