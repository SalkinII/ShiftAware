import { prisma } from "@/lib/db";
import { BaseRepository, RepositoryError } from "./base.repository";
import { lockEnvironmentForBookingWrite } from "./environment-lock";
import type { Prisma } from "@prisma/client";

import { publicEnvironment } from "./public-environment";

const environmentWithStats = {
  ...publicEnvironment,
  adminPasswordHash: true,
  adminPwVersion: true,
  memberPasswordHash: true,
  memberPwVersion: true,
  config: true,
  _count: { select: { shifts: true } },
} as const;

// "all" leaves the query open, which is what a global grant sees.
function visibleTo(filter?: { environmentIds: string[] | "all" }) {
  return filter && filter.environmentIds !== "all" ? { id: { in: filter.environmentIds } } : {};
}

type EnvironmentPasswordColumns = {
  adminPasswordHash: string | null;
  adminPwVersion: number;
  memberPasswordHash: string | null;
  memberPwVersion: number;
};

function withoutKeys<T extends object, K extends keyof T>(row: T, keys: readonly K[]): Omit<T, K> {
  const copy: Partial<T> = { ...row };
  for (const key of keys) delete copy[key];
  return copy as Omit<T, K>;
}

// Keeps only whether each password is set; the hashes and version counters stay on the server.
function toEnvironmentRecord<T extends EnvironmentPasswordColumns>(row: T) {
  return {
    ...withoutKeys(row, ["adminPasswordHash", "adminPwVersion", "memberPasswordHash", "memberPwVersion"] as const),
    adminPasswordSet: row.adminPasswordHash !== null,
    memberPasswordSet: row.memberPasswordHash !== null,
  };
}

export class EnvironmentRepository extends BaseRepository {
  async findByIdWithShifts(id: string, client: Prisma.TransactionClient = prisma) {
    try {
      const event = await client.environment.findUnique({
        where: { id },
        include: { shifts: { select: { id: true } }, config: true },
      });
      if (!event) {
        this.throwFormattedException("NOT_FOUND", `Trade ${id} not found`);
      }
      return toEnvironmentRecord(event);
    } catch (error) {
      if (error instanceof RepositoryError) throw error;
      throw this.handlePrismaError(error, "Failed to fetch trade with shifts");
    }
  }

  async findById(id: string, client: Prisma.TransactionClient = prisma) {
    try {
      const event = await client.environment.findUnique({
        where: { id },
        include: { config: true },
      });

      if (!event) {
        this.throwFormattedException("NOT_FOUND", `Trade ${id} not found`);
      }

      return toEnvironmentRecord(event);
    } catch (error) {
      if (error instanceof Error && error.message.includes("not found")) {
        throw error;
      }
      throw this.handlePrismaError(error, "Failed to fetch trade");
    }
  }

  async findAll(where?: Prisma.EnvironmentWhereInput) {
    try {
      const rows = await prisma.environment.findMany({
        where,
        include: { config: true },
        orderBy: { startDate: "desc" },
      });
      return rows.map((row) => toEnvironmentRecord(row));
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch trades");
    }
  }

  async create(data: Prisma.EnvironmentCreateInput) {
    try {
      return toEnvironmentRecord(
        await prisma.environment.create({
          data,
          include: { config: true },
        }),
      );
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to create trade");
    }
  }

  async update(id: string, data: Prisma.EnvironmentUpdateInput, client: Prisma.TransactionClient = prisma) {
    return (await this.updateWithVersions(id, data, client)).record;
  }

  // Same write as update, but also returns the password versions that write produced.
  async updateWithVersions(
    id: string,
    data: Prisma.EnvironmentUpdateInput,
    client: Prisma.TransactionClient = prisma,
  ) {
    try {
      const row = await client.environment.update({
        where: { id },
        data,
        include: { config: true },
      });
      return {
        record: toEnvironmentRecord(row),
        versions: { admin: row.adminPwVersion, member: row.memberPwVersion },
      };
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to update trade");
    }
  }

  async delete(id: string) {
    try {
      return await prisma.environment.delete({ where: { id } });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to delete trade");
    }
  }

  async permanentDelete(id: string) {
    try {
      return await prisma.$transaction(async (tx) => {
        await lockEnvironmentForBookingWrite(tx, id);
        const shifts = await tx.shift.findMany({
          where: { environmentId: id },
          select: { id: true },
        });
        const shiftIds = shifts.map((s) => s.id);

        if (shiftIds.length > 0) {
          const toShiftSwaps = await tx.swapRequest.findMany({
            where: { toShiftId: { in: shiftIds } },
            select: { id: true },
          });
          const toShiftSwapIds = toShiftSwaps.map((s) => s.id);

          if (toShiftSwapIds.length > 0) {
            await tx.swapRequest.updateMany({
              where: { matchedWithId: { in: toShiftSwapIds } },
              data: { matchedWithId: null },
            });
          }

          await tx.swapRequest.deleteMany({
            where: { toShiftId: { in: shiftIds } },
          });

          await tx.assignment.deleteMany({
            where: { shiftId: { in: shiftIds } },
          });

          await tx.shiftPreference.deleteMany({
            where: { shiftId: { in: shiftIds } },
          });

          await tx.shiftRole.deleteMany({
            where: { shiftId: { in: shiftIds } },
          });

          await tx.shift.deleteMany({
            where: { environmentId: id },
          });
        }

        await tx.scheduledShift.deleteMany({
          where: { environmentId: id },
        });

        await tx.environmentConfig.deleteMany({
          where: { environmentId: id },
        });
        return tx.environment.delete({
          where: { id },
        });
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to permanently delete trade");
    }
  }

  async findAllWithStats(filter?: { environmentIds: string[] | "all" }) {
    try {
      const rows = await prisma.environment.findMany({
        where: visibleTo(filter),
        select: environmentWithStats,
        orderBy: { startDate: "desc" },
      });
      return rows.map((row) => toEnvironmentRecord(row));
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch trades with stats");
    }
  }

  async findCurrent(filter?: { environmentIds: string[] | "all" }) {
    try {
      // Get the most recent event that's not completed
      const event = await prisma.environment.findFirst({
        where: {
          status: {
            not: "COMPLETED",
          },
          ...visibleTo(filter),
        },
        select: environmentWithStats,
        orderBy: { startDate: "asc" },
      });

      if (event) {
        return toEnvironmentRecord(event);
      }

      // Fallback to most recent event
      const fallback = await prisma.environment.findFirst({
        where: visibleTo(filter),
        select: environmentWithStats,
        orderBy: { startDate: "desc" },
      });
      return fallback && toEnvironmentRecord(fallback);
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch current trade");
    }
  }

  async createWithConfig(
    eventData: Prisma.EnvironmentUncheckedCreateInput,
    configDefaults: Record<string, unknown>,
  ) {
    try {
      return await prisma.$transaction(async (tx) => {
        const event = await tx.environment.create({
          data: eventData,
        });

        await tx.environmentConfig.create({
          data: {
            environmentId: event.id,
            ...(configDefaults as Prisma.EnvironmentConfigCreateWithoutEnvironmentInput),
          },
        });

        return toEnvironmentRecord(
          await tx.environment.findUniqueOrThrow({
            where: { id: event.id },
            include: { config: true },
          }),
        );
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to create trade with config");
    }
  }
}
