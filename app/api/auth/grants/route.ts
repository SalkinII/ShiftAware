import { NextResponse } from "next/server";
import { withAccess } from "@/lib/api/withAccess";
import { findGrantsForPassword } from "@/lib/auth/passwords";
import { addGrant, writeSession } from "@/lib/auth/session";
import { loginRateLimiter } from "@/lib/rate-limit";
import { EnvironmentRegistrationRepository } from "@/lib/repositories/environment-registration.repository";

const registrationRepo = new EnvironmentRegistrationRepository();

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded ? forwarded.split(",")[0].trim() : "unknown";
}

export const POST = withAccess("any", () => "session", async (request: Request, _ctx, access) => {
  const clientIp = getClientIp(request);
  const rateCheck = loginRateLimiter.check(clientIp);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again later.", code: "RATE_LIMITED", retryAfter: rateCheck.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(rateCheck.retryAfterSeconds) } },
    );
  }

  const body = (await request.json().catch(() => ({}))) as { password?: unknown; memberId?: unknown };
  if (typeof body.password !== "string" || !body.password) {
    return NextResponse.json({ error: "Password is required" }, { status: 400 });
  }

  const [grant] = await findGrantsForPassword(body.password);
  if (!grant) {
    loginRateLimiter.recordFailure(clientIp);
    return NextResponse.json({ error: "Invalid password" }, { status: 401 });
  }
  loginRateLimiter.reset(clientIp);

  await writeSession(addGrant(access.grants, grant));

  if (grant.role === "member" && grant.scopeId) {
    if (typeof body.memberId === "string") {
      const existing = await registrationRepo.findRegistration(grant.scopeId, body.memberId);
      if (!existing) {
        await registrationRepo.createRegistration(grant.scopeId, body.memberId, "REGISTERED");
      }
    }
    return NextResponse.json({ success: true, environmentId: grant.scopeId });
  }
  return NextResponse.json({ success: true });
});
