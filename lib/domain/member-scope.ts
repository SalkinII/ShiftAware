import { prisma } from "@/lib/db";
import { ForbiddenError, NotFoundError, roleAtLeast, type AccessContext } from "@/lib/auth/access";
import type { GrantRole } from "@/lib/auth/types";

// A member is in reach through the trades they are registered in. The global admin reaches everyone.
// Throws 404 when none of those trades is in the session's reach, and 403 when the best role the
// session holds across them is below minRole.
export async function requireMemberInReach(
  memberId: string,
  access: AccessContext,
  minRole: GrantRole | "any",
): Promise<void> {
  if (access.roleIn("global") === "global") return;

  const registrations = await prisma.environmentRegistration.findMany({
    where: { memberId },
    select: { environmentId: true },
  });
  const roles = registrations
    .map((registration) => access.roleIn({ environmentId: registration.environmentId }))
    .filter((role): role is GrantRole => role !== null);

  if (roles.length === 0) throw new NotFoundError();
  if (!roles.some((role) => roleAtLeast(role, minRole))) throw new ForbiddenError();
}
