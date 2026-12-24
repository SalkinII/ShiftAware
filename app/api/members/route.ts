import { withAccess } from "@/lib/api/withAccess";
import { BadRequestError, ForbiddenError, NotFoundError, roleAtLeast } from "@/lib/auth/access";
import { teamMemberSchema } from "@/lib/validations/team-member";
import { createAuditLog } from "@/lib/utils/audit";
import { TeamMemberRepository } from "@/lib/repositories/team-member.repository";
import { EnvironmentRegistrationRepository } from "@/lib/repositories/environment-registration.repository";
import { AuditAction, EntityType } from "@prisma/client";
import {
  createSuccessResponse,
  createConflictResponse,
} from "@/lib/api-errors";

const memberRepo = new TeamMemberRepository();
const registrationRepo = new EnvironmentRegistrationRepository();
const POOL_SEARCH_LIMIT = 20;

// Listing the members of one trade needs a role there; listing every member needs the global grant.
export const GET = withAccess("any", () => "session", async (request: Request, _ctx, access) => {
  const { searchParams } = new URL(request.url);
  const environmentId = searchParams.get("environmentId");
  const search = searchParams.get("search");
  const pool = searchParams.get("pool");

  let members;
  if (environmentId) {
    const role = access.roleIn({ environmentId });
    if (role === null) throw new NotFoundError();
    if (pool !== null) {
      // Alias search over the whole pool, for pulling a profile into this trade.
      if (!roleAtLeast(role, "envAdmin")) throw new ForbiddenError();
      const text = pool.trim();
      if (text.length < 2) throw new BadRequestError("Search needs at least 2 characters");
      return createSuccessResponse(await memberRepo.searchPool(text, POOL_SEARCH_LIMIT));
    }
    members = await memberRepo.findForEnvironment(environmentId, { search });
  } else {
    if (access.roleIn("global") !== "global") throw new BadRequestError("environmentId is required");
    const includeInactive = searchParams.get("includeInactive") === "true";
    const where: any = includeInactive ? {} : { isActive: true };
    if (search) {
      where.alias = { contains: search, mode: "insensitive" };
    }
    members = await memberRepo.findAllWithIncludes(where, {
      attributes: { include: { definition: true } },
    });
  }

  return createSuccessResponse(members);
});

// The trade in the body receives the new profile.
async function tradeFromBody(request: Request) {
  const body = await request.clone().json().catch(() => ({}));
  if (typeof body.environmentId !== "string") throw new BadRequestError("environmentId is required");
  return { environmentId: body.environmentId };
}

export const POST = withAccess("member", tradeFromBody, async (request: Request) => {
  const { environmentId, ...memberFields } = await request.json();
  const validated = teamMemberSchema.parse(memberFields);

  // Check if alias already exists
  const existing = await memberRepo.findByAlias(validated.alias);

  if (existing) {
    return createConflictResponse("Alias already exists");
  }

  const member = await memberRepo.create(validated);
  await registrationRepo.createRegistration(environmentId, member.id, "REGISTERED");

  await createAuditLog({
    action: AuditAction.CREATE,
    entityType: EntityType.TEAM_MEMBER,
    entityId: member.id,
    after: { ...validated, environmentId },
    ipAddress: request.headers.get("x-forwarded-for") || undefined,
  });

  return createSuccessResponse(member, 201);
});
