import { withAccess } from "@/lib/api/withAccess";
import {
  createSuccessResponse,
  createNotFoundResponse,
} from "@/lib/api-errors";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";

const environmentRepo = new EnvironmentRepository();

export const GET = withAccess("any", () => "session", async (_request, _ctx, access) => {
  const event = await environmentRepo.findCurrent({ environmentIds: access.accessibleEnvironmentIds });

  if (!event) {
    return createNotFoundResponse("Trade");
  }

  return createSuccessResponse(event);
});
