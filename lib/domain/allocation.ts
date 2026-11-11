import { prisma } from "@/lib/db";
import { assertNoCrossTradeOverlap, ConflictError } from "@/lib/domain/overlap";
import { publicEnvironment } from "@/lib/repositories/public-environment";
import { AssignmentRepository } from "@/lib/repositories/assignment.repository";
import { assertEventStatusAllows } from "@/lib/domain/event-status";
import { runAssignmentAlgorithm } from "@/lib/algorithm/optimizer";
import { resolveShiftLimits } from "@/lib/domain/shift-limits";
import { computeInputHash } from "@/lib/domain/allocation-hash";
import { BadRequestError } from "@/lib/auth/access";
import { createRandom, newSeed } from "@/lib/algorithm/random";
import type { CrossEventAssignment } from "@/lib/algorithm/cross-event-conflicts";
import type { Violation } from "@/lib/algorithm/types";
import { lockEnvironmentForBookingWrite, lockEnvironmentRow } from "@/lib/repositories/environment-lock";
import { environmentOfAssignment } from "@/lib/domain/route-scopes";
import { Prisma, type Assignment } from "@prisma/client";

const assignmentRepo = new AssignmentRepository();

const DEFAULT_WEIGHTS = { preferenceMatch: 0.7, workloadFairness: 0.3 };

export interface AllocationScope {
  memberIds: string[];
}

export interface AllocationPreview {
  dryRun: true;
  scope: AllocationScope | null;
  seed: number;
  inputHash: string;
  assignments: { shiftId: string; teamMemberId: string; role: string }[];
  violations: Violation[];
  ruleMatchSummaries: string[];
  memberAliases: Record<string, string>;
  shiftCoverage: Record<string, { assigned: number; capacity: number }>;
}

export interface AllocationCommit {
  dryRun: false;
  scope: AllocationScope | null;
  seed: number;
  assignments: Assignment[];
  violations: Violation[];
}

// Plain string order, independent of locale and database collation
function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeScope(scope: AllocationScope | undefined): AllocationScope | null {
  if (!scope) return null;
  return { memberIds: [...new Set(scope.memberIds)].sort(compareIds) };
}

