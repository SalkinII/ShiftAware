/**
 * @vitest-environment node
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Every route handler must be wrapped in withAccess or withPublic, so a new route cannot ship unguarded.
const API_ROOT = join(process.cwd(), "app/api");

function unwrappedHandlers(source: string): string[] {
  const exported = [...source.matchAll(/export\s+(?:const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)];
  const wrapped = new Set(
    [...source.matchAll(/export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=\s*(?:withAccess|withPublic)\(/g)].map((m) => m[1]),
  );

  return exported.map((m) => m[1]).filter((name) => !wrapped.has(name));
}

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return entry === "route.ts" ? [path] : [];
  });
}

describe("route gate", () => {
  it("every exported route handler is wrapped in withAccess or withPublic", () => {
    const unwrapped = routeFiles(API_ROOT).flatMap((file) =>
      unwrappedHandlers(readFileSync(file, "utf8")).map((name) => `${relative(process.cwd(), file)} ${name}`),
    );

    expect(unwrapped).toEqual([]);
  });

  it("the test detects a deliberately unwrapped handler", () => {
    const fixture = [
      "export const GET = withErrorHandling(async () => new Response());",
      "export async function POST() { return new Response(); }",
    ].join("\n");

    expect(unwrappedHandlers(fixture)).toEqual(["GET", "POST"]);
  });

  it("accepts handlers wrapped in withAccess or withPublic", () => {
    const fixture = [
      'export const GET = withAccess("any", () => "session", async () => new Response());',
      "export const POST = withPublic(async () => new Response());",
    ].join("\n");

    expect(unwrappedHandlers(fixture)).toEqual([]);
  });
});
