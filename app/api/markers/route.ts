import { withAccess, requireEnvironmentIdQuery } from "@/lib/api/withAccess";
import { markerSchema } from "@/lib/validations/marker";
import { createSuccessResponse } from "@/lib/api-errors";
import { MarkerRepository } from "@/lib/repositories/marker.repository";
import { assertEventStatusAllows } from "@/lib/domain/event-status";
import { environmentFromBody } from "@/lib/domain/route-scopes";

const markerRepo = new MarkerRepository();

export const GET = withAccess("member", (request: Request) => ({ environmentId: requireEnvironmentIdQuery(request) }), async (request: Request) => {
  const environmentId = requireEnvironmentIdQuery(request);
  const markers = await markerRepo.findByEvent(environmentId);
  return createSuccessResponse(markers);
});

export const POST = withAccess("envAdmin", environmentFromBody, async (request: Request) => {
  const body = await request.json();
  const validated = markerSchema.parse(body);

  await assertEventStatusAllows(validated.environmentId, "SHIFT_MUTATE");

  const marker = await markerRepo.create({
    environmentId: validated.environmentId,
    text: validated.text,
    startTime: new Date(validated.startTime),
    endTime: new Date(validated.endTime),
  });

  return createSuccessResponse(marker, 201);
});
