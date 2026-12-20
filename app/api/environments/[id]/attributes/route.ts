import { withErrorHandling } from "@/lib/api/withErrorHandling";
import { withAuth } from "@/lib/api/withAuth";
import { isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  createErrorResponse,
  createSuccessResponse,
  createForbiddenResponse,
} from "@/lib/api-errors";
import { attributeDefinitionSchema } from "@/lib/validations/attribute";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { AttributeDefinitionRepository } from "@/lib/repositories/attribute-definition.repository";

const environmentRepo = new EnvironmentRepository();
const attributeRepo = new AttributeDefinitionRepository();

export const GET = withAuth(withErrorHandling(async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {
  const { id: environmentId } = await params;

  const environment = await environmentRepo.findById(environmentId);
  const attributes = await attributeRepo.findByFestival(environment.festivalId);

  return createSuccessResponse(attributes);
}));

export const POST = withAuth(withErrorHandling(async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {
  const admin = await isAdmin();
  if (!admin) return createForbiddenResponse("Admin access required");

  const { id: environmentId } = await params;

  const environment = await environmentRepo.findById(environmentId);

  const body = await request.json();
  const validated = attributeDefinitionSchema.parse(body);

  const existing = await attributeRepo.findByFestival(environment.festivalId);
  if (existing.some((attr) => attr.name === validated.name)) {
    return createErrorResponse(
      new Error(`Attribute "${validated.name}" already exists for this festival`),
      `Attribute "${validated.name}" already exists for this festival`,
      409,
    );
  }

  const attribute = await attributeRepo.create(environment.festivalId, validated);

  return createSuccessResponse(attribute, 201);
}));
