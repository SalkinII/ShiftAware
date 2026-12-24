// Audit enum values shared with the client. Plain constants instead of the Prisma enums so
// client components never pull @prisma/client into the browser bundle.
export const AuditAction = {
  CREATE: "CREATE",
  UPDATE: "UPDATE",
  DELETE: "DELETE",
  PREFERENCE_SUBMIT: "PREFERENCE_SUBMIT",
  ASSIGNMENT_RUN: "ASSIGNMENT_RUN",
  MANUAL_SWAP: "MANUAL_SWAP",
  EXPORT: "EXPORT",
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export const EntityType = {
  TEAM_MEMBER: "TEAM_MEMBER",
  SHIFT: "SHIFT",
  ASSIGNMENT: "ASSIGNMENT",
  PREFERENCE: "PREFERENCE",
  CONFIG: "CONFIG",
  ENVIRONMENT: "ENVIRONMENT",
  FESTIVAL: "FESTIVAL",
} as const;
export type EntityType = (typeof EntityType)[keyof typeof EntityType];
