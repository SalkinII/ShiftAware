import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
import { NextRequest } from "next/server";
import { createAuditLog } from "@/lib/utils/audit";
import { AuditAction, EntityType } from "@prisma/client";
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { z } from "zod";
import { eventConfigSchema } from "@/lib/validations/event-config";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { resolveShiftLimits } from "@/lib/domain/shift-limits";
import { EnvironmentConfigRepository } from "@/lib/repositories/environment-config.repository";
import { weightsToStore } from "@/lib/algorithm/weights";
import { assertEventStatusAllows } from "@/lib/domain/event-status";
const environmentRepo = new EnvironmentRepository();
const configRepo = new EnvironmentConfigRepository();

export const GET = withAccess("member", byEnvironmentPath, async (request: NextRequest,
  { params }: { params: Promise<{ id: string }> },) => {
  const { id } = await params;

  const config = await configRepo.getConfig(id);

  if (!config) {
    // Return default config structure if none exists
    const event = await environmentRepo.findById(id);

    return createSuccessResponse({
      event,
      config: null,
      defaults: {
        minShiftsPerPerson: resolveShiftLimits(null).minShifts,
        algorithmWeights: weightsToStore(undefined),
        balanceThresholds: {},
      },
    });
  }

  return createSuccessResponse(config);
});

export const PUT = withAccess("envAdmin", byEnvironmentPath, async (request: NextRequest,
  { params }: { params: Promise<{ id: string }> },) => {
  const { id } = await params;
  await assertEventStatusAllows(id, "CONFIG_MUTATE");
  const body = await request.json();
  const validated = eventConfigSchema.parse(body);

  const config = await configRepo.upsertConfig(id, {
    minShiftsPerPerson: validated.minShiftsPerPerson,
    algorithmWeights: weightsToStore(validated.algorithmWeights),
    balanceThresholds: validated.balanceThresholds || {},
    allocationRules: validated.allocationRules,
  });

  try {
    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: EntityType.CONFIG,
      entityId: id,
      after: validated,
      ipAddress: request.headers.get("x-forwarded-for") || undefined,
    });
  } catch (auditError) {
    console.error("Audit log failed:", auditError);
  }

  return createSuccessResponse(config);
});
