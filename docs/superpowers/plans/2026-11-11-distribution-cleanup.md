# Distribution Cleanup and Relic Removal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove schema relics, merge the duplicated distribution flows into one preview-and-commit flow in the heatmap tab, wire min/max shifts end to end, produce one Preview/Final PDF, and fix the three small UX issues.

**Architecture:** Relics go relic by relic (schema + code + tests per task, one migration at the end of Part A). Allocation becomes one domain function and one endpoint; a seeded generator plus an input hash makes a commit reproduce its preview or refuse with 409. The heatmap renders the preview; the PDF builder is a pure function fed by the same `canAssign` the heatmap uses.

**Tech Stack:** Next.js (app router), TypeScript, Prisma/PostgreSQL, Vitest + Testing Library, Playwright, jsPDF + jspdf-autotable, date-fns, zod.

**Spec:** `docs/superpowers/specs/2026-11-11-distribution-cleanup-design.md`

## Global Constraints

- Branch `feature/multi-environment-scoping`. Commit per task. Never push.
- Migrations: `prisma migrate diff` to generate, `prisma migrate deploy` to apply. Never `prisma migrate dev`. Seeding in the sandbox: `node --import tsx prisma/seed.ts` (the tsx CLI fails there).
- After every task: `npm run typecheck` and `npm run test` green. `npm run lint` green before the final task ends.
- Committed files and commit messages never mention local-only architecture docs or their tooling. A task that changes code under the distribution scope also updates the local `distribution` architecture document surgically (not committed) and runs its check.
- No feature exists twice: when a task replaces a UI, route or component, the old one is deleted in the same task.
- `desirabilityScore`, `requiredRoles` and `Role` stay.
- Date display: en-GB, 24-hour. `Sun 21 Jun`, `07:45`, `Sun 21 Jun 07:45–13:45`.
- Unlimited max shifts is `null` in every API payload and in TypeScript (`number | null`), never `Infinity` (it serialises to `null` anyway and breaks displays).
- Copy, verbatim: `"Data changed since preview, preview again"`, `"Algorithm can only run when trade status is Assigning"`, `"PREVIEW, not committed"`, `"Final distribution"`, `"Min shifts cannot exceed max shifts"`, `"Unassigned"`.

## Review Focus

1. **Data changes between preview and commit** (another admin edits a preference or books a cell): commit answers 409 with the exact copy and writes nothing. Pinned in Task 8.
2. **Trade status changes while a preview is open** (Assigning → Finalized): commit is refused by the status guard, the heatmap shows the error toast and leaves preview mode. Pinned in Tasks 8 and 9.
3. **No max configured:** analysis and heatmap show "of min+" / "∞", and the PDF prints "none" in its Max column, never `null` or `Infinity` text. Pinned in Tasks 7 and 11.
4. **Shift without a template** (Unassigned lane): label `"Unassigned"`, appears under an `"Unassigned"` heatmap filter option, matches no allocation rule, still gets filled by the optimizer. Pinned in Task 1.
5. **Scoped preview drops a member's current shifts:** cells show **dropped**, and commit deletes only the scoped members' assignments, never anyone else's. Pinned in Tasks 8 and 10.

---

## Part A: remove relics

### Task 1: Remove `ShiftType` (template replaces type)

**Files:**
- Create: `tests/unit/relic-guard.test.ts`
- Modify: `prisma/schema.prisma` (enum `ShiftType`; `Shift.type`; `ShiftTemplate.type`, `ShiftTemplate.allowedLanes`; the `@@index([type, priority])` becomes `@@index([priority])` until Task 2)
- Modify: `lib/validations/shift.ts`, `lib/validations/template.ts`, `lib/types/lane.ts` (delete `getLaneColor` and its map), `lib/utils/shift-display.ts`, `lib/algorithm/optimizer.ts`, `lib/algorithm/can-assign.ts`, `lib/algorithm/rule-validator.ts`, `lib/algorithm/types.ts`, `app/api/conflicts/route.ts`, `app/api/audit/rollback/route.ts` (type only; snapshot stripping is Task 4), `app/api/environments/[id]/distribution/analysis/route.ts`, `app/admin/events/[id]/distribution/components/AnalysisTable.tsx`, `app/admin/events/[id]/distribution/components/DistributionHeatmap.tsx`, `app/admin/setup/components/TemplateManager.tsx`, `app/admin/shifts/schedule/page.tsx`, `app/(routes)/app/calendar/page.tsx`, `components/features/SwapInterface/SwapInterface.tsx`, `components/features/ModifySlotDialog/ModifySlotDialog.tsx`, `components/features/TemplatePalette/TemplatePalette.tsx`, `components/features/ConflictWizard/ConflictWizard.tsx`, `prisma/seed.ts`
- Delete: `lib/utils/lane-validation.ts`, `tests/lane-validation.test.ts`
- Test fixtures: every test the typecheck flags (`tests/unit/algorithm/helpers.ts` `makeShift` drops `type`, etc.)

