/**
 * @vitest-environment node
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// The Environment row carries the password hashes and their version counters. A bare `environment: true` include
// returns every column, so responses and audit entries would carry them. Relations must name the columns they return.
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.ts$/.test(entry) && !/\.test\.ts$/.test(entry) ? [path] : [];
  });
}

describe("environment relations", () => {
  it("no repository, domain module or route includes the whole environment row", () => {
    const offenders = ["lib/repositories", "lib/domain", "app/api"]
      .flatMap((dir) => sourceFiles(join(process.cwd(), dir)))
      // `environment: true` and `environment: { include: ... }` both return every scalar column of the row
      .filter((file) => /environment:\s*(true\b|\{\s*include\b)/.test(readFileSync(file, "utf8")))
      .map((file) => relative(process.cwd(), file));

    expect(offenders).toEqual([]);
  });
});
