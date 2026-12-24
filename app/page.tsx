import { redirect } from "next/navigation";
import { readSession } from "@/lib/auth/session";
import { landingPath } from "@/lib/auth/landing";

export default async function RootPage() {
  const session = await readSession();
  redirect(session ? landingPath(session.grants) : "/login");
}