**Interfaces:**
- Produces: `RELIC_TERMS: string[]` in the guard test, which later tasks extend.
- Produces: `getShiftLabel(shift: { template?: { name: string } | null }): string` in `lib/utils/shift-display.ts` → template name or `"Unassigned"`. Every former `type`-based label uses it.
- Produces: rule key `shift.templateId` (nullable). `canAssign`, `enforceBalanceReservation`, `getRuleFilterExclusionReason` and the reservation loop in `runAssignmentAlgorithm` receive `shift.templateId`; a `null` key matches no rule.
- Produces: analysis member field `byTemplate: Record<string, number>` keyed by template name (`"Unassigned"` for none), replacing `byType`.

- [ ] **Step 1: Write the guard test.** It walks `app`, `components`, `lib`, plus `prisma/schema.prisma` and `prisma/seed.ts`, skipping `node_modules`, `prisma/migrations` and its own file, and asserts no file contains any `RELIC_TERMS` entry as a whole word. Start with `["ShiftType", "MOBILE_TEAM", "STATIONARY", "allowedLanes", "getLaneColor"]`. Failure message lists `file:line` per hit.
- [ ] **Step 2: Run it.** `npx vitest run tests/unit/relic-guard.test.ts` → FAIL listing the current hits.
- [ ] **Step 3: Write failing behaviour tests.**
  - `tests/unit/shift-display.test.ts`: `getShiftLabel({ template: { name: "Mobile Night" } })` → `"Mobile Night"`; `getShiftLabel({ template: null })` → `"Unassigned"`.
  - `tests/unit/algorithm/can-assign.test.ts`: a FILTER rule with `shiftType: "tpl-1"` blocks a non-matching member on a shift with `templateId: "tpl-1"` and does not apply to a shift with `templateId: null`.
  - `tests/unit/algorithm/optimizer.test.ts`: a template-less shift with capacity 1 and one eligible member gets filled.
  - `app/admin/events/[id]/distribution/__tests__/DistributionHeatmap.test.tsx`: the type filter lists template names plus `"Unassigned"` (for a template-less shift) and never a raw enum value.
- [ ] **Step 4: Edit the schema, then `npx prisma generate`.**
- [ ] **Step 5: Remove every use.** Forms lose their "Shift Type" select (the schedule page keeps its template picker). Lane colour comes from template `color` / `getPaletteColor`. Swap and heatmap filters key on `templateId` (value `"unassigned"` for `null`) and show `getShiftLabel`. Analysis builds `byTemplate`. Seed templates keep their names. Fix fixtures the typecheck flags.
- [ ] **Step 6: Verify.** `npm run typecheck && npm run test` → both green, guard PASS.
- [ ] **Step 7: Commit.** `git commit -m "refactor: replace shift type with the shift template everywhere"`

### Task 2: Remove `ShiftPriority`; minimum counts all shifts

**Files:**
- Modify: `prisma/schema.prisma` (enum `ShiftPriority`, `Shift.priority`, `ShiftTemplate.priority`, drop the remaining index), `lib/validations/shift.ts`, `lib/validations/template.ts`, `lib/algorithm/validator.ts`, `lib/algorithm/optimizer.ts`, `lib/domain/allocation.ts`, `app/api/shifts/from-scheduled/[scheduledId]/route.ts`, `app/api/conflicts/route.ts`, `app/api/audit/rollback/route.ts` (type only), `app/admin/shifts/schedule/page.tsx`, `app/admin/setup/components/TemplateManager.tsx`, `components/features/ModifySlotDialog/ModifySlotDialog.tsx`, `components/features/TemplatePalette/TemplatePalette.tsx`, `components/features/SwapInterface/SwapInterface.tsx`, `components/features/LaneCalendar/hooks/useCanvasActions.ts`, `app/(routes)/app/calendar/page.tsx`, `app/(routes)/app/calendar/components/MyShiftsList.tsx`, `prisma/seed.ts`, `tests/unit/relic-guard.test.ts`

