import { clearSession } from "@/lib/auth/session";

export async function destroySession(): Promise<void> {
  await clearSession();
}
