import { prisma } from "@/lib/db";
import { BaseRepository, RepositoryError } from "./base.repository";
import type { Prisma } from "@prisma/client";

export class EnvironmentRepository extends BaseRepository {
  async findByIdWithShifts(id: string) {
    try {
      const environment = await prisma.environment.findUnique({
        where: { id },
        include: { shifts: { select: { id: true } }, config: true },
      });
      if (!environment) {
        this.throwFormattedException("NOT_FOUND", `Environment ${id} not found`);
      }
      return environment;
    } catch (error) {
      if (error instanceof RepositoryError) throw error;
      throw this.handlePrismaError(error, "Failed to fetch environment with shifts");
    }
  }

  async findById(id: string) {
    try {
      const environment = await prisma.environment.findUnique({
        where: { id },
        include: { config: true },
      });

      if (!environment) {
        this.throwFormattedException("NOT_FOUND", `Environment ${id} not found`);
      }

      return environment;
    } catch (error) {
      if (error instanceof Error && error.message.includes("not found")) {
        throw error;
      }
      throw this.handlePrismaError(error, "Failed to fetch environment");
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
      throw this.handlePrismaError(error, "Failed to fetch environments");
    }
  }

  async create(data: Prisma.EnvironmentCreateInput) {
    try {
      return await prisma.environment.create({
        data,
        include: { config: true },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to create environment");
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
      throw this.handlePrismaError(error, "Failed to update environment");
    }
  }

  async delete(id: string) {
    try {
      return await prisma.environment.delete({ where: { id } });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to delete environment");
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

        await tx.environmentTemplate.deleteMany({
          where: { environmentId: id },
        });

        await tx.environmentAttributeRequirement.deleteMany({
          where: { environmentId: id },
        });

        await tx.planMarker.deleteMany({
          where: { environmentId: id },
        });

        return tx.environment.delete({
          where: { id },
        });
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to permanently delete environment");
    }
  }

  async findAllWithStats() {
    try {
      return await prisma.environment.findMany({
        include: {
          config: true,
          _count: {
            select: {
              shifts: true,
            },
          },
        },
        orderBy: { startDate: "desc" },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch environments with stats");
    }
  }

  async findCurrent() {
    try {
      // Get the most recent environment that's not completed
      const environment = await prisma.environment.findFirst({
        where: {
          status: {
            not: "COMPLETED",
          },
        },
        include: {
          config: true,
          _count: {
            select: {
              shifts: true,
            },
          },
        },
        orderBy: { startDate: "asc" },
      });

      if (environment) {
        return environment;
      }

      // Fallback to most recent environment
      return await prisma.environment.findFirst({
        include: {
          config: true,
          _count: {
            select: {
              shifts: true,
            },
          },
        },
        orderBy: { startDate: "desc" },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch current environment");
    }
  }

  async createWithConfig(
    environmentData: Prisma.EnvironmentCreateInput,
    configDefaults: Record<string, unknown>,
  ) {
    try {
      return await prisma.$transaction(async (tx) => {
        const environment = await tx.environment.create({
          data: environmentData,
        });

        await tx.environmentConfig.create({
          data: {
            environmentId: environment.id,
            ...(configDefaults as Prisma.EnvironmentConfigCreateWithoutEnvironmentInput),
          },
        });

        return tx.environment.findUniqueOrThrow({
          where: { id: environment.id },
          include: { config: true },
        });
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to create environment with config");
    }
  }
}