**Interfaces:**
- Produces: `validateMinimumShifts(memberId: string, state: AssignmentState, minShifts: number): ConstraintViolation | null`, counting all of the member's shifts in `state.memberShifts`. Message: `` `Member has ${n} shifts, minimum is ${min}` ``.
- Produces: `runAssignmentAlgorithm` `eventConfig` without `coreShifts`.

- [ ] **Step 1:** Add `"ShiftPriority"`, `"CORE"`, `"BUFFER"` to `RELIC_TERMS`. Run the guard → FAIL.
- [ ] **Step 2:** In `tests/unit/algorithm/validator.test.ts`, replace the core-shift cases: a member with 1 shift and `minShifts` 2 → violation with the message above; with 2 shifts → `null`; `minShifts` 0 and 0 shifts → `null`.
- [ ] **Step 3:** Run → FAIL (signature).
- [ ] **Step 4:** Edit the schema, `npx prisma generate`, then remove every use. `loadAllocationContext` drops `coreShifts`.
- [ ] **Step 5:** `npm run typecheck && npm run test` → green.
- [ ] **Step 6:** `git commit -m "refactor: remove shift priority; minimum shifts counts every shift"`

### Task 3: Remove `isTemplate`, `autoAssignUnfilled`, `experienceLevel`

**Files:**
- Modify: `prisma/schema.prisma` (`Shift.isTemplate`, `EnvironmentConfig.autoAssignUnfilled`, `TeamMember.experienceLevel`, enum `ExperienceLevel`), `lib/validations/shift.ts`, `lib/validations/event-config.ts`, `lib/validations/team-member.ts`, `app/api/environments/[id]/config/route.ts`, `app/api/environments/route.ts`, `app/api/audit/rollback/route.ts` (types and `isValidExperienceLevel` deleted), `app/admin/team/components/MemberManagement.tsx`, `app/admin/team/components/MemberListByEvent.tsx`, `app/(routes)/app/identity/components/MemberList.tsx`, `components/features/Identity/ProfileDetailCard.tsx`, `lib/hooks/useMemberContext.ts`, `prisma/seed.ts`, `tests/unit/algorithm/helpers.ts`, `tests/unit/relic-guard.test.ts`

- [ ] **Step 1:** Add `"isTemplate"`, `"autoAssignUnfilled"`, `"ExperienceLevel"`, `"experienceLevel"` to `RELIC_TERMS`. Guard → FAIL.
- [ ] **Step 2:** Edit the schema, `npx prisma generate`, remove every use (form fields, list columns, zod fields, route payloads, fixtures).
- [ ] **Step 3:** `npm run typecheck && npm run test` → green, guard PASS.
- [ ] **Step 4:** `git commit -m "refactor: remove unused isTemplate, autoAssignUnfilled and experience level"`

### Task 4: Audit rollback tolerates pre-migration snapshots

**Files:**
- Modify: `app/api/audit/rollback/route.ts`
- Test: `tests/unit/api/audit-rollback-relics.test.ts`

**Interfaces:**
- Produces: `stripRemovedFields<T extends Record<string, unknown>>(snapshot: T): Omit<T, "type" | "priority" | "isTemplate" | "experienceLevel" | "autoAssignUnfilled">`, exported from the route module's sibling `app/api/audit/rollback/strip-removed-fields.ts`.

- [ ] **Step 1: Failing tests.** `stripRemovedFields({ id: "s1", type: "MOBILE_TEAM", priority: "CORE", isTemplate: false, startTime: "x" })` equals `{ id: "s1", startTime: "x" }`. A route-level test (prisma mocked as in `tests/unit/api/access-assignments.test.ts`) rolls back a shift UPDATE whose `before` holds `type` and `priority` and asserts `prisma.shift.update` receives `data` without them, and the response is 200.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement and apply it to every snapshot the route writes (shift create/update/delete restore, member restore).
- [ ] **Step 4:** Run → PASS; `npm run typecheck`.
- [ ] **Step 5:** `git commit -m "fix: audit rollback drops fields removed from the schema"`

### Task 5: One migration for Part A

**Files:**
- Create: `prisma/migrations/20261111120000_remove_relics/migration.sql`

