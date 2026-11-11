# Distribution cleanup and relic removal

**Date:** 2026-11-11
**Branch:** `feature/multi-environment-scoping`
**Source:** `docs/superpowers/TODO.txt` (2026-11-11 round)

## Goal

Make the distribution workflow honest and single-path, and remove schema relics that no longer carry logic. An environment admin previews an allocation, sees exactly what it would do in the heatmap and in a PDF, and commits exactly that result. No feature exists twice.

## Principles

- **One flow per concern.** Where two UIs or two routes do the same thing, one is deleted, not kept in sync.
- **No relics.** A stored field with no logic behind it is removed, along with its forms, validation and fixtures.
- **Nothing silent.** A preview is visible. A commit writes what the preview showed, or refuses.
- **Don't break things.** Every removal step ends with typecheck, unit tests and the relic guard green.

## TODO items covered

| TODO item | Part |
|---|---|
| Create-member modal too small | C1 |
| Dry Run is stale and shows nothing; a dry run should be visible, e.g. as PDF | B1, B3 |
| US date format in the heatmap ("Sun 6/21") | B4 |
| "Min / Max" columns that cannot be set | B2 |
| Availability window defaults to now | C3 |
| `MOBILE_TEAM` still in the type filter | A |
| PDF scoped to shifts needing allocation and eligible members | B3 |

## Part A: remove relics

### What goes

| Relic | Where it lives |
|---|---|
| `enum ShiftType` (`MOBILE_TEAM`, `STATIONARY`, `SUPER`, `BUFFER`, `EXTENDED`) | `Shift.type`, `ShiftTemplate.type`, `ShiftTemplate.allowedLanes`, index `[type, priority]` |
| `enum ShiftPriority` (`CORE`, `BUFFER`) | `Shift.priority`, `ShiftTemplate.priority` |
| `Shift.isTemplate` | zod default only |
| `EnvironmentConfig.autoAssignUnfilled` | config route, environment creation, zod |
| `enum ExperienceLevel` and `TeamMember.experienceLevel` | member forms, member lists, team-member validation, audit rollback |

`desirabilityScore` **stays**. It is meant to feed fair distribution of liked and disliked shifts later (backlog, low priority) and is out of scope here.

`requiredRoles` and `Role` **stay**. The optimizer fills role slots from them.

### Replacement concept

The **shift template** replaces the shift type everywhere:

- **Label:** `template.name`, or `"Unassigned"` for a shift without a template (replaces `type.replace(/_/g, " ")` in `lib/utils/shift-display.ts` and the inline variants).
- **Rule key:** allocation rules already store a template id in `shiftType`. Eligibility, balance reservation and rule summaries match on `shift.templateId` only; a shift without a template matches no rule.
- **Filters:** the heatmap and swap type filters list templates by name.
- **Colour:** template `color` and the palette. `getLaneColor` and its type-to-colour map are deleted.
- **Analysis:** `byType` becomes `byTemplate` (template name).

### Code touched (non-exhaustive, the guard test is the completeness check)

- Forms: schedule page shift form (type and priority selects), `TemplateManager`, `ModifySlotDialog`, `TemplatePalette`, calendar page shift construction, `MemberManagement` and `MemberListByEvent` experience level.
- Validation: `lib/validations/shift.ts`, `template.ts`, `event-config.ts`, `team-member.ts`.
- Routes: shifts, templates, from-scheduled, config, environments, conflicts and conflict resolve, shift cleanup.
- Algorithm: `optimizer.ts`, `can-assign.ts`, `rule-validator.ts`, `types.ts`, `validator.ts` (`validateMinimumShifts` loses `coreShifts`, see B2).
- Dead code deleted: `lib/utils/lane-validation.ts` (imported only by tests) and its tests, `getLaneColor`.
- Seed: templates keep their names and lose `type`, `allowedLanes`, `priority`.

### Audit rollback

`app/api/audit/rollback/route.ts` restores shift and member snapshots. Old audit entries still contain `type`, `priority` and `experienceLevel`. Rollback must **drop** those keys from a snapshot before writing, not fail on them. A unit test covers a rollback of a pre-migration snapshot.

### Migration

1. Generate the SQL offline with `prisma migrate diff` (from the current migrations to the edited schema) into a new migration folder. Review it by hand: it drops the columns, the index, then the three enum types.
2. Apply with `prisma migrate deploy`. Never `migrate dev`.
3. Data loss is intended: no dropped column feeds any logic.

