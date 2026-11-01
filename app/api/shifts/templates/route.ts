import { withAccess } from "@/lib/api/withAccess";
import { BadRequestError, NotFoundError, roleAtLeast } from "@/lib/auth/access";
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { shiftTemplateCreateSchema } from "@/lib/validations/template";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import { ShiftTemplateRepository } from "@/lib/repositories/shift-template.repository";

const templateRepo = new ShiftTemplateRepository();

// A trade's templates need a role in that trade, a festival's library a role in that festival.
export const GET = withAccess("any", () => "session", async (request: Request, _ctx, access) => {
  const { searchParams } = new URL(request.url);
  const environmentId = searchParams.get("environmentId") || undefined;
  const includeGlobal = searchParams.get("includeGlobal") !== "false";
  const festivalId = searchParams.get("festivalId");

  if (!environmentId && !festivalId) throw new BadRequestError("environmentId or festivalId is required");
  if (environmentId && access.roleIn({ environmentId }) === null) throw new NotFoundError();
  if (festivalId && access.roleIn({ festivalId }) === null) throw new NotFoundError();

  const templates = environmentId
    ? await templateRepo.findForEvent(environmentId, includeGlobal !== false)
    : await templateRepo.findGlobal(festivalId);

  return createSuccessResponse(templates);
});

// A festival library template needs the festival admin of that festival; a global one needs the global admin
export const POST = withAccess("any", () => "session", async (request: Request, _ctx, access) => {
  const body = await request.json();
  const validated = shiftTemplateCreateSchema.parse(body);

  const { requiredRoles, festivalId, ...templateData } = validated;

  const role = festivalId ? access.roleIn({ festivalId }) : access.roleIn("global");
  const required = festivalId ? "festivalAdmin" : "global";
  if (!role || !roleAtLeast(role, required)) throw new NotFoundError();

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
});