- [ ] **Step 1: Ask the user to start the database container** (the sandbox cannot run `docker start`). Wait for confirmation.
- [ ] **Step 2: Generate.** `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script > prisma/migrations/20261111120000_remove_relics/migration.sql`. If no shadow URL is configured, use `--from-schema-datasource prisma/schema.prisma` against the dev database at the pre-change commit instead, and say which was used.
- [ ] **Step 3: Review the SQL by hand.** Expected content only: drop index on `Shift(type, priority)`; drop columns `Shift.type`, `Shift.priority`, `Shift.isTemplate`, `ShiftTemplate.type`, `ShiftTemplate.allowedLanes`, `ShiftTemplate.priority`, `EnvironmentConfig.autoAssignUnfilled`, `TeamMember.experienceLevel`; `DROP TYPE "ShiftType"`, `"ShiftPriority"`, `"ExperienceLevel"`. Anything else stops the task.
- [ ] **Step 4: Apply.** `npx prisma migrate deploy` → "1 migration applied". `npx prisma migrate status` → up to date.
- [ ] **Step 5: Seed.** `node --import tsx prisma/seed.ts` → completes without error.
- [ ] **Step 6: Pre-deploy query, recorded in the commit message body:** `SELECT "environmentId", "allocationRules" FROM "EnvironmentConfig"`, then list rules whose `shiftType` is not a `ShiftTemplate.id`. Expected on dev: none.
- [ ] **Step 7:** `git commit -m "feat: migration removing shift type, priority and unused fields"`

## Part B: one distribution flow

### Task 6: Shared date formatting

**Files:**
- Create: `lib/utils/date-format.ts`, `tests/unit/date-format.test.ts`
- Modify: `app/admin/events/[id]/distribution/components/DistributionHeatmap.tsx:327-356`, `lib/contexts/EnvironmentContext.tsx:160-170`, `app/(routes)/app/identity/components/EnvironmentSelectionStep.tsx:30-36`

**Interfaces:**
- Produces: `formatDay(d: Date | string): string`, `formatTime(d: Date | string): string`, `formatRange(start: Date | string, end: Date | string): string` (date-fns with `enGB` locale; `formatRange` shows the end time only).

- [ ] **Step 1: Failing tests** (`TZ` pinned via `process.env.TZ = "UTC"` at file top): `formatDay("2026-06-21T07:45:00Z")` → `"Sun 21 Jun"`; `formatTime(...)` → `"07:45"`; `formatRange("2026-06-21T07:45:00Z", "2026-06-21T13:45:00Z")` → `"Sun 21 Jun 07:45–13:45"`. Heatmap test: header shows `"Sun 21 Jun"` and no `"6/21"`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; replace the three call sites. `grep -rn '"en-US"\|getMonth() + 1' app components lib` → no hits.
- [ ] **Step 4:** Run → PASS; typecheck.
- [ ] **Step 5:** `git commit -m "fix: one en-GB date format for heatmap and trade dates"`

### Task 7: Shift limits end to end

**Files:**
- Create: `lib/domain/shift-limits.ts`, `tests/unit/domain/shift-limits.test.ts`
- Modify: `lib/validations/event-config.ts`, `app/api/environments/[id]/config/route.ts`, `lib/domain/allocation.ts`, `app/api/environments/[id]/distribution/analysis/route.ts`, `app/admin/events/[id]/distribution/components/AnalysisTable.tsx`, `app/admin/events/[id]/distribution/components/DistributionHeatmap.tsx` (`canAssignConfig`), `app/admin/team/components/DistributionSettings.tsx`
- Test: `tests/unit/validations/event-config.test.ts`, `app/admin/events/[id]/distribution/__tests__/AnalysisTable.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export interface ShiftLimits { minShifts: number; maxShifts: number | null; minRestHours: number }
  export function resolveShiftLimits(
    config: { minShiftsPerPerson?: number | null; balanceThresholds?: unknown } | null | undefined,
  ): ShiftLimits
  ```
  Defaults `2`, `null`, `8`. Call sites pass `maxShifts ?? Infinity` to `canAssign`.
- Produces: analysis member shape `{ id, alias, avatarId, assignedCount, minShifts, maxShifts: number | null, byTemplate, attributes, violations }`.

- [ ] **Step 1: Failing tests.**
  - `resolveShiftLimits(null)` → `{ minShifts: 2, maxShifts: null, minRestHours: 8 }`.
  - `resolveShiftLimits({ minShiftsPerPerson: 0, balanceThresholds: { maxShiftsPerPerson: 5, minRestHours: 10 } })` → `{ 0, 5, 10 }`.
  - The event-config schema rejects `{ minShiftsPerPerson: 6, balanceThresholds: { maxShiftsPerPerson: 5 } }` with an issue at path `["minShiftsPerPerson"]` and message `"Min shifts cannot exceed max shifts"`; accepts min 0 with no max.
  - AnalysisTable renders the header columns `Member`, `Assigned`, `Violations` only; a row with `assignedCount 3, minShifts 2, maxShifts 5` shows `3 of 2–5`; with `maxShifts null` it shows `3 of 2+`.
  - The settings component sends `minShiftsPerPerson` in its PUT body and shows the zod message under the min field on a 400.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. The allocation service, the analysis route and the heatmap read limits only through `resolveShiftLimits`. Delete the `|| 2`, `?? 0`, `|| 12` fallbacks. The settings form gains "Min shifts per person" next to "Max shifts per person" (max empty = unlimited).
