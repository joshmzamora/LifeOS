"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();

  return (
    <button
      className="sidebar-add"
      type="button"
      onClick={() =>
        void authClient.signOut({
          fetchOptions: {
            onSuccess: () => {
              router.replace("/sign-in");
              router.refresh();
            },
          },
        })
      }
    >
      Sign out
    </button>
  );
}
