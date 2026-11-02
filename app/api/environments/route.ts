import { withAccess } from "@/lib/api/withAccess";
import { BadRequestError } from "@/lib/auth/access";
import { prisma } from "@/lib/db";
import {
  createErrorResponse,
  createSuccessResponse,
} from "@/lib/api-errors";
import { createEnvironmentSchema } from "@/lib/validations/environment";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { assertTradeWithinFestival } from "@/lib/domain/trade-dates";
import { FestivalRepository } from "@/lib/repositories/festival.repository";

// Creating a trade needs the festival admin of the festival named in the body.
async function festivalFromBody(request: Request) {
  const body = await request.clone().json().catch(() => ({}));
  if (typeof body.festivalId !== "string") throw new BadRequestError("Festival is required");
  return { festivalId: body.festivalId };
}

export const GET = withAccess("any", () => "session", async (_request, _ctx, access) => {
  const environmentRepo = new EnvironmentRepository();
  const events = await environmentRepo.findAllWithStats({ environmentIds: access.accessibleEnvironmentIds });

  return createSuccessResponse(events);
});

export const POST = withAccess("festivalAdmin", festivalFromBody, async (request: Request) => {
  const body = await request.json();
  const validation = createEnvironmentSchema.safeParse(body);

  if (!validation.success) {
    return createErrorResponse(
      new Error(validation.error.errors[0].message),
      validation.error.errors[0].message,
      400,
    );
  }

  const { name, festivalId } = validation.data;

  const festivalRepo = new FestivalRepository();
  const festival = await festivalRepo.findById(festivalId);
  if (!festival) {
    return createErrorResponse(
      new Error("Festival not found"),
      "Festival not found",
      400,
    );
  }

  // Dates left out are the festival's own; given dates must lie inside it
  const startDate = validation.data.startDate ? new Date(validation.data.startDate) : festival.startDate;
  const endDate = validation.data.endDate ? new Date(validation.data.endDate) : festival.endDate;
  assertTradeWithinFestival({ startDate, endDate }, festival);

  const environmentRepo = new EnvironmentRepository();

  // Create event with config
  const event = await environmentRepo.createWithConfig(
    {
      name,
      festivalId,
      startDate,
      endDate,
      status: "PLANNING",
    },
    {
      minShiftsPerPerson: 2,
      algorithmWeights: {
        preferenceMatch: 0.7,
        workloadFairness: 0.3,
      },
      balanceThresholds: {
        minGenderBalance: 0.3,
        minExperienceMix: 1,
        maxConsecutiveShifts: 3,
      },
      autoAssignUnfilled: true,
    },
  );

  // Log the action
  await prisma.auditLog.create({
    data: {
      action: "CREATE",
      entityType: "ENVIRONMENT",
      entityId: event.id,
      after: { name, startDate, endDate },
    },
  });

  // The repository record carries config and the password flags, never the hashes; a new trade has no shifts yet
  return createSuccessResponse({ ...event, _count: { shifts: 0 } }, 201);
});
