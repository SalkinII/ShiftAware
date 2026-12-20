import { withErrorHandling } from "@/lib/api/withErrorHandling";
import { withAuth } from "@/lib/api/withAuth";
import {
  createSuccessResponse,
  createNotFoundResponse,
} from "@/lib/api-errors";
import { prisma } from "@/lib/db";
import { createAttributeSchema } from "@/lib/validations/member-attribute";
import { TeamMemberRepository } from "@/lib/repositories/team-member.repository";
import { AttributeDefinitionRepository } from "@/lib/repositories/attribute-definition.repository";

const memberRepo = new TeamMemberRepository();
const attributeRepo = new AttributeDefinitionRepository();

export const GET = withAuth(withErrorHandling(async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {
  const { id: memberId } = await params;
  const { searchParams } = new URL(request.url);
  const environmentId = searchParams.get("environmentId") || undefined;

  const attributes = await memberRepo.getAttributes(memberId, environmentId);

  return createSuccessResponse(attributes);
}));

export const POST = withAuth(withErrorHandling(async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {
  const { id: memberId } = await params;

  await memberRepo.findById(memberId);

  const body = await request.json();
  const validated = createAttributeSchema.parse(body);

  // Resolve the environment to get its festivalId
  const environment = await prisma.environment.findUnique({
    where: { id: validated.environmentId },
    select: { festivalId: true },
  });

  if (!environment) {
    return createNotFoundResponse(`Environment '${validated.environmentId}' not found`);
  }

  // Find attribute definition at festival scope
  const definition = await attributeRepo.findByName(environment.festivalId, validated.key);

  if (!definition) {
    return createNotFoundResponse(
      `Attribute definition '${validated.key}' not found for this festival`,
    );
  }

  const attribute = await memberRepo.upsertAttribute(
    memberId,
    definition.id,
    JSON.stringify(validated.value),
  );

  return createSuccessResponse(attribute, 201);
}));
