"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function SignInView() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signIn() {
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
      <p>Sign in to open your schedule on any device.</p>
      <button className="sidebar-add" type="button" disabled={pending} onClick={() => void signIn()}>
        {pending ? "Opening Google…" : "Continue with Google"}
      </button>
      {error && <div className="error-banner" role="alert">{error}</div>}
    </main>
  );
}
