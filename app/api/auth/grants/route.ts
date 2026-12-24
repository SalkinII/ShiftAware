import { NextResponse } from "next/server";
import { withAccess } from "@/lib/api/withAccess";
import { findGrantsForPassword } from "@/lib/auth/passwords";
import { addGrant, writeSession } from "@/lib/auth/session";
import { loginRateLimiter } from "@/lib/rate-limit";
import { EnvironmentRegistrationRepository } from "@/lib/repositories/environment-registration.repository";
import { TeamMemberRepository } from "@/lib/repositories/team-member.repository";

const registrationRepo = new EnvironmentRegistrationRepository();
const memberRepo = new TeamMemberRepository();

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

  if (grant.role === "member" && grant.scopeId) {
    if (typeof body.memberId === "string") {
      const member = await memberRepo.findExistingById(body.memberId);
      if (!member) {
        return NextResponse.json({ error: "Profile not found" }, { status: 404 });
      }
      const existing = await registrationRepo.findRegistration(grant.scopeId, body.memberId);
      if (!existing) {
        // Same rule as POST /api/environments/[id]/registrations: a member grant joins only a profile with no trade yet
        if ((await registrationRepo.countRegistrationsForMember(body.memberId)) > 0) {
          return NextResponse.json(
            { error: "Only a profile without a trade can be registered by a member" },
            { status: 403 },
          );
        }
        await registrationRepo.createRegistration(grant.scopeId, body.memberId, "REGISTERED");
      }
    }
    await writeSession(addGrant(access.grants, grant));
    return NextResponse.json({ success: true, environmentId: grant.scopeId });
  }
  await writeSession(addGrant(access.grants, grant));
  return NextResponse.json({ success: true });
});
