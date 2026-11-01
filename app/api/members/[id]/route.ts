import { withAccess } from "@/lib/api/withAccess";
import { roleAtLeast } from "@/lib/auth/access";
import { requireMemberInReach } from "@/lib/domain/member-scope";
import { prisma } from "@/lib/db";
import { updateTeamMemberSchema } from "@/lib/validations/team-member";
import { createAuditLog } from "@/lib/utils/audit";
import { TeamMemberRepository } from "@/lib/repositories/team-member.repository";
import { EnvironmentRegistrationRepository } from "@/lib/repositories/environment-registration.repository";
import { AuditAction, EntityType } from "@prisma/client";
import {
  createSuccessResponse,
  createNotFoundResponse,
  createConflictResponse,
} from "@/lib/api-errors";

const memberRepo = new TeamMemberRepository();
const registrationRepo = new EnvironmentRegistrationRepository();

export const GET = withAccess("any", () => "session", async (request: Request,
  routeCtx: { params: Promise<{ id: string }> }, access) => {

  const { id } = await routeCtx.params;
  await requireMemberInReach(id, access, "member");
  const member = await memberRepo.findByIdWithRelations(id);

  // Other trades stay out of the response: only the registrations, preferences and assignments the session reaches
  const reaches = (environmentId: string | undefined) =>
    environmentId !== undefined &&
    (access.accessibleEnvironmentIds === "all" || access.accessibleEnvironmentIds.includes(environmentId));

  return createSuccessResponse({
    ...member,
    environmentRegistrations: member.environmentRegistrations.filter((r) => reaches(r.environment?.id)),
    preferences: member.preferences.filter((p) => reaches(p.shift?.environmentId)),
    assignments: member.assignments.filter((a) => reaches(a.shift?.environmentId)),
  });
});

export const PUT = withAccess("any", () => "session", async (request: Request,
  routeCtx: { params: Promise<{ id: string }> }, access) => {

  const { id: memberId } = await routeCtx.params;
  await requireMemberInReach(memberId, access, "member");
  const body = await request.json();
  const validated = updateTeamMemberSchema.parse({ ...body, id: memberId });

  const existing = await memberRepo.findExistingById(memberId);

  if (!existing) {
    return createNotFoundResponse("Team member");
  }

  // Check alias uniqueness if changing alias
  if (validated.alias && validated.alias !== existing.alias) {
    const aliasExists = await memberRepo.findByAlias(validated.alias);
    if (aliasExists) {
      return createConflictResponse("Alias already exists");
    }
  }

  const { id, ...updateData } = validated;
  const before = { ...existing };
  const member = await memberRepo.update(id, updateData);

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: EntityType.TEAM_MEMBER,
    entityId: member.id,
    before,
    after: member,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse(member);
});

// The global admin deactivates the profile. A trade admin only removes it from the trades they administer.
export const DELETE = withAccess("any", () => "session", async (request: Request,
  routeCtx: { params: Promise<{ id: string }> }, access) => {

  const { id } = await routeCtx.params;

  if (access.roleIn("global") !== "global") {
    await requireMemberInReach(id, access, "envAdmin");
    const registrations = await prisma.environmentRegistration.findMany({
      where: { memberId: id },
      select: { environmentId: true },
    });
    const administered = registrations
      .map((registration) => registration.environmentId)
      .filter((environmentId) => {
        const role = access.roleIn({ environmentId });
        return role !== null && roleAtLeast(role, "envAdmin");
      });
    for (const environmentId of administered) {
      await registrationRepo.deleteRegistrationWithCleanup(environmentId, id);
    }
    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: EntityType.TEAM_MEMBER,
      entityId: id,
      before: { memberId: id, environmentIds: administered },
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });
    return createSuccessResponse({ unregistered: administered.length });
  }

  const member = await memberRepo.findById(id);

  // Soft delete by setting isActive to false
  const deleted = await memberRepo.deactivate(id);

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: EntityType.TEAM_MEMBER,
    entityId: member.id,
    before: member,
    after: deleted,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse(deleted);
});
