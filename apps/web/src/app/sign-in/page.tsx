"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export default function SignInPage() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signIn() {
    setPending(true);
    setError(null);
    const result = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
    if (result.error) {
      setError(result.error.message ?? "Sign-in could not be started.");
      setPending(false);
    }
  }

  return (
    <main className="app-loading">
      <span className="brand-mark" aria-hidden="true">L</span>
      <h1>LifeOS</h1>
      <p>Sign in to open your private LifeOS workspace.</p>
      <button className="sidebar-add" type="button" onClick={() => void signIn()} disabled={pending}>
        {pending ? "Opening Google…" : "Continue with Google"}
      </button>
      {error && <div className="error-banner" role="alert">{error}</div>}
    </main>
  );
}
