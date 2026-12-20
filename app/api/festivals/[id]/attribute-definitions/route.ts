import { withErrorHandling } from "@/lib/api/withErrorHandling";
import { withAuth } from "@/lib/api/withAuth";
import { isAdmin } from "@/lib/auth";
import { createSuccessResponse, createErrorResponse, createForbiddenResponse } from "@/lib/api-errors";
import { AttributeDefinitionRepository } from "@/lib/repositories/attribute-definition.repository";
import { attributeDefinitionSchema } from "@/lib/validations/attribute";

const attributeRepo = new AttributeDefinitionRepository();

export const GET = withAuth(
  withErrorHandling(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id: festivalId } = await params;
    const definitions = await attributeRepo.findByFestivalWithUsage(festivalId);
    return createSuccessResponse(definitions);
  }),
);

export const POST = withAuth(
  withErrorHandling(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    if (!(await isAdmin())) {
      return createForbiddenResponse("Only admins can create attribute definitions");
    }
    const { id: festivalId } = await params;
    const body = await request.json();
    const validation = attributeDefinitionSchema.safeParse(body);
    if (!validation.success) {
      return createErrorResponse(
        new Error(validation.error.errors[0].message),
        validation.error.errors[0].message,
        400,
      );
    }
    // ponytail: no near-duplicate name warning here yet — add when the library is observed to rot
    const attribute = await attributeRepo.create(festivalId, validation.data);
    return createSuccessResponse(attribute, 201);
  }),
);
