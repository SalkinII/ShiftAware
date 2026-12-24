import { NextResponse } from "next/server";
import { withPublic } from "@/lib/api/withAccess";
import { findGrantsForPassword } from "@/lib/auth/passwords";
import { landingPath } from "@/lib/auth/landing";
import { writeSession } from "@/lib/auth/session";
import { loginRateLimiter } from "@/lib/rate-limit";

function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return "unknown";
}

export const POST = withPublic(async (request: Request) => {
  try {
    const clientIp = getClientIp(request);
    const rateCheck = loginRateLimiter.check(clientIp);

    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: "Too many login attempts. Please try again later.",
          code: "RATE_LIMITED",
          retryAfter: rateCheck.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateCheck.retryAfterSeconds),
          },
        },
      );
    }

    const body = await request.json().catch(() => ({}));
    const { password } = body as { password?: string };

    if (!password || typeof password !== "string") {
      return NextResponse.json(
        { error: "Password is required" },
        { status: 400 },
      );
    }

    // findGrantsForPassword orders matches global, festival, trade admin, member; the first one wins.
    const [grant] = await findGrantsForPassword(password);

    if (!grant) {
      loginRateLimiter.recordFailure(clientIp);
      return NextResponse.json({ error: "Invalid password" }, { status: 401 });
    }

    loginRateLimiter.reset(clientIp);
    await writeSession([grant]);
    return NextResponse.json({
      success: true,
      landing: landingPath([grant]),
    });
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 },
    );
  }
});
