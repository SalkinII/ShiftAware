import { NextResponse } from "next/server";
import { getAccessContext, UnauthorizedError } from "@/lib/auth/access";

const SIGNED_OUT = {
  authenticated: false,
  roles: [],
  accessibleEnvironmentIds: [],
  festivalAdminIds: [],
  isAdmin: false,
};

// Public. A signed-out visitor gets 200 with authenticated false, so the client always reads a summary.
export async function GET() {
  try {
    const access = await getAccessContext();
    const roles = [...new Set(access.grants.map((grant) => grant.role))];

    return NextResponse.json({
      authenticated: true,
      roles,
      accessibleEnvironmentIds: access.accessibleEnvironmentIds,
      festivalAdminIds: access.grants
        .filter((grant) => grant.role === "festivalAdmin")
        .map((grant) => grant.scopeId)
        .filter((id): id is string => id !== null),
      isAdmin: roles.some((role) => role === "envAdmin" || role === "festivalAdmin" || role === "global"),
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json(SIGNED_OUT);
    throw error;
  }
}
