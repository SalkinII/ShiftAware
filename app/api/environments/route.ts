import { withErrorHandling } from "@/lib/api/withErrorHandling";
import { withAuth } from "@/lib/api/withAuth";
import { isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  createErrorResponse,
  createSuccessResponse,
  createForbiddenResponse,
} from "@/lib/api-errors";
import { createEnvironmentSchema } from "@/lib/validations/environment";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";

export const GET = withAuth(withErrorHandling(async () => {
  const environmentRepo = new EnvironmentRepository();
  const environments = await environmentRepo.findAllWithStats();

  return createSuccessResponse(environments);
}));

export const POST = withAuth(withErrorHandling(async (request: Request) => {
  const admin = await isAdmin();
  if (!admin) {
    return createForbiddenResponse("Only admins can create environments");
  }

  const body = await request.json();
  const validation = createEnvironmentSchema.safeParse(body);

  if (!validation.success) {
    return createErrorResponse(
      new Error(validation.error.errors[0].message),
      validation.error.errors[0].message,
      400,
    );
  }

  const { name, festivalId, startDate, endDate } = validation.data;

  const environmentRepo = new EnvironmentRepository();

  const environment = await environmentRepo.createWithConfig(
    {
      name,
      festival: { connect: { id: festivalId } },
      startDate: new Date(startDate),
      endDate: new Date(endDate),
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

  await prisma.auditLog.create({
    data: {
      action: "CREATE",
      entityType: "ENVIRONMENT",
      entityId: environment.id,
      after: { name, festivalId, startDate, endDate },
    },
  });

  const fullEnvironment = await prisma.environment.findUnique({
    where: { id: environment.id },
    include: {
      config: true,
      festival: true,
      _count: { select: { shifts: true } },
    },
  });

  return createSuccessResponse(fullEnvironment, 201);
}));
