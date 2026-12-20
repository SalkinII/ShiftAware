import { withErrorHandling } from "@/lib/api/withErrorHandling";
import { withAuth } from "@/lib/api/withAuth";
import { markerSchema } from "@/lib/validations/marker";
import { createSuccessResponse } from "@/lib/api-errors";
import { MarkerRepository } from "@/lib/repositories/marker.repository";
import { assertEnvironmentStatusAllows } from "@/lib/domain/environment-status";

const markerRepo = new MarkerRepository();

export const GET = withAuth(withErrorHandling(async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const environmentId = searchParams.get("environmentId");
  if (!environmentId) return createSuccessResponse([]);
  const markers = await markerRepo.findByEvent(environmentId);
  return createSuccessResponse(markers);
}));

export const POST = withAuth(withErrorHandling(async (request: Request) => {
  const body = await request.json();
  const validated = markerSchema.parse(body);

  await assertEnvironmentStatusAllows(validated.environmentId, "SHIFT_MUTATE");

  const marker = await markerRepo.create({
    environmentId: validated.environmentId,
    text: validated.text,
    startTime: new Date(validated.startTime),
    endTime: new Date(validated.endTime),
  });

  return createSuccessResponse(marker, 201);
}));
