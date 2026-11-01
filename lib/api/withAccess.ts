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

export function requireEnvironmentIdQuery(request: Request): string {
  const environmentId = new URL(request.url).searchParams.get("environmentId");
  if (!environmentId) throw new BadRequestError("environmentId is required");
  return environmentId;
}
