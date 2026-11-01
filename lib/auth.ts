import { clearSession, readSession } from "@/lib/auth/session";

// Interim checks for routes that still call them; remove once no route does.

export async function isAuthenticated(): Promise<boolean> {
  try {
    return (await readSession()) !== null;
  } catch {
    return false;
  }
}

// Only a global grant counts: that is what the old admin cookie meant.
export async function isAdmin(): Promise<boolean> {
  try {
    const session = await readSession();
    return session?.grants.some((grant) => grant.role === "global") ?? false;
  } catch {
    return false;
  }
}

export async function destroySession(): Promise<void> {
  await clearSession();
}
