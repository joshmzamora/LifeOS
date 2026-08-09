"use client";

import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  return (
    <button
      className="sidebar-add"
      type="button"
      onClick={() =>
        void authClient.signOut({
          fetchOptions: {
            onSuccess: () => window.location.assign("/sign-in"),
          },
        })
      }
    >
      Sign out
    </button>
  );
}
