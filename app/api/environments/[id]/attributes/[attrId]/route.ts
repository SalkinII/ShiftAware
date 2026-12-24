import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
import {
  createNotFoundResponse,
  createSuccessResponse,
} from "@/lib/api-errors";
import { attributeDefinitionSchema } from "@/lib/validations/attribute";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { EnvironmentMetadataRepository } from "@/lib/repositories/environment-metadata.repository";
import { AttributeDefinitionRepository } from "@/lib/repositories/attribute-definition.repository";
const environmentRepo = new EnvironmentRepository();
const metadataRepo = new EnvironmentMetadataRepository();
const definitionRepo = new AttributeDefinitionRepository();

export const PUT = withAccess("festivalAdmin", byEnvironmentPath, async (request: Request,
  { params }: { params: Promise<{ id: string; attrId: string }> }) => {

  const { id: environmentId, attrId } = await params;

  const environment = await environmentRepo.findById(environmentId);

  const body = await request.json();
  const validated = attributeDefinitionSchema.partial().parse(body);
  const { required, ...definitionData } = validated;

  const definition = await definitionRepo.findByIdInFestival(environment.festivalId, attrId);
  if (!definition) return createNotFoundResponse("Attribute");

  const updated = Object.keys(definitionData).length > 0
    ? await definitionRepo.update(attrId, definitionData)
    : definition;

  if (required !== undefined) {
    await metadataRepo.setAttributeRequirement(environmentId, attrId, required);
  }

  return createSuccessResponse(updated);
});

export const DELETE = withAccess("festivalAdmin", byEnvironmentPath, async (request: Request,
  { params }: { params: Promise<{ id: string; attrId: string }> }) => {

  const { id: environmentId, attrId } = await params;

  const environment = await environmentRepo.findById(environmentId);
  const definition = await definitionRepo.findByIdInFestival(environment.festivalId, attrId);
  if (!definition) return createNotFoundResponse("Attribute");

  await metadataRepo.removeAttributeRequirement(environmentId, attrId);

  return createSuccessResponse({ deleted: true });
});
