/**
 * Client-side auth summary. The session cookie is httpOnly, so the browser asks the server.
 */
import { useEffect, useState } from "react";

export type AuthSummary = {
  authenticated: boolean;
  roles: string[];
  accessibleEnvironmentIds: string[] | "all";
  festivalAdminIds: string[];
  tradeAdminIds: string[];
  isAdmin: boolean;
};

const SIGNED_OUT: AuthSummary = {
  authenticated: false,
  roles: [],
  accessibleEnvironmentIds: [],
  festivalAdminIds: [],
  tradeAdminIds: [],
  isAdmin: false,
};

/** Asks /api/auth/check. A failed request counts as signed out. */
export async function fetchAuthSummary(): Promise<AuthSummary> {
  try {
    const res = await fetch("/api/auth/check", { cache: "no-store" });
    return (await res.json()) as AuthSummary;
  } catch {
    return SIGNED_OUT;
  }
}

/** The session summary, loaded on mount. `loading` is true until the first answer. */
export function useAuthSummary(): AuthSummary & { loading: boolean } {
  const [summary, setSummary] = useState<AuthSummary>(SIGNED_OUT);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchAuthSummary().then((result) => {
      if (!active) return;
      setSummary(result);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  return { ...summary, loading };
}
