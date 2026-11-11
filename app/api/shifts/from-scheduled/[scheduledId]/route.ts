import { withAccess } from "@/lib/api/withAccess";
import { byScheduledShiftPath } from "@/lib/domain/route-scopes";
import { prisma } from "@/lib/db";
import { publicEnvironment } from "@/lib/repositories/public-environment";
import {
  createSuccessResponse,
  createNotFoundResponse,
} from "@/lib/api-errors";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import { setHours, setMinutes, addMinutes } from "date-fns";

export const POST = withAccess("envAdmin", byScheduledShiftPath, async (request: Request,
  { params }: { params: Promise<{ scheduledId: string }> },) => {
  const { scheduledId } = await params;

  // Get scheduled shift with template
  const scheduledShift = await prisma.scheduledShift.findUnique({
    where: { id: scheduledId },
    include: {
      template: {
        include: {
          requiredRoles: true,
        },
      },
      environment: { select: publicEnvironment },
    },
  });

  if (!scheduledShift) {
    return createNotFoundResponse("Scheduled shift");
  }

  if (scheduledShift.shiftId) {
    // Already converted
    const existingShift = await prisma.shift.findUnique({
      where: { id: scheduledShift.shiftId },
      include: { requiredRoles: true },
    });
    return createSuccessResponse(existingShift);
  }

  // Calculate startTime and endTime from template + date
  const date = scheduledShift.date;
  const [hours, minutes] = scheduledShift.template.startTime
    .split(":")
    .map(Number);
  const startTime = setMinutes(setHours(date, hours), minutes);
  const endTime = addMinutes(
    startTime,
    scheduledShift.template.durationMinutes,
  );

  // Create actual shift
  const shift = await prisma.shift.create({
    data: {
      environmentId: scheduledShift.environmentId,
      templateId: scheduledShift.template.id,
      startTime,
      endTime,
      durationMinutes: scheduledShift.template.durationMinutes,
      priority: scheduledShift.template.priority,
      desirabilityScore: scheduledShift.template.desirabilityScore,
      capacity: scheduledShift.template.capacity,
      requiredRoles: {
        create: scheduledShift.template.requiredRoles.map((tr) => ({
          role: tr.role,
          count: tr.count,
        })),
      },
    },
    include: {
      requiredRoles: true,
      environment: { select: publicEnvironment },
    },
  });

  // Link scheduled shift to created shift
  await prisma.scheduledShift.update({
    where: { id: scheduledId },
    data: { shiftId: shift.id },
  });

  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: EntityType.SHIFT,
    entityId: shift.id,
    after: shift,
    reason: `Created from template: ${scheduledShift.template.name}`,
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse(shift, 201);
});
