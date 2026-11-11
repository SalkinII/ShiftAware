import { prisma } from "@/lib/db";
import { assertNoCrossTradeOverlap } from "@/lib/domain/overlap";
import { publicEnvironment } from "@/lib/repositories/public-environment";
import { AssignmentRepository } from "@/lib/repositories/assignment.repository";
import { EnvironmentRepository } from "@/lib/repositories/environment.repository";
import { TeamMemberRepository } from "@/lib/repositories/team-member.repository";
import { assertEventStatusAllows } from "@/lib/domain/event-status";
import { runAssignmentAlgorithm } from "@/lib/algorithm/optimizer";
import { resolveShiftLimits } from "@/lib/domain/shift-limits";
import type { CrossEventAssignment } from "@/lib/algorithm/cross-event-conflicts";

const assignmentRepo = new AssignmentRepository();
const environmentRepo = new EnvironmentRepository();
const memberRepo = new TeamMemberRepository();

async function loadAllocationContext(
  environmentId: string,
  scope?: { memberIds?: string[]; shiftIds?: string[] },
) {
  const event = await environmentRepo.findById(environmentId);

  const registrations = await prisma.environmentRegistration.findMany({
    where: {
      environmentId,
      ...(scope?.memberIds ? { memberId: { in: scope.memberIds } } : {}),
    },
    include: {
      member: {
        include: {
          preferences: { include: { shift: true } },
          assignments: { include: { shift: true } },
        },
      },
    },
  });
  const members = registrations.map((r) => r.member);

  const shifts = await prisma.shift.findMany({
    where: {
      environmentId,
      ...(scope?.shiftIds ? { id: { in: scope.shiftIds } } : {}),
    },
    include: {
      preferences: { include: { teamMember: true } },
      assignments: { include: { teamMember: true } },
      requiredRoles: true,
      template: { select: { name: true } },
      environment: { select: publicEnvironment },
    },
    orderBy: { startTime: "asc" },
  });

  const config = event.config || {
    minShiftsPerPerson: undefined as number | undefined,
    algorithmWeights: { preferenceMatch: 0.7, workloadFairness: 0.3 },
    balanceThresholds: {} as any,
    allocationRules: [] as any,
  };

  const weights =
    typeof config.algorithmWeights === "object" && config.algorithmWeights !== null
      ? (config.algorithmWeights as any)
      : { preferenceMatch: 0.7, workloadFairness: 0.3 };

  const assignableShifts = shifts.filter((s) => s.capacity > 0);
  const balanceThresholds =
    typeof config.balanceThresholds === "object" && config.balanceThresholds !== null
      ? (config.balanceThresholds as any)
      : {};
  const limits = resolveShiftLimits(config);
  const minRestHours = limits.minRestHours;
  const minShiftsPerPerson = limits.minShifts;
  const maxShiftsPerPerson = limits.maxShifts ?? Infinity;
  const allocationRules = Array.isArray(config.allocationRules) ? config.allocationRules : [];

  const memberAttributes = new Map<string, Map<string, string>>();
  for (const member of members) {
    const attrs = await memberRepo.getAttributes(member.id, environmentId);
    const attrMap = new Map<string, string>();
    for (const attr of attrs) {
      attrMap.set(attr.definition.name, JSON.parse(attr.value));
    }
    memberAttributes.set(member.id, attrMap);
  }

  const memberIds = members.map((m) => m.id);
  const crossEventRows = await prisma.assignment.findMany({
    where: { teamMemberId: { in: memberIds }, shift: { environmentId: { not: environmentId } } },
    include: { shift: true },
  });
  const crossEventAssignments: CrossEventAssignment[] = crossEventRows.map((a) => ({
    memberId: a.teamMemberId,
    shift: {
      ...a.shift,
      preferences: [],
      assignments: [],
      requiredRoles: [],
      environment: { id: a.shift.environmentId, startDate: a.shift.startTime, endDate: a.shift.endTime },
    },
  })) as CrossEventAssignment[];

  const attrDefs = await prisma.attributeDefinition.findMany({
    where: { type: "TIME_CONSTRAINT", requirements: { some: { environmentId } } },
    select: { name: true },
  });
  const timeConstraintAttrNames = attrDefs.map((d) => d.name);

  return {
    members,
    assignableShifts,
    config,
    weights,
    minRestHours,
    minShiftsPerPerson,
    maxShiftsPerPerson,
    allocationRules,
    memberAttributes,
    crossEventAssignments,
    timeConstraintAttrNames,
  };
}

