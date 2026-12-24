import { z } from "zod";
import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
import {
  createNotFoundResponse,
  createSuccessResponse,
} from "@/lib/api-errors";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { EnvironmentMetadataRepository } from "@/lib/repositories/environment-metadata.repository";
import { AttributeDefinitionRepository } from "@/lib/repositories/attribute-definition.repository";

const environmentRepo = new EnvironmentRepository();
const metadataRepo = new EnvironmentMetadataRepository();
const definitionRepo = new AttributeDefinitionRepository();

const setRequirementSchema = z.object({
  definitionId: z.string(),
  required: z.boolean(),
});

const removeRequirementSchema = z.object({
  definitionId: z.string(),
});

export const GET = withAccess("member", byEnvironmentPath, async (
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: environmentId } = await params;

  const requirements = await metadataRepo.listAttributeRequirements(environmentId);

  return createSuccessResponse(requirements);
});

export const POST = withAccess("envAdmin", byEnvironmentPath, async (
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: environmentId } = await params;
  const environment = await environmentRepo.findById(environmentId);

  const { definitionId, required } = setRequirementSchema.parse(await request.json());

  // A requirement may only link a question from this environment's own festival
  const definition = await definitionRepo.findByIdInFestival(environment.festivalId, definitionId);
  if (!definition) return createNotFoundResponse("Attribute");

  const requirement = await metadataRepo.setAttributeRequirement(environmentId, definitionId, required);

  return createSuccessResponse(requirement, 201);
});

export const DELETE = withAccess("envAdmin", byEnvironmentPath, async (
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: environmentId } = await params;
  const environment = await environmentRepo.findById(environmentId);
  const { definitionId } = removeRequirementSchema.parse(await request.json());

  // A requirement may only unlink a question from this environment's own festival
  const definition = await definitionRepo.findByIdInFestival(environment.festivalId, definitionId);
  if (!definition) return createNotFoundResponse("Attribute");

  await metadataRepo.removeAttributeRequirement(environmentId, definitionId);

  return createSuccessResponse({ removed: true });
});
