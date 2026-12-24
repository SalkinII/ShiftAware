import { withAccess } from "@/lib/api/withAccess";
import { BadRequestError, NotFoundError } from "@/lib/auth/access";
import { requireMemberInReach } from "@/lib/domain/member-scope";
// app/api/members/[id]/attributes/route.ts
import {
  createSuccessResponse,
  createNotFoundResponse,
} from "@/lib/api-errors";
import { createAttributeSchema } from "@/lib/validations/member-attribute";
import { normalizeTimeConstraintInput } from "@/lib/utils/attribute-value";
import { TeamMemberRepository } from "@/lib/repositories/team-member.repository";

const memberRepo = new TeamMemberRepository();

export const GET = withAccess("any", () => "session", async (request: Request,
  routeCtx: { params: Promise<{ id: string }> }, access) => {

  const { id: memberId } = await routeCtx.params;
  await requireMemberInReach(memberId, access, "member");
  // A member's answers are listed for one trade: the questions that trade requires
  const { searchParams } = new URL(request.url);
  const environmentId = searchParams.get("environmentId");
  if (!environmentId) throw new BadRequestError("environmentId is required");
  if (access.roleIn({ environmentId }) === null) throw new NotFoundError();

  const attributes = await memberRepo.getAttributes(memberId, environmentId);

  return createSuccessResponse(attributes);
});

export const POST = withAccess("any", () => "session", async (request: Request,
  routeCtx: { params: Promise<{ id: string }> }, access) => {

  const { id: memberId } = await routeCtx.params;
  await requireMemberInReach(memberId, access, "member");

  await memberRepo.findById(memberId);

  const body = await request.json();
  const validated = createAttributeSchema.parse(body);

  // Answers are only taken for questions of a trade the session can reach
  if (access.roleIn({ environmentId: validated.environmentId }) === null) throw new NotFoundError();

  // Find attribute definition
  const definition = await memberRepo.findAttributeDefinition(
    validated.environmentId,
    validated.key,
  );

  if (!definition) {
    return createNotFoundResponse(
      `Attribute definition '${validated.key}' not found for this trade`,
    );
  }

  // Upsert attribute value; TIME_CONSTRAINT arrives as an object or JSON string
  const storedValue =
    definition.type === "TIME_CONSTRAINT"
      ? normalizeTimeConstraintInput(validated.value)
      : validated.value;
  const attribute = await memberRepo.upsertAttribute(
    memberId,
    definition.id,
    JSON.stringify(storedValue),
  );

  return createSuccessResponse(attribute, 201);
});