export async function runAllocation(environmentId: string, dryRun = false) {
  await assertEventStatusAllows(environmentId, "ASSIGNMENT_ALGORITHM");

  const {
    members,
    assignableShifts,
    config,
    weights,
    minRestHours,
    minShiftsPerPerson,
    maxShiftsPerPerson,
    allocationRules,
    memberAttributes,
    crossEventAssignments,
    timeConstraintAttrNames,
  } = await loadAllocationContext(environmentId);

  const result = await runAssignmentAlgorithm(
    members as any,
    assignableShifts as any,
    {
      minShiftsPerPerson,
      maxShiftsPerPerson,
      minRestMs: minRestHours * 3600000,
        allocationRules,
      weights,
      memberAttributes,
      crossEventAssignments,
      timeConstraintAttrNames,
      dryRun,
    },
  );

  if (dryRun) {
    const memberAliases = Object.fromEntries(members.map((m) => [m.id, m.alias]));
    const shiftCoverage: Record<string, { assigned: number; capacity: number }> = {};
    for (const s of assignableShifts) {
      const assigned = result.assignments.filter((a) => a.shiftId === s.id).length;
      shiftCoverage[s.id] = { assigned, capacity: s.capacity };
    }
    return {
      assignments: result.assignments,
      violations: result.violations,
      scores: Object.fromEntries(result.scores),
      explanations: Object.fromEntries(result.explanations),
      ruleMatchSummaries: result.ruleMatchSummaries ?? [],
      memberAliases,
      shiftCoverage,
      dryRun: true,
    };
  }

  const saved = await prisma.$transaction(async (tx) => {
    await tx.assignment.deleteMany({ where: { shift: { environmentId } } });
    const created = [];
    for (const assignment of result.assignments) {
      const key = `${assignment.teamMemberId}-${assignment.shiftId}`;
      const record = await tx.assignment.create({
        data: {
          shiftId: assignment.shiftId,
          teamMemberId: assignment.teamMemberId,
          role: assignment.role as any,
          isLead: assignment.isLead || false,
          assignmentType: assignment.assignmentType as any,
          algorithmScore: (result.scores.get(key) as any) ?? null,
          notes: result.explanations.get(key) || null,
        },
        include: { shift: true, teamMember: true },
      });
      created.push(record);
    }
    return created;
  });

  return {
    assignments: saved,
    violations: result.violations,
    scores: Object.fromEntries(result.scores),
    explanations: Object.fromEntries(result.explanations),
  };
}

export async function redistributeScoped(
  environmentId: string,
  scope: { memberIds?: string[]; shiftIds?: string[] },
  dryRun = false,
) {
  await assertEventStatusAllows(environmentId, "ASSIGNMENT_ALGORITHM");

  const {
    members,
    assignableShifts,
    config,
    weights,
    minRestHours,
    minShiftsPerPerson,
    maxShiftsPerPerson,
    allocationRules,
    memberAttributes,
    crossEventAssignments,
    timeConstraintAttrNames,
  } = await loadAllocationContext(environmentId, scope);

  const result = await runAssignmentAlgorithm(
    members as any,
    assignableShifts as any,
    {
      minShiftsPerPerson,
      maxShiftsPerPerson,
      minRestMs: minRestHours * 3600000,
        allocationRules,
      weights,
      memberAttributes,
      crossEventAssignments,
      timeConstraintAttrNames,
      dryRun,
    },
  );

  if (dryRun) {
    return {
      assignments: result.assignments,
      violations: result.violations,
      dryRun: true,
    };
  }

  const saved = await prisma.$transaction(async (tx) => {
    const deleteWhere: any = { shift: { environmentId } };
    if (scope.memberIds) deleteWhere.teamMemberId = { in: scope.memberIds };
    if (scope.shiftIds) deleteWhere.shiftId = { in: scope.shiftIds };
    await tx.assignment.deleteMany({ where: deleteWhere });
    const created = [];
    for (const assignment of result.assignments) {
      const key = `${assignment.teamMemberId}-${assignment.shiftId}`;
      const record = await tx.assignment.create({
        data: {
          shiftId: assignment.shiftId,
          teamMemberId: assignment.teamMemberId,
          role: assignment.role as any,
          isLead: assignment.isLead || false,
          assignmentType: assignment.assignmentType as any,
          algorithmScore: (result.scores.get(key) as any) ?? null,
          notes: result.explanations.get(key) || null,
        },
        include: { shift: true, teamMember: true },
      });
      created.push(record);
    }
    return created;
  });

  return { assignments: saved, violations: result.violations };
}

