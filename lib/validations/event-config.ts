import { z } from "zod";

const allocationRuleSchema = z.object({
  id: z.string(),
  ruleKind: z.enum(["FILTER", "BALANCE"]).default("FILTER"),
  shiftType: z.string(),
  attribute: z.string(),
  operator: z.enum(["EQUALS", "NOT_EQUALS", "CONTAINS", "ONE_OF"]),
  value: z.string(),
  balanceMode: z.enum(["REQUIRE_ONE", "REQUIRE_RATIO"]).optional(),
  minRatio: z.number().min(0).max(1).optional(),
  maxRatio: z.number().min(0).max(1).optional(),
});

export const eventConfigSchema = z
  .object({
    minShiftsPerPerson: z.number().int().min(0).default(2),
    algorithmWeights: z.record(z.number()).optional(),
    balanceThresholds: z.record(z.number()).optional(),
    allocationRules: z.array(allocationRuleSchema).optional().default([]),
  })
  .superRefine((cfg, ctx) => {
    const max = cfg.balanceThresholds?.maxShiftsPerPerson;
    if (max !== undefined && cfg.minShiftsPerPerson > max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["minShiftsPerPerson"],
        message: "Min shifts cannot exceed max shifts",
      });
    }
  });
