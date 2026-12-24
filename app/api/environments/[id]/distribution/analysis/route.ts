import { withAccess, byEnvironmentPath } from "@/lib/api/withAccess";
import { createSuccessResponse } from "@/lib/api-errors";
import { prisma } from "@/lib/db";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { resolveShiftLimits } from "@/lib/domain/shift-limits";
import { getShiftLabel } from "@/lib/domain/shift-label";
import { parseStoredAttributeValue } from "@/lib/utils/attribute-value";

const environmentRepo = new EnvironmentRepository();

export const GET = withAccess("envAdmin", byEnvironmentPath, async (
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: environmentId } = await params;

  const event = await environmentRepo.findById(environmentId);
  const { minShifts, maxShifts } = resolveShiftLimits(event.config as any);

  const registrations = await prisma.environmentRegistration.findMany({
    where: { environmentId },
    include: {
      member: {
        include: {
          assignments: {
            where: { shift: { environmentId } },
            include: { shift: { include: { template: { select: { name: true } } } } },
          },
          attributes: { where: { definition: { requirements: { some: { environmentId } } } }, include: { definition: true } },
        },
      },
    },
  });

  const members = registrations.map((reg) => {
    const m = reg.member;
    const assignedCount = m.assignments.length;
    const violations: string[] = [];
    if (assignedCount < minShifts) violations.push(`Below minimum (${assignedCount}/${minShifts})`);
    if (maxShifts !== null && assignedCount > maxShifts) violations.push(`Exceeds maximum (${assignedCount}/${maxShifts})`);
    const byTemplate: Record<string, number> = {};
    for (const a of m.assignments) {
      const label = getShiftLabel(a.shift);
      byTemplate[label] = (byTemplate[label] ?? 0) + 1;
    }
    const attrMap: Record<string, string> = {};
    for (const attr of m.attributes) {
      attrMap[attr.definition.name] = parseStoredAttributeValue(attr.value) as string;
    }
    return {
      id: m.id,
      alias: m.alias,
      avatarId: m.avatarId,
      assignedCount,
      minShifts,
      maxShifts,
      byTemplate,
      attributes: attrMap,
      violations,
    };
  });

  return createSuccessResponse({ members, environmentId });
});
