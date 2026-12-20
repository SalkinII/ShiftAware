import { withErrorHandling } from "@/lib/api/withErrorHandling";
import { withAuth } from "@/lib/api/withAuth";
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { shiftTemplateSchema } from "@/lib/validations/template";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import { ShiftTemplateRepository } from "@/lib/repositories/shift-template.repository";

const templateRepo = new ShiftTemplateRepository();

export const GET = withAuth(withErrorHandling(async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const festivalId = searchParams.get("festivalId") || undefined;

  const templates = festivalId
    ? await templateRepo.findForFestival(festivalId)
    : await templateRepo.findGlobal();

  return createSuccessResponse(templates);
}));

export const POST = withAuth(withErrorHandling(async (request: Request) => {
  const body = await request.json();
  const validated = shiftTemplateSchema.parse(body);

  const { requiredRoles, festivalId, ...templateData } = validated;

  const template = await templateRepo.create({
    ...templateData,
    ...(festivalId ? { festival: { connect: { id: festivalId } } } : {}),
    requiredRoles: {
      create: requiredRoles,
    },
  });

  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: EntityType.CONFIG,
    entityId: template.id,
    after: template,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse(template, 201);
}));
