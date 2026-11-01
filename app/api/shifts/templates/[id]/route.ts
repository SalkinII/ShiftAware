import { withAccess } from "@/lib/api/withAccess";
import { ForbiddenError, NotFoundError, roleAtLeast, type AccessContext } from "@/lib/auth/access";
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { shiftTemplateSchema } from "@/lib/validations/template";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import { ShiftTemplateRepository } from "@/lib/repositories/shift-template.repository";

const templateRepo = new ShiftTemplateRepository();

// A festival template is judged by its festival (members of its trades read it; the festival admin changes it);
// a global template is read by any session and changed by the global admin.
function requireTemplateRole(
  access: AccessContext,
  template: { festivalId: string | null },
  write: boolean,
): void {
  if (template.festivalId) {
    const role = access.roleIn({ festivalId: template.festivalId });
    if (!role) throw new NotFoundError();
    if (write && !roleAtLeast(role, "festivalAdmin")) throw new ForbiddenError();
    return;
  }
  if (write && access.roleIn("global") !== "global") throw new ForbiddenError();
}

export const GET = withAccess("any", () => "session", async (request: Request,
  { params }: { params: Promise<{ id: string }> }, access) => {
  const { id } = await params;
  const template = await templateRepo.findById(id);
  requireTemplateRole(access, template, false);

  return createSuccessResponse(template);
});

export const PUT = withAccess("any", () => "session", async (request: Request,
  { params }: { params: Promise<{ id: string }> }, access) => {
  const { id } = await params;

  // Get existing template for audit, and check the role before the body is read
  const existing = await templateRepo.findById(id);
  requireTemplateRole(access, existing, true);

  const body = await request.json();
  const validated = shiftTemplateSchema.parse(body);

  const { requiredRoles, ...templateData } = validated;

  // Update template and roles
  const template = await templateRepo.updateWithRoles(
    id,
    templateData,
    requiredRoles,
  );

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: EntityType.CONFIG,
    entityId: template.id,
    before: existing,
    after: template,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse(template);
});

export const DELETE = withAccess("any", () => "session", async (request: Request,
  { params }: { params: Promise<{ id: string }> }, access) => {
  const { id } = await params;

  const existing = await templateRepo.findById(id);
  requireTemplateRole(access, existing, true);

  await templateRepo.delete(id);

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: EntityType.CONFIG,
    entityId: id,
    before: existing,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse({ id }, 200);
});
