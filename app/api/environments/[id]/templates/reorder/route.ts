import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
import {
  createSuccessResponse,
} from "@/lib/api-errors";
import { reorderTemplatesSchema } from "@/lib/validations/event-template";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { EnvironmentMetadataRepository } from "@/lib/repositories/environment-metadata.repository";
const environmentRepo = new EnvironmentRepository();
const metadataRepo = new EnvironmentMetadataRepository();

export const PATCH = withAccess("envAdmin", byEnvironmentPath, async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {

  const { id: environmentId } = await params;

  await environmentRepo.findById(environmentId);

  const body = await request.json();
  const validated = reorderTemplatesSchema.parse(body);

  await metadataRepo.reorderEventTemplates(environmentId, validated.order);

  return createSuccessResponse({ success: true });
});
