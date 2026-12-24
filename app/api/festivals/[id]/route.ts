import { withAccess } from "@/lib/api/withAccess";
import { assertPasswordAvailable, hashPassword } from "@/lib/auth/passwords";
import { refreshOwnGrant } from "@/lib/auth/refresh-grant";
import { createAuditLog } from "@/lib/utils/audit";
import {
  createErrorResponse,
  createNotFoundResponse,
  createSuccessResponse,
} from "@/lib/api-errors";
import { updateFestivalSchema } from "@/lib/validations/festival";
import { assertNoStrandedTrades } from "@/lib/domain/trade-dates";
import { FestivalRepository } from "@/lib/repositories/festival.repository";

export const PUT = withAccess(
  "festivalAdmin",
  async (_request, ctx) => ({ festivalId: (await ctx.params).id }),
  async (request: Request, routeCtx: { params: Promise<{ id: string }> }) => {
    const { id } = await routeCtx.params;

    const festivalRepo = new FestivalRepository();
    const before = await festivalRepo.findById(id);
    if (!before) return createNotFoundResponse("Festival");

    const body = await request.json();
    const validation = updateFestivalSchema.safeParse(body);

    if (!validation.success) {
      return createErrorResponse(
        new Error(validation.error.errors[0].message),
        validation.error.errors[0].message,
        400,
      );
    }

    const { name, startDate, endDate, adminPassword } = validation.data;
    const data: Parameters<FestivalRepository["update"]>[1] = {
      ...(name !== undefined && { name }),
      ...(startDate !== undefined && { startDate: new Date(startDate) }),
      ...(endDate !== undefined && { endDate: new Date(endDate) }),
    };

    // A date change must not leave a trade outside the new dates; checked before anything is written
    if (data.startDate || data.endDate) {
      await assertNoStrandedTrades(id, {
        startDate: data.startDate instanceof Date ? data.startDate : before.startDate,
        endDate: data.endDate instanceof Date ? data.endDate : before.endDate,
      });
    }

    if (adminPassword !== undefined) {
      if (adminPassword === null) {
        data.adminPasswordHash = null;
      } else {
        await assertPasswordAvailable(adminPassword, { festivalId: id });
        data.adminPasswordHash = hashPassword(adminPassword);
      }
      data.adminPwVersion = { increment: 1 };
    }

    const { record: after, adminPwVersion } = await festivalRepo.update(id, data);

    // Whoever may reach this route may set the password; keep their own grant valid
    if (adminPassword !== undefined) await refreshOwnGrant({ festivalId: id }, adminPwVersion);

    await createAuditLog({
      action: "UPDATE",
      entityType: "FESTIVAL",
      entityId: id,
      before,
      after,
    });

    return createSuccessResponse(after);
  },
);
