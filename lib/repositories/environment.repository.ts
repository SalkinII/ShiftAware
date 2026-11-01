import { prisma } from "@/lib/db";
import { BaseRepository, RepositoryError } from "./base.repository";
import type { Prisma } from "@prisma/client";

// Environment columns that may reach a client. The password hashes and their versions never do.
const publicEnvironment = {
  id: true,
  festivalId: true,
  name: true,
  startDate: true,
  endDate: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

const environmentWithStats = {
  ...publicEnvironment,
  config: true,
  _count: { select: { shifts: true } },
} as const;

// "all" leaves the query open, which is what a global grant sees.
function visibleTo(filter?: { environmentIds: string[] | "all" }) {
  return filter && filter.environmentIds !== "all" ? { id: { in: filter.environmentIds } } : {};
}

export class EnvironmentRepository extends BaseRepository {
  async findByIdWithShifts(id: string) {
    try {
      const event = await prisma.environment.findUnique({
        where: { id },
        include: { shifts: { select: { id: true } }, config: true },
      });
      if (!event) {
        this.throwFormattedException("NOT_FOUND", `Event ${id} not found`);
      }
      return event;
    } catch (error) {
      if (error instanceof RepositoryError) throw error;
      throw this.handlePrismaError(error, "Failed to fetch event with shifts");
    }
  }

  async findById(id: string) {
    try {
      const event = await prisma.environment.findUnique({
        where: { id },
        include: { config: true },
      });

      if (!event) {
        this.throwFormattedException("NOT_FOUND", `Event ${id} not found`);
      }

      return event;
    } catch (error) {
      if (error instanceof Error && error.message.includes("not found")) {
        throw error;
      }
      throw this.handlePrismaError(error, "Failed to fetch event");
    }
  }

  async findAll(where?: Prisma.EnvironmentWhereInput) {
    try {
      return await prisma.environment.findMany({
        where,
        include: { config: true },
        orderBy: { startDate: "desc" },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch events");
    }
  }

  async create(data: Prisma.EnvironmentCreateInput) {
    try {
      return await prisma.environment.create({
        data,
        include: { config: true },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to create event");
    }
  }

  async update(id: string, data: Prisma.EnvironmentUpdateInput) {
    try {
      return await prisma.environment.update({
        where: { id },
        data,
        include: { config: true },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to update event");
    }
  }

  async delete(id: string) {
    try {
      return await prisma.environment.delete({ where: { id } });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to delete event");
    }
  }

  async permanentDelete(id: string) {
    try {
      return await prisma.$transaction(async (tx) => {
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
      throw this.handlePrismaError(error, "Failed to permanently delete event");
    }
  }

  async findAllWithStats(filter?: { environmentIds: string[] | "all" }) {
    try {
      return await prisma.environment.findMany({
        where: visibleTo(filter),
        select: environmentWithStats,
        orderBy: { startDate: "desc" },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch events with stats");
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
        return event;
      }

      // Fallback to most recent event
      return await prisma.environment.findFirst({
        where: visibleTo(filter),
        select: environmentWithStats,
        orderBy: { startDate: "desc" },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch current event");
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

        return tx.environment.findUniqueOrThrow({
          where: { id: event.id },
          include: { config: true },
        });
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to create event with config");
    }
  }
}
