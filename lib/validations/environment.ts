import { z } from "zod";

// Base object schema (without cross-field refinement) so .partial() works
const environmentBaseSchema = z.object({
  name: z.string().min(1, "Event name is required").max(100),
  status: z
    .enum([
      "PLANNING",
      "OPEN_FOR_PREFERENCES",
      "ASSIGNING",
      "FINALIZED",
      "COMPLETED",
    ])
    .optional(),
  startDate: z
    .string()
    .refine((d) => !isNaN(Date.parse(d)), "Invalid start date"),
  endDate: z.string().refine((d) => !isNaN(Date.parse(d)), "Invalid end date"),
});

// Validation schema for creating an event
export const createEnvironmentSchema = environmentBaseSchema
  .extend({
    // A trade created without dates takes its festival's dates on the server
    startDate: environmentBaseSchema.shape.startDate.optional(),
    endDate: environmentBaseSchema.shape.endDate.optional(),
    festivalId: z
      .string({ required_error: "Festival is required" })
      .min(1, "Festival is required"),
  })
  .refine(
    (data) => !data.startDate || !data.endDate || new Date(data.endDate) >= new Date(data.startDate),
    {
      message: "End date must be after start date",
      path: ["endDate"],
    },
  );

// Write-only: null clears a password, a string sets it (at least 8 characters)
const passwordField = z.string().min(8, "Password must be at least 8 characters").nullable().optional();

export const updateEnvironmentSchema = environmentBaseSchema
  .partial()
  .extend({
    id: z.string().min(1, "Event ID is required"),
    adminPassword: passwordField,
    memberPassword: passwordField,
  })
  .superRefine((data, ctx) => {
    if (data.startDate && data.endDate) {
      if (new Date(data.endDate) < new Date(data.startDate)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "End date must be after start date",
          path: ["endDate"],
        });
      }
    }
  });
