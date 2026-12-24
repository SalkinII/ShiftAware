/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const access = vi.hoisted(() => ({ requireAccess: vi.fn() }));

vi.mock("@/lib/auth/access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/access")>()),
  requireAccess: access.requireAccess,
}));

import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "@/lib/auth/access";
import {
  requireEnvironmentIdQuery,
  withAccess,
  withPublic,
} from "@/lib/api/withAccess";

const request = () => new Request("http://localhost/api/shifts?environmentId=env-bar");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("withAccess", () => {
  it("maps the errors to 401, 403, 404, 400", async () => {
    const handler = vi.fn(async () => new Response("ok"));
    const route = withAccess("member", () => ({ environmentId: "env-bar" }), handler);

    for (const [error, status] of [
      [new UnauthorizedError(), 401],
      [new ForbiddenError(), 403],
      [new NotFoundError(), 404],
      [new BadRequestError(), 400],
    ] as const) {
      access.requireAccess.mockRejectedValueOnce(error);

      const res = await route(request());

      expect(res.status).toBe(status);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes the access context to the handler", async () => {
    const context = { grants: [], accessibleEnvironmentIds: ["env-bar"] };
    access.requireAccess.mockResolvedValue(context);
    const handler = vi.fn(async () => new Response("ok"));
    const route = withAccess("member", () => ({ environmentId: "env-bar" }), handler);

    await route(request(), { params: Promise.resolve({}) });

    expect(access.requireAccess).toHaveBeenCalledWith({ environmentId: "env-bar" }, "member");
    expect(handler).toHaveBeenCalledWith(expect.any(Request), expect.anything(), context);
  });
});

describe("withPublic", () => {
  it("does not check the session", async () => {
    const route = withPublic(async () => new Response("ok"));

    const res = await route(request());

    expect(res.status).toBe(200);
    expect(access.requireAccess).not.toHaveBeenCalled();
  });
});

describe("requireEnvironmentIdQuery", () => {
  it("returns the environmentId query value", () => {
    expect(requireEnvironmentIdQuery(request())).toBe("env-bar");
  });

  it("throws BadRequest when environmentId is missing", () => {
    expect(() => requireEnvironmentIdQuery(new Request("http://localhost/api/shifts"))).toThrow(
      BadRequestError,
    );
  });
});
