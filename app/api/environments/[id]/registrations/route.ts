import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
import { prisma } from "@/lib/db";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
// app/api/environments/[id]/registrations/route.ts
import {
  createErrorResponse,
  createForbiddenResponse,
  createSuccessResponse,
} from "@/lib/api-errors";
import { createRegistrationSchema } from "@/lib/validations/event-registration";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { EnvironmentRegistrationRepository } from "@/lib/repositories/environment-registration.repository";
const environmentRepo = new EnvironmentRepository();
const registrationRepo = new EnvironmentRegistrationRepository();

export const GET = withAccess("member", byEnvironmentPath, async (request: Request,
  { params }: { params: Promise<{ id: string }> }) => {

  const { id: environmentId } = await params;

  await environmentRepo.findById(environmentId);

  const registrations = await registrationRepo.listRegistrations(environmentId);

  return createSuccessResponse(registrations);
});

export const POST = withAccess("member", byEnvironmentPath, async (request: Request,
  { params }: { params: Promise<{ id: string }> }, access) => {

  const { id: environmentId } = await params;

  // Verify event exists
  await environmentRepo.findById(environmentId);

  const body = await request.json();
  const validated = createRegistrationSchema.parse(body);

  // A member grant registers only a profile that has no registration yet; a trade admin registers anyone
  if (access.roleIn({ environmentId }) === "member") {
    const registrationCount = await prisma.environmentRegistration.count({
      where: { memberId: validated.memberId },
    });
    if (registrationCount > 0) {
      return createForbiddenResponse("Only a profile without a trade can be registered by a member");
    }
  }

  // Check not already registered
  const existing = await registrationRepo.findRegistration(
    environmentId,
    validated.memberId,
  );
  if (existing) {
    return createErrorResponse(
      null,
      "Member already registered for this trade",
      409,
    );
  }

  const registration = await registrationRepo.createRegistration(
    environmentId,
    validated.memberId,
    validated.status,
  );

  try {
    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: EntityType.TEAM_MEMBER,
      entityId: registration.id,
      after: {
        environmentId,
        memberId: validated.memberId,
        status: validated.status,
      },
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });
  } catch (auditError) {
    console.error("Audit log failed:", auditError);
  }

  return createSuccessResponse(registration, 201);
});
