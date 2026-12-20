import { prisma } from "@/lib/db";
import { BaseRepository } from "./base.repository";

export class AttributeDefinitionRepository extends BaseRepository {
  async findByFestival(festivalId: string) {
    try {
      return await prisma.attributeDefinition.findMany({
        where: { festivalId },
        orderBy: { createdAt: "asc" },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch attribute definitions");
    }
  }

  async findByFestivalWithUsage(festivalId: string) {
    try {
      const definitions = await prisma.attributeDefinition.findMany({
        where: { festivalId },
        include: {
          requirements: { include: { environment: true } },
          memberValues: true,
        },
        orderBy: { createdAt: "asc" },
      });
      return definitions.map((d) => ({
        id: d.id,
        name: d.name,
        label: d.label,
        type: d.type,
        options: d.options,
        usedBy: d.requirements.map((r) => r.environment.name),
        answeredCount: d.memberValues.length,
      }));
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch attribute definitions with usage");
    }
  }

  async findById(id: string) {
    try {
      return await prisma.attributeDefinition.findUnique({
        where: { id },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch attribute definition");
    }
  }

  async findByName(festivalId: string, name: string) {
    try {
      return await prisma.attributeDefinition.findFirst({
        where: { festivalId, name },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to find attribute definition");
    }
  }

  async create(festivalId: string, data: { name: string; label: string; type: string; options?: string[] }) {
    try {
      return await prisma.attributeDefinition.create({
        data: {
          festivalId,
          name: data.name,
          label: data.label,
          type: data.type as any,
          options: data.options ?? [],
        },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to create attribute definition");
    }
  }

  async update(id: string, data: Record<string, unknown>) {
    try {
      return await prisma.attributeDefinition.update({
        where: { id },
        data: data as any,
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to update attribute definition");
    }
  }

  async delete(id: string) {
    try {
      return await prisma.attributeDefinition.delete({
        where: { id },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to delete attribute definition");
    }
  }
}
