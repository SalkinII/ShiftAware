/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { signValue } from "@/lib/crypto";
import { middleware } from "@/middleware";
import type { Grant } from "@/lib/auth/types";

async function sessionCookie(grants: Grant[], exp = Date.now() + 60_000) {
  return `session=${encodeURIComponent(await signValue(JSON.stringify({ grants, exp })))}`;
}

function request(path: string, cookie?: string) {
  return new NextRequest(`http://localhost${path}`, cookie ? { headers: { cookie } } : undefined);
}

const member: Grant[] = [{ role: "member", scopeId: "env-bar", v: 1 }];
const tradeAdmin: Grant[] = [{ role: "envAdmin", scopeId: "env-bar", v: 1 }];

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "c".repeat(64));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("middleware - session grants", () => {
  it("lets a member grant into /app pages", async () => {
    const res = await middleware(request("/app/calendar", await sessionCookie(member)));

    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("sends a member grant away from /admin pages to /app/calendar", async () => {
    const res = await middleware(request("/admin/setup", await sessionCookie(member)));

    expect(res.headers.get("location")).toBe("http://localhost/app/calendar");
  });

  it("lets a trade admin grant into /admin pages", async () => {
    const res = await middleware(request("/admin/shifts/schedule", await sessionCookie(tradeAdmin)));

    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("sends a signed-in visitor on /login to the landing page for their grant", async () => {
    const res = await middleware(request("/login", await sessionCookie(member)));

    expect(res.headers.get("location")).toBe("http://localhost/app/identity");
  });

  it("sends a visitor without a session to /login", async () => {
    const res = await middleware(request("/app/calendar"));

    expect(res.headers.get("location")).toContain("/login");
  });

  it("answers an API request without a session with 401", async () => {
    const res = await middleware(request("/api/shifts"));

    expect(res.status).toBe(401);
  });

  it("treats a forged or expired session as no session", async () => {
    const forged = `session=${encodeURIComponent("forged.abc")}`;
    const expired = await sessionCookie([{ role: "global", scopeId: null, v: 0 }], Date.now() - 1);

    expect((await middleware(request("/app/calendar", forged))).headers.get("location")).toContain("/login");
    expect((await middleware(request("/admin/setup", expired))).headers.get("location")).toContain("/login");
  });
});