- [ ] **Step 4:** Run → PASS; typecheck.
- [ ] **Step 5:** `git commit -m "feat: configurable min and max shifts per person, read in one place"`

### Task 8: Deterministic allocation and one endpoint

**Files:**
- Create: `lib/algorithm/random.ts`, `lib/domain/allocation-hash.ts`, `tests/unit/algorithm/random.test.ts`, `tests/unit/domain/allocation-run.test.ts`
- Modify: `lib/algorithm/optimizer.ts` (`shuffle(items, random)`), `lib/domain/allocation.ts`, `app/api/assignments/route.ts`, `lib/domain/route-scopes.ts` (if body parsing needs `scope`), `tests/unit/api/access-environments.test.ts`, `tests/unit/api/access-assignments.test.ts`
- Delete: `app/api/environments/[id]/assignments/preview/route.ts`, `app/api/environments/[id]/assignments/redistribute/route.ts`

**Interfaces:**
- Produces `lib/algorithm/random.ts`: `createRandom(seed: number): () => number` (mulberry32), `newSeed(): number` (uint32 from `crypto.getRandomValues`).
- Produces: `runAssignmentAlgorithm` `eventConfig.random?: () => number` (default `Math.random`), used by both shuffles.
- Produces `lib/domain/allocation-hash.ts`: `computeInputHash(input: AllocationHashInput): string`. SHA-256 hex of canonical JSON (object keys sorted, arrays sorted by `id`, dates as ISO strings) over: shifts `{id, startTime, endTime, capacity, templateId}`, member ids, preferences `{teamMemberId, shiftId, wantLevel}`, current trade assignments `{teamMemberId, shiftId}`, member attributes, cross-trade assignments `{memberId, shiftId}`, the `ShiftLimits`, `algorithmWeights`, `allocationRules`, and `scope`.
- Produces in `lib/domain/allocation.ts` (replacing `runAllocation(id, dryRun)` and `redistributeScoped`):
  ```ts
  export interface AllocationScope { memberIds: string[] }
  export interface AllocationPreview {
    dryRun: true; scope: AllocationScope | null; seed: number; inputHash: string;
    assignments: { shiftId: string; teamMemberId: string; role: string }[];
    violations: Violation[]; ruleMatchSummaries: string[];
    memberAliases: Record<string, string>;
    shiftCoverage: Record<string, { assigned: number; capacity: number }>;
  }
  export interface AllocationCommit { dryRun: false; scope: AllocationScope | null; seed: number; assignments: Assignment[]; violations: Violation[] }
  export function runAllocation(
    environmentId: string,
    options: { dryRun: boolean; scope?: AllocationScope; seed?: number; inputHash?: string },
  ): Promise<AllocationPreview | AllocationCommit>
  ```
  A commit without `seed` or `inputHash` throws `BadRequestError("A commit needs the seed and inputHash of a preview")`. A hash mismatch throws `ConflictError("Data changed since preview, preview again")` (→ 409 via `withErrorHandling`). With a scope, only scoped members are allocated and only their trade assignments are replaced.
- Produces: `POST /api/assignments` body `{ environmentId, dryRun: boolean, scope?: { memberIds: string[] }, seed?: number, inputHash?: string }` (zod-validated) for algorithm runs; the `assignments: [...]` manual branch is unchanged. Every commit writes an `ASSIGNMENT_RUN` audit with `{ assignmentsCount, violations, scope, seed }`.

- [ ] **Step 1: Failing tests.**
  - `random.test.ts`: two generators from seed 42 yield the same first 5 values; seeds 42 and 43 differ.
  - `optimizer.test.ts`: same members, shifts and `random: createRandom(7)` twice → deep-equal assignments.
  - `allocation-run.test.ts` (prisma and repositories mocked like `tests/unit/api/access-assignments.test.ts`):
    - a preview returns `seed`, a 64-char `inputHash` and writes nothing (`assignment.deleteMany` and `create` not called);
    - a commit with that seed and hash creates exactly the previewed `(teamMemberId, shiftId)` pairs;
    - a commit after a preference changed in the mock → rejects with `ConflictError` and message `"Data changed since preview, preview again"`, no writes;
    - a commit without a seed → `BadRequestError`;
    - a scoped commit calls `deleteMany` with `teamMemberId: { in: scope.memberIds }` and the trade filter;
    - a commit while status is FINALIZED → the status guard error, no writes.
  - Access tables: remove the preview and redistribute rows; the assignments POST row stays `envAdmin`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Delete the two routes.
