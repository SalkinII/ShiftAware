import { withAccess } from "@/lib/api/withAccess";
import { environmentFromBody } from "@/lib/domain/route-scopes";
import {
  createNotFoundResponse,
  createSuccessResponse,
} from "@/lib/api-errors";
import { scheduleTemplateSchema } from "@/lib/validations/template";
import { setHours, setMinutes } from "date-fns";
import { ShiftTemplateRepository } from "@/lib/repositories/shift-template.repository";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";

const templateRepo = new ShiftTemplateRepository();
const environmentRepo = new EnvironmentRepository();

export const POST = withAccess("envAdmin", environmentFromBody, async (request: Request,
  { params }: { params: Promise<{ id: string }> },) => {
  const { id: templateId } = await params;
  const body = await request.json();
  const validated = scheduleTemplateSchema.parse({ ...body, templateId });

  // The template must belong to the environment's festival (or be a global template)
  const environment = await environmentRepo.findById(validated.environmentId);
  const template = await templateRepo.findById(templateId).catch(() => null);
  if (!template) return createNotFoundResponse("Template");
  if (template.festivalId !== null && template.festivalId !== environment.festivalId) {
    return createNotFoundResponse("Template");
  }

  // Parse date and template startTime
  const date = new Date(validated.date);
  const [hours, minutes] = template.startTime.split(":").map(Number);
  const startTime = setMinutes(setHours(date, hours), minutes);

  // Create scheduled shift
  const scheduledShift = await templateRepo.createScheduledShift(
    templateId,
    validated.environmentId,
    startTime,
  );

  return createSuccessResponse(scheduledShift, 201);
});