// Loads every input of a run in a fixed order: the optimizer's shuffle follows input order,
// so the same rows and seed give the same result however the database returns them.
// A commit passes its transaction client, so the reads and the writes see one snapshot.
async function loadAllocationContext(
  client: Prisma.TransactionClient,
  environmentId: string,
  scope: AllocationScope | null,
) {
  const config = await client.environmentConfig.findUnique({ where: { environmentId } });

  const shiftRows = await client.shift.findMany({
    where: { environmentId },
    include: {
      preferences: { include: { teamMember: true } },
      assignments: { include: { teamMember: true } },
      requiredRoles: true,
      template: { select: { name: true } },
      environment: { select: publicEnvironment },
    },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
  });
  const shifts = shiftRows
    .sort((a, b) => a.startTime.getTime() - b.startTime.getTime() || compareIds(a.id, b.id))
    .map((s) => ({ ...s, requiredRoles: [...s.requiredRoles].sort((a, b) => compareIds(a.role, b.role)) }));
  const assignableShifts = shifts.filter((s) => s.capacity > 0);
  const assignableShiftIds = new Set(assignableShifts.map((s) => s.id));

  const registrations = await client.environmentRegistration.findMany({
    where: {
      environmentId,
      ...(scope ? { memberId: { in: scope.memberIds } } : {}),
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
  // Only preferences for this trade's assignable shifts: the optimizer's top-10 WANT slice must not be
  // spent on other trades or on capacity-0 marker shifts
  const members = registrations
    .map((r) => r.member)
    .sort((a, b) => compareIds(a.id, b.id))
    .map((m) => ({
      ...m,
      preferences: m.preferences
        .filter((p) => assignableShiftIds.has(p.shiftId))
        .sort((a, b) => compareIds(a.shiftId, b.shiftId)),
    }));
  const memberIds = members.map((m) => m.id);

  const weights =
    typeof config?.algorithmWeights === "object" && config.algorithmWeights !== null
      ? (config.algorithmWeights as any)
      : DEFAULT_WEIGHTS;
  const limits = resolveShiftLimits(config);
  const allocationRules = Array.isArray(config?.allocationRules) ? (config.allocationRules as any[]) : [];

  const currentAssignments = shifts.flatMap((s) =>
    s.assignments
      .map((a) => ({ teamMemberId: a.teamMemberId, shiftId: s.id, role: a.role as string }))
      .sort((a, b) => compareIds(a.teamMemberId, b.teamMemberId)),
  );
  // A scoped run keeps the bookings of members outside the scope; they hold their slots and roles.
  // The scope as given, not only its registered members: the commit deletes the bookings of exactly this set.
  const inScope = new Set(scope ? scope.memberIds : memberIds);
  const fixedAssignments = scope ? currentAssignments.filter((a) => !inScope.has(a.teamMemberId)) : [];
  const holderIds = [...new Set(fixedAssignments.map((a) => a.teamMemberId))].sort(compareIds);

  // Attributes of the allocated members and of the outside holders, whom balance rules count
  const attributeRows = await client.teamMemberAttribute.findMany({
    where: {
      memberId: { in: [...memberIds, ...holderIds] },
      definition: { requirements: { some: { environmentId } } },
    },
    include: { definition: true },
  });
  const memberAttributes = new Map<string, Map<string, string>>();
  for (const id of [...memberIds, ...holderIds]) memberAttributes.set(id, new Map());
  for (const attr of attributeRows) {
    memberAttributes.get(attr.memberId)?.set(attr.definition.name, JSON.parse(attr.value));
  }
  const attributeRecord: Record<string, Record<string, unknown>> = {};
  for (const [id, attrs] of memberAttributes) attributeRecord[id] = Object.fromEntries(attrs);

  const crossEventRows = (
    await client.assignment.findMany({
      where: { teamMemberId: { in: memberIds }, shift: { environmentId: { not: environmentId } } },
      include: { shift: true },
    })
  ).sort((a, b) => compareIds(a.teamMemberId, b.teamMemberId) || compareIds(a.shiftId, b.shiftId));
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

  const attrDefs = await client.attributeDefinition.findMany({
    where: { type: "TIME_CONSTRAINT", requirements: { some: { environmentId } } },
    select: { name: true },
  });
  const timeConstraintAttrNames = attrDefs.map((d) => d.name).sort(compareIds);

  const inputHash = computeInputHash({
    shifts: shifts.map((s) => ({
      id: s.id,
      startTime: s.startTime,
      endTime: s.endTime,
      capacity: s.capacity,
      templateId: s.templateId,
      requiredRoles: s.requiredRoles.map((r) => ({ role: r.role, count: r.count })),
    })),
    memberIds,
    preferences: members.flatMap((m) =>
      m.preferences.map((p) => ({ teamMemberId: m.id, shiftId: p.shiftId, wantLevel: p.wantLevel })),
    ),
    assignments: currentAssignments,
    memberAttributes: attributeRecord,
    crossTradeAssignments: crossEventRows.map((a) => ({
      memberId: a.teamMemberId,
      shiftId: a.shiftId,
      startTime: a.shift.startTime,
      endTime: a.shift.endTime,
    })),
    timeConstraintAttrNames,
    limits,
    algorithmWeights: weights,
    allocationRules,
    scope,
  });

  return {
    members,
    assignableShifts,
    weights,
    limits,
    allocationRules,
    memberAttributes,
    crossEventAssignments,
    timeConstraintAttrNames,
    fixedAssignments,
    inputHash,
  };
}

type AllocationContext = Awaited<ReturnType<typeof loadAllocationContext>>;

function allocate(ctx: AllocationContext, seed: number) {
  return runAssignmentAlgorithm(ctx.members as any, ctx.assignableShifts as any, {
    minShiftsPerPerson: ctx.limits.minShifts,
    maxShiftsPerPerson: ctx.limits.maxShifts ?? Infinity,
    minRestMs: ctx.limits.minRestHours * 3600000,
    allocationRules: ctx.allocationRules,
    weights: ctx.weights,
    memberAttributes: ctx.memberAttributes,
    crossEventAssignments: ctx.crossEventAssignments,
    timeConstraintAttrNames: ctx.timeConstraintAttrNames,
    random: createRandom(seed),
    fixedAssignments: ctx.fixedAssignments,
  });
}

const STALE_PREVIEW = "Data changed since preview, preview again";

// Postgres aborts a serializable transaction that raced another writer with 40001; Prisma reports it as P2034
function isSerializationFailure(error: unknown): boolean {
  const e = error as { code?: unknown; meta?: { code?: unknown } } | null;
  return e?.code === "P2034" || e?.code === "40001" || e?.meta?.code === "40001";
}

/**
 * One allocation run. A preview draws a seed and returns it with the hash of its inputs.
 * A commit needs both. In one serializable transaction it rechecks the status, reloads the
 * inputs and recomputes the hash, refuses if it differs, otherwise reruns with the seed,
 * which reproduces the preview, and writes it. A concurrent write that breaks the snapshot
 * aborts the transaction and is refused the same way. With a scope, only the scoped members
 * are allocated and only their bookings in this trade are replaced.
 */
export async function runAllocation(
  environmentId: string,
  options: { dryRun: boolean; scope?: AllocationScope; seed?: number; inputHash?: string },
): Promise<AllocationPreview | AllocationCommit> {
  if (!options.dryRun && (options.seed === undefined || !options.inputHash)) {
    throw new BadRequestError("A commit needs the seed and inputHash of a preview");
  }
  const scope = normalizeScope(options.scope);

  if (options.dryRun) {
    await assertEventStatusAllows(environmentId, "ASSIGNMENT_ALGORITHM");
    const ctx = await loadAllocationContext(prisma, environmentId, scope);
    const seed = options.seed ?? newSeed();
    const result = await allocate(ctx, seed);

    const shiftCoverage: Record<string, { assigned: number; capacity: number }> = {};
    for (const s of ctx.assignableShifts) {
      const held = ctx.fixedAssignments.filter((a) => a.shiftId === s.id).length;
      const proposed = result.assignments.filter((a) => a.shiftId === s.id).length;
      shiftCoverage[s.id] = { assigned: held + proposed, capacity: s.capacity };
    }
    return {
      dryRun: true,
      scope,
      seed,
      inputHash: ctx.inputHash,
      assignments: result.assignments.map((a) => ({
        shiftId: a.shiftId,
        teamMemberId: a.teamMemberId,
        role: a.role,
      })),
      violations: result.violations,
      ruleMatchSummaries: result.ruleMatchSummaries ?? [],
      memberAliases: Object.fromEntries(ctx.members.map((m) => [m.id, m.alias])),
      shiftCoverage,
    };
  }

  const seed = options.seed as number;
  const expectedHash = options.inputHash as string;
  try {
    return await prisma.$transaction(
      async (tx) => {
        // First statement: no booking writer or status change can interleave with the commit
        await lockEnvironmentRow(tx, environmentId);
        await assertEventStatusAllows(environmentId, "ASSIGNMENT_ALGORITHM", tx);
        const ctx = await loadAllocationContext(tx, environmentId, scope);
        if (ctx.inputHash !== expectedHash) throw new ConflictError(STALE_PREVIEW);
        const result = await allocate(ctx, seed);

        await tx.assignment.deleteMany({
          where: {
            shift: { environmentId },
            ...(scope ? { teamMemberId: { in: scope.memberIds } } : {}),
          },
        });
        const created: Assignment[] = [];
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
        return { dryRun: false as const, scope, seed, assignments: created, violations: result.violations };
      },
      // The optimizer runs inside the transaction, so allow it longer than Prisma's 5 s default
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 },
    );
  } catch (error) {
    if (isSerializationFailure(error)) throw new ConflictError(STALE_PREVIEW);
    throw error;
  }
}

export async function createManualAssignment(data: {
  shiftId: string;
  teamMemberId: string;
  role?: string;
  assignmentType?: string;
}) {
  // Booking a pool member registers them in the shift's trade; both writes commit together, after every check
  return prisma.$transaction(async (tx) => {
    // The shift's trade decides the lock; a shift never moves to another trade
    const shiftTrade = await tx.shift.findUnique({ where: { id: data.shiftId }, select: { environmentId: true } });
    if (!shiftTrade) throw new Error("Shift not found");
    await lockEnvironmentForBookingWrite(tx, shiftTrade.environmentId);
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

// A booking's trade is read before the lock to know which trade to lock; its shift never moves to another trade.
export async function deleteAssignment(assignmentId: string) {
  const environmentId = await environmentOfAssignment(assignmentId);
  return prisma.$transaction(async (tx) => {
    await lockEnvironmentForBookingWrite(tx, environmentId);
    const assignment = await assignmentRepo.findById(assignmentId, tx);
    await assertEventStatusAllows(assignment.shift.environmentId, "ASSIGNMENT_MANUAL", tx);
    const directRequests = await tx.swapRequest.findMany({
      where: { fromAssignmentId: assignmentId },
      select: { matchedWithId: true },
    });
    const partnerIds = directRequests.map((sr) => sr.matchedWithId).filter((id): id is string => id !== null);
    if (partnerIds.length > 0) {
      await tx.swapRequest.updateMany({
        where: { id: { in: partnerIds } },
        data: { status: "PENDING", matchedWithId: null },
      });
    }
    return assignmentRepo.delete(assignmentId, tx);
  });
}

export async function swapAssignments(assignment1Id: string, assignment2Id: string) {
  const environmentId = await environmentOfAssignment(assignment1Id);
  return prisma.$transaction(async (tx) => {
    await lockEnvironmentForBookingWrite(tx, environmentId);
    const a1 = await assignmentRepo.findById(assignment1Id, tx);
    const a2 = await assignmentRepo.findById(assignment2Id, tx);
    await assertEventStatusAllows(environmentId, "ASSIGNMENT_MANUAL", tx);
    if (a1.shiftId === a2.shiftId) {
      throw new Error(
        "Cannot swap assignments on the same shift. Assignments must be on different shifts.",
      );
    }
    const allAssignments = await assignmentRepo.findAll({ shift: { environmentId } }, tx);
    if (allAssignments.find((a) => a.shiftId === a1.shiftId && a.teamMemberId === a2.teamMemberId && a.id !== a1.id)) {
      throw new Error("Member is already assigned to this shift. Cannot swap.");
    }
    if (allAssignments.find((a) => a.shiftId === a2.shiftId && a.teamMemberId === a1.teamMemberId && a.id !== a2.id)) {
      throw new Error("Member is already assigned to this shift. Cannot swap.");
    }
    await assertNoCrossTradeOverlap(a2.teamMemberId, a1.shift, {}, tx);
    await assertNoCrossTradeOverlap(a1.teamMemberId, a2.shift, {}, tx);
    return assignmentRepo.swapAssignments(
      assignment1Id, assignment2Id,
      { shiftId: a1.shiftId, teamMemberId: a2.teamMemberId, role: a1.role, isLead: a1.isLead, notes: a1.notes },
      { shiftId: a2.shiftId, teamMemberId: a1.teamMemberId, role: a2.role, isLead: a2.isLead, notes: a2.notes },
      tx,
    );
  });
}