export async function createManualAssignment(data: {
  shiftId: string;
  teamMemberId: string;
  role?: string;
  assignmentType?: string;
}) {
  // Booking a pool member registers them in the shift's trade; both writes commit together, after every check
  return prisma.$transaction(async (tx) => {
    // Serialise bookings of one member: the overlap check below must not interleave with another booking of them
    await tx.$queryRaw`SELECT id FROM "TeamMember" WHERE id = ${data.teamMemberId} FOR UPDATE`;
    const shiftRecord = await tx.shift.findUnique({
      where: { id: data.shiftId },
    });
    if (!shiftRecord) throw new Error("Shift not found");
    if (shiftRecord.capacity === 0) throw new Error("Cannot assign members to a marker shift (capacity is 0)");
    await assertEventStatusAllows(shiftRecord.environmentId, "ASSIGNMENT_MANUAL", tx);
    await assertNoCrossTradeOverlap(data.teamMemberId, shiftRecord, {}, tx);
    const registration = await tx.environmentRegistration.findUnique({
      where: { memberId_environmentId: { memberId: data.teamMemberId, environmentId: shiftRecord.environmentId } },
    });
    let registrationId: string | null = null;
    if (!registration) {
      const created = await tx.environmentRegistration.create({
        data: { memberId: data.teamMemberId, environmentId: shiftRecord.environmentId, status: "REGISTERED" },
      });
      registrationId = created.id;
    }
    const assignment = await assignmentRepo.createManual(
      {
        shiftId: data.shiftId,
        teamMemberId: data.teamMemberId,
        role: data.role || "TEAM_MEMBER",
        assignmentType: data.assignmentType || "MANUAL",
      },
      tx,
    );
    return { assignment, registered: !registration, registrationId };
  });
}

export async function deleteAssignment(assignmentId: string) {
  const assignment = await assignmentRepo.findById(assignmentId);
  await assertEventStatusAllows(assignment.shift.environmentId, "ASSIGNMENT_MANUAL");
  const directRequests = await prisma.swapRequest.findMany({
    where: { fromAssignmentId: assignmentId },
    select: { matchedWithId: true },
  });
  const partnerIds = directRequests.map((sr) => sr.matchedWithId).filter((id): id is string => id !== null);
  if (partnerIds.length > 0) {
    await prisma.swapRequest.updateMany({
      where: { id: { in: partnerIds } },
      data: { status: "PENDING", matchedWithId: null },
    });
  }
  return assignmentRepo.delete(assignmentId);
}

export async function swapAssignments(assignment1Id: string, assignment2Id: string) {
  const a1 = await assignmentRepo.findById(assignment1Id);
  const a2 = await assignmentRepo.findById(assignment2Id);
  const environmentId = a1.shift.environmentId;
  await assertEventStatusAllows(environmentId, "ASSIGNMENT_MANUAL");
  if (a1.shiftId === a2.shiftId) {
    throw new Error(
      "Cannot swap assignments on the same shift. Assignments must be on different shifts.",
    );
  }
  const allAssignments = await assignmentRepo.findAll({ shift: { environmentId } });
  if (allAssignments.find((a) => a.shiftId === a1.shiftId && a.teamMemberId === a2.teamMemberId && a.id !== a1.id)) {
    throw new Error("Member is already assigned to this shift. Cannot swap.");
  }
  if (allAssignments.find((a) => a.shiftId === a2.shiftId && a.teamMemberId === a1.teamMemberId && a.id !== a2.id)) {
    throw new Error("Member is already assigned to this shift. Cannot swap.");
  }
  await assertNoCrossTradeOverlap(a2.teamMemberId, a1.shift);
  await assertNoCrossTradeOverlap(a1.teamMemberId, a2.shift);
  return assignmentRepo.swapAssignments(
    assignment1Id, assignment2Id,
    { shiftId: a1.shiftId, teamMemberId: a2.teamMemberId, role: a1.role, isLead: a1.isLead, notes: a1.notes },
    { shiftId: a2.shiftId, teamMemberId: a1.teamMemberId, role: a2.role, isLead: a2.isLead, notes: a2.notes },
  );
}