**Pre-deploy check (not migration logic):** in a database that predates templates, `EnvironmentConfig.allocationRules` may hold an enum name such as `"MOBILE_TEAM"` as `shiftType`. Such a rule silently matches nothing after this change. Before deploying to a non-dev database, query for rules whose `shiftType` is not an existing template id and fix them by hand.

### Guard

A unit test scans `app`, `components`, `lib`, `prisma/schema.prisma` and `prisma/seed.ts` and fails on `ShiftType`, `ShiftPriority`, `MOBILE_TEAM`, `allowedLanes`, `isTemplate`, `autoAssignUnfilled`, `ExperienceLevel` and `experienceLevel`. Historical migration SQL and the guard test's own file are excluded.

## Part B: one distribution flow

### B1. Preview and commit

**Single home.** The Team page's heatmap tab is the only place that previews or runs the algorithm. The settings tab only edits and saves settings.

**Deleted:**

- Settings tab: Preview Assignment, Run Assignment, the run confirm dialog.
- `components/features/AlgorithmResultsModal.tsx`.
- `RedistributeOverlay`.
- The page `app/admin/events/[id]/distribution/page.tsx` (no link points to it).
- Routes `app/api/environments/[id]/assignments/preview` and `.../assignments/redistribute`.

**Moved:** the remaining distribution components and the cell-state hook move from `app/admin/events/[id]/distribution/` to `app/admin/team/components/distribution/`, beside their only host.

**One endpoint.** `POST /api/assignments` handles algorithm runs:

```ts
{ environmentId: string;
  dryRun: boolean;
  scope?: { memberIds: string[] };   // absent = whole trade
  seed?: number;                      // required when dryRun is false
  inputHash?: string }                // required when dryRun is false
```

Manual bookings (`assignments: [...]`) stay on the same route, unchanged.

**One domain function.** `runAllocation` and `redistributeScoped` merge into one `runAllocation(environmentId, { scope, dryRun, seed, inputHash })`. With a scope, only the scoped members are allocated and only their assignments are replaced, as `redistributeScoped` does today.

**Determinism.** The optimizer's `shuffle` takes an injected seeded generator (a small `mulberry32` in `lib/algorithm/random.ts`) instead of `Math.random`.

- A preview draws a fresh 32-bit seed on the server and returns it with `inputHash`, a SHA-256 of the canonical JSON of the allocation inputs: shifts (id, times, capacity, template), members, preferences, current assignments, member attributes, cross-trade assignments, config and scope.
- A commit recomputes `inputHash`. If it differs, the route answers `409` with "Data changed since preview, preview again" and writes nothing. Otherwise it reruns with the seed, which reproduces the preview exactly, and writes it in one transaction.
- A commit without `seed` and `inputHash` is rejected with `400`. There is no blind run.
- Every commit, scoped or not, writes an `ASSIGNMENT_RUN` audit entry including the scope and seed.

**Preview payload:** `assignments`, `violations`, `ruleMatchSummaries`, `memberAliases`, `shiftCoverage`, `scope`, `seed`, `inputHash`.

**Heatmap while a preview is active:**

- New cell states from comparing the preview with current assignments: **proposed** (in the preview, not booked now), **dropped** (booked now, not in the preview), **kept** (both). Members outside the scope show their current state unchanged.
- A summary bar above the grid: shifts filled x/y, open slots, the violation list, rule summaries.
- Actions: **Commit preview**, **Discard**, **Export PDF (Preview)**.
- Cell clicks and member selection are disabled while previewing.

**Toolbar outside a preview:** **Preview all**. With members ticked: **Preview N selected**. Both are enabled only when `canRunAlgorithm(status)` is true; otherwise disabled, with the note "Algorithm can only run when trade status is Assigning". **Export PDF (Final)** is always enabled.

### B2. Shift limits