- [ ] **Step 4:** Run → PASS; typecheck (the old callers in the UI break; Task 9 replaces them, so in this task keep them compiling by pointing `DistributionControlCenter`, `DistributionHeatmap` and `DistributionSettings` at the new body shape. Their UI changes come in Task 9).
- [ ] **Step 5:** Update the local distribution architecture document (flows: one endpoint, seed/hash gate) and run its check.
- [ ] **Step 6:** `git commit -m "feat: commit reproduces its preview or refuses; one allocation endpoint"`

### Task 9: One UI flow in the heatmap tab

**Files:**
- Move: `app/admin/events/[id]/distribution/components/*`, `hooks/*` and their `__tests__` → `app/admin/team/components/distribution/` (same file names; `git mv`)
- Delete: `app/admin/events/[id]/distribution/page.tsx`, `components/features/AlgorithmResultsModal.tsx`, `components/features/__tests__/AlgorithmResultsModal.mobile.test.tsx`, `app/admin/team/components/distribution/RedistributeOverlay.tsx`, `app/admin/team/components/__tests__/DistributionSettings.confirmDialog.test.tsx` (its subject is deleted)
- Modify: `app/admin/team/page.tsx`, `app/admin/team/__tests__/TeamPage.heatmap-tab.test.tsx`, `app/admin/team/components/DistributionSettings.tsx` (remove Preview/Run buttons, run confirm, status note, `AlgorithmResultsModal`), `app/admin/team/components/distribution/DistributionControlCenter.tsx`, `DistributionHeatmap.tsx`
- Create: `app/admin/team/components/distribution/hooks/useAllocationPreview.ts`
- Test: `app/admin/team/components/distribution/__tests__/DistributionControlCenter.flow.test.tsx`

**Interfaces:**
- Consumes: `AllocationPreview`, the Task 8 endpoint.
- Produces: `useAllocationPreview(environmentId: string): { preview: AllocationPreview | null; isBusy: boolean; error: string | null; runPreview(scope?: AllocationScope): Promise<void>; commit(): Promise<boolean>; discard(): void }`. `commit` posts `{ dryRun: false, seed, inputHash, scope }`, on a 409 or a status error sets `error` to the server message, shows it as a toast and discards the preview.
- Produces: `DistributionHeatmap` props `{ environmentId; preview: AllocationPreview | null; selectedMemberIds: Set<string>; onSelectedMemberIdsChange(ids: Set<string>): void; highlightMemberId; onMemberSelect }`. Member selection state lifts to the control center.

- [ ] **Step 1: Failing tests** (`DistributionControlCenter.flow.test.tsx`, fetch mocked):
  - status `PLANNING` → "Preview all" disabled and the text `"Algorithm can only run when trade status is Assigning"` visible; "Export PDF" enabled.
  - status `ASSIGNING`, no selection → button "Preview all" posts `{ dryRun: true }` without `scope`; with two members ticked the button reads "Preview 2 selected" and posts `scope.memberIds` of both.
  - after a preview, "Commit preview" posts the returned `seed` and `inputHash`; "Discard" clears the preview without a request.
  - a 409 on commit shows `"Data changed since preview, preview again"` and returns to the non-preview toolbar; a status-guard error on commit shows the server message the same way.
  - Team page test: the settings tab has no "Preview Assignment" or "Run Assignment" button.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement the move, the deletions and the hook. `grep -rn "AlgorithmResultsModal\|RedistributeOverlay\|events/\[id\]/distribution\|redistributeScoped" app components lib tests` → no hits.
- [ ] **Step 4:** Run → PASS; typecheck.
- [ ] **Step 5:** Update the local distribution architecture document (building blocks, code map, Sources) and run its check and sync.
- [ ] **Step 6:** `git commit -m "refactor: one preview and commit flow in the heatmap tab"`

### Task 10: Render the preview in the heatmap

