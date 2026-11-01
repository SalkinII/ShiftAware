import { verifyValue } from "@/lib/crypto";
import type { Grant } from "@/lib/auth/types";

export type Session = { grants: Grant[]; exp: number };

// Verifies the signature and the expiry only. Kept free of next/headers so middleware can run it on the edge.
export async function parseSession(value: string | undefined): Promise<Session | null> {
  if (!value) return null;
  const payload = await verifyValue(value);
  if (payload === null) return null;
  const session = JSON.parse(payload) as Session;
  if (!Array.isArray(session.grants) || session.exp <= Date.now()) return null;
  return session;
}
