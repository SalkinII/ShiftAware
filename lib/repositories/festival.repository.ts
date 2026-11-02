import { prisma } from "@/lib/db";
import { BaseRepository } from "./base.repository";

export type FestivalSummary = {
  id: string;
  name: string;
  startDate: Date;
  endDate: Date;
  adminPasswordSet?: boolean;
};

const festivalSummary = { id: true, name: true, startDate: true, endDate: true } as const;
// Selected only to derive adminPasswordSet; the hash never leaves the repository.
const festivalRecord = { ...festivalSummary, adminPasswordHash: true } as const;

function toFestivalSummary(row: FestivalSummary & { adminPasswordHash: string | null }): FestivalSummary {
  const { id, name, startDate, endDate, adminPasswordHash } = row;
  return { id, name, startDate, endDate, adminPasswordSet: adminPasswordHash !== null };
}

export class FestivalRepository extends BaseRepository {
  async findAll(filter?: { festivalIds: string[] | "all" }): Promise<FestivalSummary[]> {
    try {
      const rows = await prisma.festival.findMany({
        where: filter && filter.festivalIds !== "all" ? { id: { in: filter.festivalIds } } : undefined,
        select: festivalRecord,
        orderBy: { startDate: "desc" },
      });
      return rows.map(toFestivalSummary);
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch festivals");
    }
  }

  async findById(id: string): Promise<FestivalSummary | null> {
    try {
      const row = await prisma.festival.findUnique({
        where: { id },
        select: festivalRecord,
      });
      return row && toFestivalSummary(row);
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to fetch festival");
    }
  }

  async create(data: { name: string; startDate: Date; endDate: Date }): Promise<FestivalSummary> {
    try {
      return toFestivalSummary(await prisma.festival.create({ data, select: festivalRecord }));
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to create festival");
    }
  }

  // Returns the public record plus the admin password version this write produced.
  async update(
    id: string,
    data: Partial<{
      name: string;
      startDate: Date;
      endDate: Date;
      adminPasswordHash: string | null;
      adminPwVersion: { increment: number };
    }>,
  ): Promise<{ record: FestivalSummary; adminPwVersion: number }> {
    try {
      const row = await prisma.festival.update({
        where: { id },
        data,
        select: { ...festivalRecord, adminPwVersion: true },
      });
      return { record: toFestivalSummary(row), adminPwVersion: row.adminPwVersion };
    } catch (error) {
      throw this.handlePrismaError(error, "Failed to update festival");
    }
  }
}
