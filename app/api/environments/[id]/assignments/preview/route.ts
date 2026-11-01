import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
import { createSuccessResponse } from "@/lib/api-errors";
import { runAllocation } from "@/lib/domain/allocation";

export const POST = withAccess("envAdmin", byEnvironmentPath, async (
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: environmentId } = await params;
  const result = await runAllocation(environmentId, true);
  return createSuccessResponse(result);
});