**Files:**
- Modify: `app/admin/team/components/distribution/hooks/useCellState.ts`, `HeatmapCell.tsx`, `DistributionHeatmap.tsx`
- Create: `app/admin/team/components/distribution/PreviewSummaryBar.tsx`
- Test: `app/admin/team/components/distribution/hooks/__tests__/useCellState.test.ts`, `__tests__/DistributionHeatmap.test.tsx`

**Interfaces:**
- Produces: `CellState` adds `"proposed" | "dropped" | "kept"`. `derivePreviewCellState(isAssignedNow: boolean, isInPreview: boolean, inScope: boolean): "proposed" | "dropped" | "kept" | null` (`null` = not in scope or neither → fall back to `deriveCellState`).
- Produces: `PreviewSummaryBar` props `{ preview: AllocationPreview; shiftCount: number; onCommit(): void; onDiscard(): void; onExportPdf(): void; isBusy: boolean }`. It shows `filled x/y`, open slots, the violation `detail` list and the rule summaries.

- [ ] **Step 1: Failing tests.**
  - `derivePreviewCellState(false, true, true)` → `"proposed"`; `(true, false, true)` → `"dropped"`; `(true, true, true)` → `"kept"`; `(true, false, false)` → `null`.
  - Heatmap with a preview proposing member A on shift 1 and dropping member B's current shift 2: A×1 cell has `data-state="proposed"`, B×2 has `data-state="dropped"`; a member outside the scope keeps their normal state; clicking any cell sends no request; member checkboxes are disabled; the summary bar shows `filled 1/2` and each violation detail.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Distinct, labelled styles per state (title text: "proposed by preview", "dropped by preview", "kept by preview").
- [ ] **Step 4:** Run → PASS; typecheck.
- [ ] **Step 5:** `git commit -m "feat: heatmap shows what a preview would change"`

### Task 11: One distribution PDF

**Files:**
- Create: `lib/domain/distribution-report.ts`, `tests/unit/domain/distribution-report.test.ts`
- Modify: `lib/utils/export.ts` (delete `exportDistributionAnalysisToPDF`, add `exportDistributionReport`), `tests/export.test.ts`, `app/admin/team/components/distribution/AnalysisTable.tsx` (remove its Export button), `DistributionHeatmap.tsx` (header button "Export PDF"), `PreviewSummaryBar.tsx` (wires `onExportPdf`)

**Interfaces:**
- Produces (pure, no jsPDF):
  ```ts
  export interface DistributionReport {
    mode: "preview" | "final"; tradeName: string; generatedAt: Date; seed: number | null;
    summary: { filled: number; capacity: number; openSlots: number; violationsByKind: Record<string, number> };
    days: { day: string; shifts: {
      label: string; time: string; members: string[]; filled: number; capacity: number;
      eligibleUnassigned: string[]; blockedByReason: Record<string, number>;
    }[] }[];
    members: { alias: string; assigned: number; minShifts: number; maxShifts: number | null; violations: string[] }[];
  }
  export function buildDistributionReport(input: {
    mode: "preview" | "final"; tradeName: string; heatmap: HeatmapData;
    preview: AllocationPreview | null; limits: ShiftLimits; now: Date;
  }): DistributionReport
  ```
  `HeatmapData` is exported from `DistributionHeatmap.tsx` (move the interface to `app/admin/team/components/distribution/types.ts`). Eligibility per open shift runs `canAssign` against the final or the proposed assignment state. Labels use `getShiftLabel`; `day` uses `formatDay`, `time` uses `formatRange` minus the day.
- Produces: `exportDistributionReport(report: DistributionReport): void` (jsPDF): header (trade name; `"PREVIEW, not committed"` + `Seed: n`, or `"Final distribution"`; generated time), summary, one table per day (`Shift`, `Time`, `Members`, `Filled`, `Open: eligible / blocked`), members table (`Member`, `Assigned`, `Min`, `Max`, `Violations`; `Min` and `Max` are separate columns, and a null max prints `none`).

