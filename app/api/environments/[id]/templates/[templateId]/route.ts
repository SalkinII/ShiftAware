import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
// app/api/environments/[id]/templates/[templateId]/route.ts
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { EnvironmentMetadataRepository } from "@/lib/repositories/environment-metadata.repository";
const metadataRepo = new EnvironmentMetadataRepository();

export const DELETE = withAccess("envAdmin", byEnvironmentPath, async (request: Request,
  { params }: { params: Promise<{ id: string; templateId: string }> },) => {

  const { id: environmentId, templateId } = await params;

  await metadataRepo.deleteEventTemplate(environmentId, templateId);

  return createSuccessResponse({ deleted: true });
});
