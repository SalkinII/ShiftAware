import { withAccess, byFestivalPath } from "@/lib/api/withAccess";
import { createSuccessResponse } from "@/lib/api-errors";
import { AttributeDefinitionRepository } from "@/lib/repositories/attribute-definition.repository";

const definitionRepo = new AttributeDefinitionRepository();

// The question library of a festival, for members of its trades. Creating a question goes through
// environments/[id]/attributes; there is no festival-level create route.
export const GET = withAccess("member", byFestivalPath, async (
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: festivalId } = await params;

  const definitions = await definitionRepo.findByFestivalWithUsage(festivalId);

  return createSuccessResponse(definitions);
});