- [ ] **Step 1: Failing tests.**
  - Build a report from a two-shift fixture (one full, one with 1 open slot), three members (one eligible but unassigned, one blocked by `time_conflict`): `summary` equals `{ filled: 2, capacity: 3, openSlots: 1, ... }`; the open shift's `eligibleUnassigned` equals `["C"]` and `blockedByReason` equals `{ time_conflict: 1 }`.
  - Preview mode with a proposal: `members` lists proposed names, `seed` is set; final mode uses current assignments and `seed` is `null`.
  - A member with `maxShifts: null` has Assigned as the bare count and `"none"` in the Max column in the members table rows produced by `exportDistributionReport` (assert on the autoTable body passed to a mocked `autoTable`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; delete the old export and its tests.
- [ ] **Step 4:** Run → PASS; typecheck.
- [ ] **Step 5:** Update the local distribution architecture document (PDF export block) and run its check.
- [ ] **Step 6:** `git commit -m "feat: one distribution PDF for preview and final, with open-shift eligibility"`

## Part C: small UX

### Task 12: Inline emoji picker and wider create-member modal

**Files:**
- Modify: `components/ui/EmojiPicker.tsx:100-115`, `app/admin/team/components/MemberListByEvent.tsx:389`
- Test: `components/ui/__tests__/EmojiPicker.test.tsx`

- [ ] **Step 1: Failing test.** Opening the picker renders the panel without the `absolute` class (it sits in normal flow, e.g. `mt-2 w-full`); selecting an emoji closes it and calls `onChange`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; the create-member card becomes `max-w-xl`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** `git commit -m "fix: avatar picker expands inline instead of overflowing the modal"`

### Task 13: One attribute prompt

**Files:**
- Modify: `app/admin/team/components/MemberListByEvent.tsx` (delete the inline "Trade Attributes" modal at lines 410-460 and its state; render `AttributePromptModal`), `components/features/Identity/AttributePromptModal.tsx` (only if its props lack something the admin flow needs)
- Test: `app/admin/team/components/__tests__/MemberListByEvent.attributes.test.tsx`

- [ ] **Step 1:** Read `AttributePromptModal`'s props and its two current hosts; write down whether the admin flow (skip, save, reload members) fits them unchanged.
- [ ] **Step 2: Failing test.** After creating a member in a trade with attribute definitions, the dialog rendered is `AttributePromptModal` (assert its heading text), "Skip" closes it and reloads members, "Save" posts each value.
- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run → PASS; typecheck.
- [ ] **Step 6:** `git commit -m "refactor: admin member creation reuses the attribute prompt"`

### Task 14: Availability window defaults to the trade

**Files:**
- Modify: `components/features/Identity/AttributeValueField.tsx`, `components/features/Identity/AttributePromptModal.tsx`, `app/(routes)/app/identity/components/CreateProfileForm.tsx`, `components/features/Identity/ProfileDetailCard.tsx`, and the hosts that render these (`app/(routes)/app/identity/page.tsx`, `components/layout/MemberEnvironmentSwitcher.tsx`, `app/admin/team/components/MemberListByEvent.tsx`)
- Test: `components/features/Identity/__tests__/AttributeValueField.test.tsx`

**Interfaces:**
- Produces: `AttributeValueField` prop `tradeWindow?: { start: string; end: string }` (ISO). "Add availability window" uses it; without it, both ends are now (current behaviour). The other three components take the same optional prop and pass it down; hosts read `startDate`/`endDate` from the environment they already have (`useEnvironmentContext` or the loaded environment).

- [ ] **Step 1: Failing test.** With `tradeWindow={{ start: "2026-06-19T10:00:00.000Z", end: "2026-06-22T18:00:00.000Z" }}`, clicking "Add availability window" emits a value whose first window is `{ arriveAfter: start, leaveBefore: end }`. Without the prop, both values are within 1 s of now.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement and thread the prop through every host listed.
- [ ] **Step 4:** Run → PASS; typecheck.
- [ ] **Step 5:** `git commit -m "fix: new availability windows default to the trade's dates"`

## Final

### Task 15: Gates, end-to-end and docs

**Files:**
- Modify: `tests/e2e/critical-flows.spec.ts` (or a new `tests/e2e/distribution.spec.ts`)
- Modify (local, not committed): the distribution architecture document

- [ ] **Step 1: E2E.** On the seeded trade in status ASSIGNING: open Team → Availability Heatmap → "Preview all" → a cell shows `data-state="proposed"` → "Export PDF" triggers a download whose name contains `Preview` → "Commit preview" → the proposed cell becomes assigned and the analysis table updates.
- [ ] **Step 2:** Ask the user to start the stack (`docker compose up -d`, `npm run dev`) if it is down.
- [ ] **Step 3:** Run the gates through the build-runner agent: typecheck, unit, lint, e2e. All PASS, or each failure listed with its output.
- [ ] **Step 4:** Architecture document verify mode: anchors resolve, `check` and `sync --check` exit 0, reverse check clean; then stamp.
- [ ] **Step 5:** `git commit -m "test: e2e for preview, PDF and commit"`
- [ ] **Step 6:** Tick the covered items in `docs/superpowers/TODO.txt` only if the user asks; report the outcome per TODO item instead.