- `resolveShiftLimits(config)` in `lib/domain/shift-limits.ts` returns `{ minShifts, maxShifts, minRestHours }` from `EnvironmentConfig.minShiftsPerPerson` and `balanceThresholds.maxShiftsPerPerson` / `minRestHours`. Defaults: min 2, max unlimited, rest 8 hours. The allocation service, the analysis route and the heatmap all read limits through it. The diverging fallbacks (`|| 2`, `?? 0`, `|| 12`) go.
- **Both limits count all assigned shifts in the trade.** Max stays a hard cap in `canAssign`. Min is checked after the run and reported as a `min_shifts` violation. The optimizer does not chase the minimum beyond its existing fairness weight.
- Settings tab: "Min shifts per person" next to "Max shifts per person". The PUT sends `minShiftsPerPerson`. Zod rejects `min > max`, and the form shows the error on the field.
- Storage is unchanged; no migration for this part.
- Analysis table columns: **Member**, **Assigned** (`x` with `of min–max`, or `of min+` without a max), **Violations**.

### B3. One PDF

`exportDistributionReport({ mode: "preview" | "final", ... })` in `lib/utils/export.ts` (jsPDF, like the other exports) replaces `exportDistributionAnalysisToPDF` and the modal's `window.print()` export. It is triggered from the heatmap header. The analysis table's own export button goes.

1. **Header:** trade name; "PREVIEW, not committed" with the seed, or "Final distribution"; generation time.
2. **Summary:** shifts filled x/y, open slots, violations by kind.
3. **Shifts by day:** template, time range, assigned (final) or proposed (preview) members, filled/capacity. For each shift with open slots: the members who are eligible but not assigned, and counts of blocked members per `canAssign` reason.
4. **Members:** the PDF members table shows Assigned as the bare count, with Min and Max as separate columns beside it and Violations (a null max prints "none"). The on-screen analysis table shows Assigned as "x of min–max" (or "x of min+" without a max) and has no Min or Max column.

The eligibility data comes from the same `canAssign` the heatmap uses, evaluated against the final or the proposed assignment state.

### B4. Date and time display

`lib/utils/date-format.ts` with en-GB, 24-hour helpers: `formatDay` → `Sun 21 Jun`, `formatTime` → `07:45`, `formatRange` → `Sun 21 Jun 07:45–13:45`. Used by the heatmap headers and titles, the PDF, `EnvironmentContext` and `EnvironmentSelectionStep`. No `"en-US"` locale and no hand-built `month/day` strings remain.

## Part C: small UX

### C1. Create-member modal

`EmojiPicker` opens as an absolute popover inside the modal's scrolling card, so the card clips it and scrolls. The picker becomes an inline panel that expands in the page flow, and the create-member modal widens to `max-w-xl`. The identity page's profile form uses the same picker and gets the same behaviour.

### C2. One attribute prompt

After an admin creates a member, `MemberListByEvent` shows a hand-built "Trade Attributes" modal. It is replaced by the existing `AttributePromptModal`, which the member side already uses. The inline copy is deleted.

### C3. Availability window default

"Add availability window" pre-fills the trade's `startDate` → `endDate`. It uses the current time only if those are unknown. `AttributeValueField` receives the trade dates from its callers (`CreateProfileForm`, `MemberListByEvent` via `AttributePromptModal`, `ProfileDetailCard`, and the member-side `AttributePromptModal` hosts).

## Testing

- **Part A:** the guard test; rollback of a pre-migration snapshot; existing fixtures updated to drop `type`, `priority`, `experienceLevel`; `prisma migrate deploy` on the dev database, then seed.
- **Seeded optimizer:** the same seed and inputs give identical assignments; different seeds may differ.
- **Allocation endpoint:** a preview returns seed and hash; a commit with a matching hash writes the previewed assignments; a commit after an input change returns `409` and writes nothing; a commit without a seed returns `400`; a scoped commit replaces only the scoped members' assignments.
- **Shift limits:** the resolver's defaults; `min > max` rejected; `min = 0` respected.
- **Heatmap:** proposed, dropped and kept cell states from a preview; controls disabled outside Assigning.
- **PDF:** the report builder for both modes produces the expected sections (table data, not pixels).
- **Dates:** formatter output; the heatmap header shows `Sun 21 Jun`.
- **UI:** C1–C3 component tests. One e2e run of preview → PDF → commit on the seeded trade.
- **Gates:** typecheck, unit, lint and e2e green before handover.

## Order

1. Part A, in its own commits: schema and migration, then code, then the guard.
2. B4 (dates), B2 (limits).
3. B1 (single flow, determinism), then B3 (PDF).
4. Part C.

## Out of scope

- Using `desirabilityScore` in the optimizer.
- Making the optimizer actively reach the minimum.
- A shared modal component for the other hand-built overlays.
