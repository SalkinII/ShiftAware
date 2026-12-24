import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/** Terms that belong to removed relics. Later cleanup tasks extend this list. */
export const RELIC_TERMS: string[] = [
  "ShiftType",
  "MOBILE_TEAM",
  "STATIONARY",
  "allowedLanes",
  "getLaneColor",
  "ShiftPriority",
  "CORE",
  "BUFFER",
  "isTemplate",
  "autoAssignUnfilled",
  "ExperienceLevel",
  "experienceLevel",
  "experienceBalance",
  "minExperienceMix",
  "minGenderBalance",
  "maxConsecutiveShifts",
  "coreShiftCoverage",
];

const ROOT = path.resolve(__dirname, "../..");
const SELF = path.resolve(__filename);
const SKIP_DIRS = new Set(["node_modules", "migrations", ".next"]);
const EXTENSIONS = new Set([".ts", ".tsx", ".prisma", ".js", ".mjs"]);

function walk(target: string, out: string[]): void {
  if (!fs.existsSync(target)) return;
  const stat = fs.statSync(target);
  if (stat.isFile()) {
    if (EXTENSIONS.has(path.extname(target)) && path.resolve(target) !== SELF) {
      out.push(target);
    }
    return;
  }
  for (const entry of fs.readdirSync(target)) {
    if (SKIP_DIRS.has(entry)) continue;
    walk(path.join(target, entry), out);
  }
}

describe("relic guard", () => {
  it("finds no relic term as a whole word in app, components, lib, prisma schema and seed", () => {
    const files: string[] = [];
    for (const dir of ["app", "components", "lib"]) {
      walk(path.join(ROOT, dir), files);
    }
    walk(path.join(ROOT, "prisma/schema.prisma"), files);
    walk(path.join(ROOT, "prisma/seed.ts"), files);

    const patterns = RELIC_TERMS.map((t) => new RegExp(`\\b${t}\\b`));
    const hits: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (patterns.some((p) => p.test(line))) {
          hits.push(`${path.relative(ROOT, file)}:${i + 1}`);
        }
      });
    }
    expect(hits, `Relic terms found:\n${hits.join("\n")}`).toEqual([]);
  });
});
