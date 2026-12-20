import { withErrorHandling } from "@/lib/api/withErrorHandling";
import { withAuth } from "@/lib/api/withAuth";
import { isAdmin } from "@/lib/auth";
import { z } from "zod";
import { createSuccessResponse, createErrorResponse, createForbiddenResponse } from "@/lib/api-errors";
import { prisma } from "@/lib/db";

const setRequirementSchema = z.object({
  definitionId: z.string(),
  required: z.boolean(),
});

export const GET = withAuth(
  withErrorHandling(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id: environmentId } = await params;
    const requirements = await prisma.environmentAttributeRequirement.findMany({
      where: { environmentId },
      include: { definition: true },
    });
    return createSuccessResponse(requirements);
  }),
);

export const POST = withAuth(
  withErrorHandling(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    if (!(await isAdmin())) {
      return createForbiddenResponse("Only admins can set environment attribute requirements");
    }
    const { id: environmentId } = await params;
    const body = await request.json();
    const validation = setRequirementSchema.safeParse(body);
    if (!validation.success) {
      return createErrorResponse(new Error(validation.error.errors[0].message), validation.error.errors[0].message, 400);
    }
    const { definitionId, required } = validation.data;
    const requirement = await prisma.environmentAttributeRequirement.upsert({
      where: { environmentId_definitionId: { environmentId, definitionId } },
      update: { required },
      create: { environmentId, definitionId, required },
    });
    return createSuccessResponse(requirement, 201);
  }),
);

export const DELETE = withAuth(
  withErrorHandling(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    if (!(await isAdmin())) {
      return createForbiddenResponse("Only admins can remove environment attribute requirements");
    }
    const { id: environmentId } = await params;
    const { definitionId } = await request.json();
    await prisma.environmentAttributeRequirement.delete({
      where: { environmentId_definitionId: { environmentId, definitionId } },
    });
    return createSuccessResponse({ removed: true });
  }),
);
