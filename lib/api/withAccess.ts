import { withErrorHandling } from "@/lib/api/withErrorHandling";
import { BadRequestError, requireAccess, type Scope } from "@/lib/auth/access";
import type { GrantRole } from "@/lib/auth/types";

type AnyHandler = (...args: any[]) => Promise<Response>;
type RouteContext = { params: Promise<Record<string, string>> };

export function withAccess(
  minRole: GrantRole | "any",
  resolveScope: (request: Request, ctx: RouteContext) => Promise<Scope> | Scope,
  handler: AnyHandler,
): AnyHandler {
  return withErrorHandling(async (request: Request, routeCtx: RouteContext) => {
    const access = await requireAccess(await resolveScope(request, routeCtx), minRole);
    return handler(request, routeCtx, access);
  });
}

export function withPublic(handler: AnyHandler): AnyHandler {
  return withErrorHandling(handler);
}

// Scope resolvers for the two route shapes that take their id from the path.
export async function byEnvironmentPath(_request: Request, ctx: RouteContext) {
  return { environmentId: (await ctx.params).id };
}

export async function byFestivalPath(_request: Request, ctx: RouteContext) {
  return { festivalId: (await ctx.params).id };
}

export function requireEnvironmentIdQuery(request: Request): string {
  const environmentId = new URL(request.url).searchParams.get("environmentId");
  if (!environmentId) throw new BadRequestError("environmentId is required");
  return environmentId;
}
