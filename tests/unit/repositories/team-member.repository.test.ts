import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/db";
import { TeamMemberRepository } from "@/lib/repositories/team-member.repository";

vi.mock("@/lib/db", () => ({
  prisma: { teamMember: { findMany: vi.fn() } },
}));

const findMany = vi.mocked(prisma.teamMember.findMany);

describe("TeamMemberRepository query arguments", () => {
  const repo = new TeamMemberRepository();

  beforeEach(() => {
    vi.clearAllMocks();
    findMany.mockResolvedValue([] as never);
  });

  it("searchPool selects id and alias only, active members, case-insensitive, ordered, limited", async () => {
    await repo.searchPool("max", 20);

    expect(findMany).toHaveBeenCalledWith({
      where: { isActive: true, alias: { contains: "max", mode: "insensitive" } },
      select: { id: true, alias: true },
      orderBy: { alias: "asc" },
      take: 20,
    });
  });

  it("searchPool passes the limit argument as take", async () => {
    await repo.searchPool("max", 5);

    expect(findMany.mock.calls[0][0]?.take).toBe(5);
  });

  it("findForEnvironment without search filters to registered members", async () => {
    await repo.findForEnvironment("env-a", { search: null });

    const where = findMany.mock.calls[0][0]?.where;
    expect(where?.environmentRegistrations).toEqual({ some: { environmentId: "env-a" } });
    expect(where?.isActive).toBe(true);
  });

  it("findForEnvironment with search still filters to registered members", async () => {
    await repo.findForEnvironment("env-a", { search: "max" });

    const where = findMany.mock.calls[0][0]?.where;
    expect(where?.environmentRegistrations).toEqual({ some: { environmentId: "env-a" } });
    expect(where?.alias).toEqual({ contains: "max", mode: "insensitive" });
  });
});
