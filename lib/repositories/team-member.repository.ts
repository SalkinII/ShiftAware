import { prisma } from "@/lib/db";
import { BaseRepository } from "./base.repository";
import { lockEnvironmentsForBookingWrite } from "./environment-lock";
import { publicEnvironment } from "./public-environment";
import type { Prisma } from "@prisma/client";

export class TeamMemberRepository extends BaseRepository {
  async findById(id: string) {
    try {
      const member = await prisma.teamMember.findUnique({
        where: { id },
      });

      if (!member) {
        this.throwFormattedException("NOT_FOUND", `Member ${id} not found`);
      }

      return member;
    } catch (error) {
      if (error instanceof Error && error.message.includes("not found")) {
        throw error;
      }
      throw this.handlePrismaError(error, "Failed to fetch member");
    }
  }

  async findAll(where?: Prisma.TeamMemberWhereInput) {
    try {
      return await prisma.teamMember.findMany({
        where,
        orderBy: { alias: "asc" },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch members");
    }
  }

  async findAllWithIncludes(
    where?: Prisma.TeamMemberWhereInput,
    include?: any,
  ) {
    try {
      return await prisma.teamMember.findMany({
        where,
        include,
        orderBy: { alias: "asc" },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch members");
    }
  }

  async create(data: Prisma.TeamMemberCreateInput) {
    try {
      return await prisma.teamMember.create({ data });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to create member");
    }
  }

  async update(id: string, data: Prisma.TeamMemberUpdateInput) {
    try {
      return await prisma.teamMember.update({
        where: { id },
        data,
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to update member");
    }
  }

  async delete(id: string) {
    try {
      return await prisma.teamMember.delete({
        where: { id },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to delete member");
    }
  }

  async findByIdWithRelations(id: string) {
    try {
      const member = await prisma.teamMember.findUnique({
        where: { id },
        include: {
          environmentRegistrations: {
            include: {
              environment: {
                select: { ...publicEnvironment, config: true },
              },
            },
          },
          preferences: {
            include: { shift: true },
            orderBy: { createdAt: "asc" },
          },
          assignments: {
            include: { shift: true },
            orderBy: { shift: { startTime: "asc" } },
          },
        },
      });

      if (!member) {
        this.throwFormattedException("NOT_FOUND", `Member ${id} not found`);
      }

      return member;
    } catch (error) {
      if (error instanceof Error && error.message.includes("not found")) {
        throw error;
      }
      throw this.handlePrismaError(
        error,
        "Failed to fetch member with relations",
      );
    }
  }

  async deactivate(id: string) {
    try {
      return await prisma.$transaction(async (tx) => {
        const registrations = await tx.environmentRegistration.findMany({
          where: { memberId: id, environment: { status: { not: "COMPLETED" } } },
          select: { environmentId: true },
        });
        const environmentIds = registrations.map((r) => r.environmentId);
        // Lock every trade whose bookings this removes, in a fixed order, before touching them
        await lockEnvironmentsForBookingWrite(tx, environmentIds);

        for (const environmentId of environmentIds) {
          const memberSwaps = await tx.swapRequest.findMany({
            where: {
              requesterId: id,
              fromAssignment: { shift: { environmentId } },
            },
            select: { id: true },
          });
          const swapIds = memberSwaps.map((s) => s.id);

          if (swapIds.length > 0) {
            await tx.swapRequest.updateMany({
              where: { matchedWithId: { in: swapIds } },
              data: { matchedWithId: null },
            });
            await tx.swapRequest.deleteMany({
              where: { id: { in: swapIds } },
            });
          }

          await tx.assignment.deleteMany({
            where: { teamMemberId: id, shift: { environmentId } },
          });

          await tx.shiftPreference.deleteMany({
            where: { teamMemberId: id, shift: { environmentId } },
          });

          await tx.environmentRegistration.delete({
            where: { memberId_environmentId: { memberId: id, environmentId } },
          });
        }

        return tx.teamMember.update({
          where: { id },
          data: { isActive: false },
        });
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to deactivate member");
    }
  }

  async permanentDelete(id: string) {
    try {
      return await prisma.$transaction(async (tx) => {
        // Lock every trade the member still holds a booking in, before the bookings are removed
        const bookedTrades = await tx.shift.findMany({
          where: { assignments: { some: { teamMemberId: id } } },
          select: { environmentId: true },
        });
        await lockEnvironmentsForBookingWrite(
          tx,
          bookedTrades.map((s) => s.environmentId),
        );
        await tx.auditLog.updateMany({
          where: { userId: id },
          data: { userId: null },
        });

        const memberSwaps = await tx.swapRequest.findMany({
          where: { requesterId: id },
          select: { id: true },
        });
        const memberSwapIds = memberSwaps.map((s) => s.id);

        if (memberSwapIds.length > 0) {
          await tx.swapRequest.updateMany({
            where: { matchedWithId: { in: memberSwapIds } },
            data: { matchedWithId: null },
          });
        }

        await tx.swapRequest.deleteMany({
          where: { requesterId: id },
        });

        await tx.assignment.deleteMany({
          where: { teamMemberId: id },
        });

        await tx.shiftPreference.deleteMany({
          where: { teamMemberId: id },
        });

        return tx.teamMember.delete({
          where: { id },
        });
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to permanently delete member");
    }
  }

  // --- TeamMemberAttribute methods ---
  async getAttributes(memberId: string, environmentId?: string) {
    try {
      const where: any = { memberId };
      if (environmentId) {
        where.definition = { requirements: { some: { environmentId } } };
      }
      return await prisma.teamMemberAttribute.findMany({
        where,
        include: { definition: true },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch member attributes");
    }
  }

  async findAttributeDefinition(environmentId: string, name: string) {
    try {
      return await prisma.attributeDefinition.findFirst({
        where: { name, festival: { environments: { some: { id: environmentId } } } },
      });
    } catch (error) {
      throw this.handlePrismaError(
        error,
        "Failed to find attribute definition",
      );
    }
  }

  async upsertAttribute(memberId: string, definitionId: string, value: string) {
    try {
      return await prisma.teamMemberAttribute.upsert({
        where: {
          memberId_definitionId: { memberId, definitionId },
        },
        update: { value },
        create: { memberId, definitionId, value },
        include: { definition: true },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to upsert member attribute");
    }
  }

  async findByAlias(alias: string) {
    try {
      return await prisma.teamMember.findUnique({ where: { alias } });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to find member by alias");
    }
  }

  async findByIds(ids: string[]) {
    try {
      return await prisma.teamMember.findMany({ where: { id: { in: ids } } });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch members");
    }
  }

  // With a trade, only the members registered in it, and only their assignments in it
  async findActiveWithAssignments(environmentId?: string) {
    try {
      return await prisma.teamMember.findMany({
        where: environmentId
          ? { isActive: true, environmentRegistrations: { some: { environmentId } } }
          : { isActive: true },
        include: {
          assignments: {
            where: environmentId ? { shift: { environmentId } } : undefined,
            include: { shift: true },
          },
        },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch members");
    }
  }

  async findForEnvironment(
    environmentId: string,
    options: { search: string | null },
  ) {
    const where: Prisma.TeamMemberWhereInput = { isActive: true };
    if (options.search) {
      where.alias = { contains: options.search, mode: "insensitive" };
    }
    where.environmentRegistrations = { some: { environmentId } };
    const include = {
      environmentRegistrations: { where: { environmentId } },
      attributes: {
        where: { definition: { requirements: { some: { environmentId } } } },
        include: { definition: true },
      },
    };
    return this.findAllWithIncludes(where, include);
  }

  async searchPool(text: string, limit: number): Promise<{ id: string; alias: string }[]> {
    try {
      return await prisma.teamMember.findMany({
        where: { isActive: true, alias: { contains: text, mode: "insensitive" } },
        select: { id: true, alias: true },
        orderBy: { alias: "asc" },
        take: limit,
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to search members");
    }
  }

  async findExistingById(id: string) {
    try {
      return await prisma.teamMember.findUnique({ where: { id } });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch member");
    }
  }
}
