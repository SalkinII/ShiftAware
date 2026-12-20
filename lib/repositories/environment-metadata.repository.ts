import { prisma } from "@/lib/db";
import { BaseRepository } from "./base.repository";

export class EnvironmentMetadataRepository extends BaseRepository {
  async listEnvironmentTemplates(environmentId: string) {
    try {
      const assignments = await prisma.environmentTemplate.findMany({
        where: { environmentId },
        include: { template: { include: { requiredRoles: true } } },
        orderBy: { order: "asc" },
      });

      return {
        assigned: assignments.map((a) => ({
          ...a.template,
          assignmentId: a.id,
          isGlobal: true,
          laneOrder: a.order,
        })),
        eventSpecific: [],
      };
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch environment templates");
    }
  }

  async assignTemplate(environmentId: string, templateId: string) {
    try {
      const count = await prisma.environmentTemplate.count({ where: { environmentId } });
      return await prisma.environmentTemplate.create({
        data: { environmentId, templateId, order: count },
        include: { template: true },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to assign template");
    }
  }

  async findEnvironmentTemplate(environmentId: string, templateId: string) {
    try {
      return await prisma.environmentTemplate.findUnique({
        where: { environmentId_templateId: { environmentId, templateId } },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to find environment template");
    }
  }

  async deleteEnvironmentTemplate(environmentId: string, templateId: string) {
    try {
      return await prisma.environmentTemplate.delete({
        where: { environmentId_templateId: { environmentId, templateId } },
      });
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to delete environment template");
    }
  }

  async reorderEnvironmentTemplates(
    environmentId: string,
    entries: { templateId: string; order: number }[],
  ) {
    try {
      await Promise.all(
        entries.map((entry) =>
          prisma.environmentTemplate.updateMany({
            where: { environmentId, templateId: entry.templateId },
            data: { order: entry.order },
          }),
        ),
      );
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to reorder templates");
    }
  }
}
