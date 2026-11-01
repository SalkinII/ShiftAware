import { cookies } from "next/headers";
import { signValue, verifyValue } from "@/lib/crypto";
import type { Grant } from "@/lib/auth/types";

export type { Grant, GrantRole } from "@/lib/auth/types";

const SESSION_COOKIE_NAME = "session";

export type Session = { grants: Grant[]; exp: number };

function sessionTtlMs(): number {
  return Number(process.env.SESSION_TIMEOUT_MINUTES ?? "60") * 60 * 1000;
}

// Verifies the signature and the expiry only, so middleware can use it without next/headers.
export async function parseSession(value: string | undefined): Promise<Session | null> {
  if (!value) return null;
  const payload = await verifyValue(value);
  if (payload === null) return null;
  const session = JSON.parse(payload) as Session;
  if (!Array.isArray(session.grants) || session.exp <= Date.now()) return null;
  return session;
}

export async function readSession(): Promise<Session | null> {
  const cookieStore = await cookies();
  return parseSession(cookieStore.get(SESSION_COOKIE_NAME)?.value);
}

export async function writeSession(grants: Grant[]): Promise<void> {
  const cookieStore = await cookies();
  const ttlMs = sessionTtlMs();
  const exp = Date.now() + ttlMs;

  cookieStore.set(SESSION_COOKIE_NAME, await signValue(JSON.stringify({ grants, exp })), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: Math.floor(ttlMs / 1000),
    expires: new Date(exp),
    path: "/",
  });
}

// Replaces a grant with the same role and scope; otherwise appends it.
export function addGrant(existing: Grant[], grant: Grant): Grant[] {
  const isSameScope = (candidate: Grant) =>
    candidate.role === grant.role && candidate.scopeId === grant.scopeId;
  return existing.some(isSameScope)
    ? existing.map((candidate) => (isSameScope(candidate) ? grant : candidate))
    : [...existing, grant];
}

export async function clearSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}
