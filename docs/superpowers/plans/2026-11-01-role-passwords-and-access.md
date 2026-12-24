# Role Passwords, Scoped Access and Branch Finish — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the two shared passwords with four password kinds (member and admin per trade, admin per festival, global) enforced by one route guard, fix the manual-test defects F2, F3, F7, F8 and F9, and finish `feature/multi-environment-scoping` ready for the user to push.

**Architecture:** A signed `session` cookie carries a list of grants `{role, scopeId, v}`. `lib/auth/access.ts` resolves every request's scope to a trade and festival and checks it against the grants. Every API route is wrapped in `withAccess` or `withPublic`, and a gate test fails if one is not. Hashes live on `Festival` and `Environment` rows, and only the global admin password stays in the environment. The defects are reproduced first, then fixed test-first, before the access work lands.

**Tech Stack:** Next.js app router, Prisma and Postgres 16 (`shiftaware-db` container, port 45432), Vitest (node environment, `tests/unit/**`), Playwright (`tests/e2e/**`), Node `crypto` scrypt, the Web Crypto signing in `lib/crypto.ts`.

**Spec:** `docs/superpowers/specs/2026-11-01-role-passwords-and-access-design.md`. Findings: `docs/superpowers/reviews/2026-11-01-multi-env-todo-findings.md`. Executors read both. Section references below (§N) are the spec's.

## Global Constraints

- **Never push, never force-push.** The user pushes `main` and then `feature/multi-environment-scoping`. Before handing over, dry-run `.git/hooks/pre-push` for both refs (feed it `refs/heads/<b> <sha> refs/heads/<b> <origin sha>` on stdin, arg1 `origin`).
- **Never name the local architecture folder or its documents in any committed file or commit message.** The pre-push leak guard (`.git/info/push-denylist-cs`) blocks it. The architecture documents and `.claude/` stay local-only.
- **Database commands:** `prisma migrate deploy` only, never `migrate dev`. Ask the user before touching dev data. `docker exec` and `docker ps` must run as standalone commands (the sandbox exclusions do not match chained commands). DB user is `shiftaware`, database `shiftaware_dev`.
- **Commit attribution:** every commit message ends with the `Co-Authored-By` line from the session's attribution reminder.
- **Findings rule:** no guessed causes. A defect task states the cause only after reproducing it, and writes the failing test from the reproduced facts.
- **No new side routes.** Extend existing pages and components (user decision, F1).
- **Vocabulary:** new UI labels say "Trade". Code identifiers keep `Environment`. Only the labels this plan adds change. The full rename is F5, a later spec.
- **Spec values verbatim:** cookie name `session`, httpOnly, signed with `signValue`, expiry `SESSION_TIMEOUT_MINUTES`. Grant `{ role: "member" | "envAdmin" | "festivalAdmin" | "global", scopeId: string | null, v: number }`. Minimum password length 8. Rejection text "password already in use". Status mapping 401 no session, 403 role too low within grants, 404 outside grants. Columns: `Festival.adminPasswordHash String?`, `adminPwVersion Int @default(0)`; `Environment.adminPasswordHash String?`, `adminPwVersion Int @default(0)`, `memberPasswordHash String?`, `memberPwVersion Int @default(0)`.
- **Known baseline:** 7 failing tests in 3 files (`LaneCalendarCanvas.mobile-lock-banner.test.tsx`, `UserCalendarPage.png-export.test.tsx`, `UserCalendarPage.toggle.test.tsx`) until Task 1 lands.
- Gates for "green": `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:e2e`.

## Review Focus

1. **Stale grant after a password change:** a session holding the old `pwVersion` gets 401 on its next request and the cookie is rewritten without the stale grant. Test in Task 9.
2. **A password that matches two scopes:** impossible to create (uniqueness rejection), and if the DB somehow holds a duplicate, login must pick deterministically (global, then festival, then trade admin, then member) and never throw. Test in Task 7.
3. **A trade with no passwords set:** nobody can enter it at that level, a festival admin still reaches it, and listing it never leaks a hash. Test in Task 7 and Task 12.
4. **A member in two trades, overlapping shifts, one trade not unlocked in the session:** every assignment path still rejects with a 409 that names no trade. Test in Task 15.
5. **A request for another trade's resource:** returns 404 (not 403), and a list endpoint without `environmentId` returns 400, never an unscoped list. Test in Tasks 9 and 13–16.

---

## File Structure

| File | Responsibility |
|---|---|
| `lib/auth/passwords.ts` (new) | `hashPassword`, `verifyPassword`, `assertPasswordAvailable` |
| `lib/auth/session.ts` (new) | Cookie read/write, grant list, expiry, `GrantRole` type |
| `lib/auth/access.ts` (new) | `requireAccess`, scope resolution, accessible-trade listing, error classes |
| `lib/api/withAccess.ts` (new) | `withAccess`, `withPublic` wrappers; replaces `lib/api/withAuth.ts` |
| `lib/auth.ts` | Reduced to global-admin check and re-exports, then removed in Task 18 |
| `lib/auth-client.ts` | Client role/scope summary from `GET /api/auth/check` |
| `app/api/auth/{login,grants,check,logout}/route.ts` | Login, add-grant, summary, logout |
| `middleware.ts` | Signature, expiry and admin-grant check only |
| `tests/unit/api/route-gate.test.ts` (new) | Scans all route files for wrappers |
| `prisma/migrations/20261101…_role_passwords/` | Columns added, `EnvironmentRole` removed |

Route files change in groups (Tasks 13–16). Each group's inventory is the §5 table.

---

## Task 1: Fix the 7 known test failures (separate commit)

**Files:**
- Modify: the three failing test files listed in Global Constraints (and `vitest.setup.ts` only if the cause is shared)
- Test: the same three files

**Interfaces:** Consumes nothing. Produces a green baseline for every later task.

- [ ] **Step 1:** Run the three files and read the actual error for each of the 7 failures. Expected: `localStorage is not defined` for the calendar page tests, and a different cause for the two lock-banner tests. Record each cause in the commit message.
- [ ] **Step 2:** For each file whose cause is a missing browser environment, add `// @vitest-environment jsdom` as the first line. For a cause that is not environment-related, fix the test or the component so that the asserted class names match the current markup, and say which one you changed and why.
- [ ] **Step 3:** Run `npm run test`. Expected: 0 failures, same or higher test count than before (628).
- [ ] **Step 4:** Commit `test: run calendar component tests under jsdom and align stale assertions`.

---

## Task 2: Reproduce and fix F7 (drag does not move seeded shifts)

**Files:**
- Modify: whichever of `components/features/LaneCalendar/hooks/useCanvasActions.ts`, `components/features/LaneCalendar/hooks/useShiftNodes.ts`, `app/api/shifts/[id]/route.ts` or `lib/validations/shift.ts` the reproduction implicates
- Test: `tests/unit/lane-calendar/` (match the existing folder), or an API route test, depending on the cause

**Interfaces:** Consumes nothing. Produces nothing later tasks rely on.

- [ ] **Step 1: Reproduce in the browser.** With `npm run dev` running and the seeded environment set to PLANNING, use the Playwright browser to drag a seeded shift, and capture (a) whether a `PUT /api/shifts/:id` fires, (b) its body, status and response. Repeat for a newly created shift. Record the difference. Known candidates from the findings: lane lookup returns no lane (silent return), `templateId` of the target lane failing `z.string().cuid()` (seeded template ids may not be cuids; resize omits `templateId`), or the shift's lane/template not in `deriveLanesFromTemplates` output.
- [ ] **Step 2:** Write the failing test from the reproduced facts, named `moves a seeded shift when dragged within its lane`, asserting the PUT body is accepted by `updateShiftSchema` (or the handler issues the PUT), using the seed's real template id format.
- [ ] **Step 3:** Run it. Expected: FAIL for the reproduced reason.
- [ ] **Step 4:** Fix the established cause only. Add a visible toast where the handler currently returns silently (drop outside any lane).
- [ ] **Step 5:** Run the test and `npm run test`. Expected: PASS, no regressions.
- [ ] **Step 6:** Re-run the browser drag from Step 1. Expected: the seeded shift moves and persists after reload.
- [ ] **Step 7:** Commit `fix: lane calendar drag persists for seeded shifts`.

---

## Task 3: Reproduce and fix F9 (cross-trade double booking)

**Files:**
- Modify: whichever of `lib/domain/allocation.ts`, `lib/algorithm/can-assign.ts`, `lib/algorithm/validator.ts`, `lib/algorithm/optimizer.ts` the reproduction implicates
- Test: `tests/unit/domain/allocation-scoping.test.ts` plus a new database-backed case if the repo has an integration pattern (`tests/integration.test.ts` is excluded from the default run: use it only if it already runs against the dev DB)

**Interfaces:** Consumes nothing. Produces: the guarantee that §6's overlap check works in the allocator, reused by Task 15.

- [ ] **Step 1: Reproduce against the database.** Ask the user for the member alias and the two trades used in their report, or create the case: in `shiftaware_dev`, pick one member registered in two trades, commit an assignment for them in trade A, then run the allocation for trade B on a shift overlapping that assignment (via `POST /api/environments/:id/assignments/preview` after setting B to ASSIGNING with the user's approval). Query with `docker exec shiftaware-db psql -U shiftaware -d shiftaware_dev -c "<sql>"` (standalone). Record: the member's assignments across both trades, the registered-members query result for B, and the response.
- [ ] **Step 2:** Identify why the check did not block. Check in order: the member is in B's registered members; `crossEventRows` includes the A assignment; its shift times reach `validateNoOverlaps`; `minRestMs` and the direct-overlap branch; an early `continue` in either optimizer phase before `canAssign`; the assignment was committed before the run or only previewed.
- [ ] **Step 3:** Write the failing test that encodes the reproduced scenario with real shape (member registered in both trades, committed assignment A, overlapping candidate B). Run it. Expected: FAIL.
- [ ] **Step 4:** Fix the established cause. Run the test and the three existing cross-event test files. Expected: PASS.
- [ ] **Step 5:** Re-run the reproduction. Expected: the overlapping shift is not assigned.
- [ ] **Step 6:** Commit `fix: allocator never double-books a member across trades`.

---

## Task 4: Reproduce and fix F2 (switcher dismissal and blank festival heading)

**Files:**
- Modify: `components/ui/EnvironmentSwitcher.tsx`, `components/layout/MemberEnvironmentSwitcher.tsx`
- Test: `tests/unit/components/environment-switcher.test.tsx` (new)

**Interfaces:** Consumes nothing. Produces: a dismissable switcher with groups keyed by festival id, reused by Task 17.

- [ ] **Step 1: Reproduce the blank heading.** In the browser, create a festival and a trade from `/admin/setup` without reloading, open the switcher, and capture whether the new group's heading is empty. Also reload and capture again. Record which of these holds: names fetched once at mount (`festivalNames` effect with `[]` deps), the festival missing from `/api/festivals`, or something else.
- [ ] **Step 2:** Write failing tests: `closes on outside mousedown`, `closes on Escape`, `groups two festivals with the same name separately` (keys by `festivalId`), and a test for the established blank-heading cause.
- [ ] **Step 3:** Run them. Expected: FAIL.
- [ ] **Step 4:** Implement the dismissal following the existing hand-rolled pattern in `components/ui/ShiftCardActions.tsx` (mousedown listener while open, separate Escape keydown effect). Key groups by `festivalId`. Fix the established blank-heading cause.
- [ ] **Step 5:** Run the new tests and `npm run test`. Expected: PASS.
- [ ] **Step 6:** Verify in the browser: outside click and Escape close the panel, and the new festival's heading shows without reload.
- [ ] **Step 7:** Commit `fix: switcher closes on outside click and Escape, groups by festival id`.

---

## Task 5: Reproduce and fix F3 (setup page festival not synced)

**Files:**
- Modify: `app/admin/setup/page.tsx`, `app/admin/setup/components/EnvironmentSettings.tsx`, `app/admin/setup/components/FestivalForm.tsx`
- Test: `tests/unit/components/environment-settings.test.tsx` (new)

**Interfaces:** Consumes `useEnvironmentContext()` (`selectedEnvironmentId`, `selectedEnvironment`, `environments`). Produces: `EnvironmentSettings` takes its festival from the selected environment unless the user explicitly picks another festival, reused by Task 12.

- [ ] **Step 1: Reproduce.** In the browser on `/admin/setup`, select an environment in festival A in the header, then one in festival B. Capture the "Editing:" label and the "Environment Name" field value after each switch, and the body of a save. Record whether the label, the form fields, or both stay stale.
- [ ] **Step 2:** Write failing tests: `resets the form when the selected environment belongs to another festival`, and `save targets the environment whose values the form shows`.
- [ ] **Step 3:** Run them. Expected: FAIL.
- [ ] **Step 4:** Make `selectedFestivalId` follow the context's selected environment's `festivalId` (single source of truth), keeping the festival dropdown for choosing a festival to edit or to create a trade in.
- [ ] **Step 5:** Run the tests, `npm run test`, then repeat the browser check. Expected: PASS and no stale values.
- [ ] **Step 6:** Commit `fix: setup page follows the selected environment's festival`.

---

## Task 6: Fix F8 (dry run shows its result)

**Files:**
- Modify: `app/admin/events/[id]/distribution/components/DistributionControlCenter.tsx`, `app/admin/events/[id]/distribution/components/DistributionHeatmap.tsx`
- Test: `tests/unit/components/distribution-dry-run.test.tsx` (new)

**Interfaces:** Consumes the preview response `{assignments, violations, scores, explanations, memberAliases, shiftCoverage, dryRun: true}` from `POST /api/environments/:id/assignments/preview`. Produces nothing later tasks rely on.

- [ ] **Step 1:** Ask the user how the preview should be presented: heatmap overlay, a modal reusing `RedistributeOverlay`, or a list. Do not start Step 2 before the answer.
- [ ] **Step 2:** Write failing tests: `shows proposed assignments and violations after a dry run`, `says nothing was saved`, and `shows the error message when the environment is not in ASSIGNING status` (preview currently errors silently because `assertEventStatusAllows(..., "ASSIGNMENT_ALGORITHM")` fails and `json.data` is undefined).
- [ ] **Step 3:** Run them. Expected: FAIL.
- [ ] **Step 4:** Implement the chosen presentation, reusing `RedistributeOverlay` where it fits. Surface the API's error message when `res.ok` is false.
- [ ] **Step 5:** Run the tests and verify in the browser with an environment in ASSIGNING status. Expected: assignments visible, nothing persisted (query `Assignment` count before and after).
- [ ] **Step 6:** Commit `fix: dry run shows the proposed assignments and surfaces errors`.

---

## Task 7: Password module and schema migration (§3)

**Files:**
- Create: `lib/auth/passwords.ts`
- Modify: `prisma/schema.prisma`, `lib/auth.ts` (use the moved hash functions), `prisma/seed.ts` (stop writing `EnvironmentRegistration.role`, line 368), `lib/domain/environment-authorization.ts` (delete; move `getEnvironmentRegistrantIds` into `lib/domain/members.ts` so `app/api/members/route.ts` keeps compiling until Task 14 rewrites it)
- Create: `prisma/migrations/20261101HHMMSS_role_passwords/migration.sql` (generated)
- Test: `tests/unit/auth/passwords.test.ts` (new)

**Interfaces:**
- Produces:
  - `hashPassword(plain: string): string` returning `salt:hexKey` (same format as today).
  - `verifyPassword(plain: string, stored: string): boolean` (timing-safe).
  - `assertPasswordAvailable(plain: string, ignore?: { festivalId?: string; environmentId?: string; kind?: "admin" | "member" }): Promise<void>` throws `PasswordInUseError` ("password already in use") if it matches the global admin password (hash or plain env) or any stored hash other than the ignored slot, and `PasswordTooShortError` for fewer than 8 characters.
  - `findGrantsForPassword(plain: string): Promise<Grant[]>` returns matches in the order global, festivalAdmin, envAdmin, member (`Grant` from `lib/auth/session.ts`, defined in Task 8, so declare the type in `lib/auth/types.ts` here and import it from both).

- [ ] **Step 1: Write failing tests:** `hash then verify succeeds`, `verify rejects a wrong password and a malformed stored value`, `rejects fewer than 8 characters`, `rejects a password equal to the global admin password`, `rejects a password already used by another trade`, `allows re-setting a scope's own current password`, `findGrantsForPassword returns the member grant for a trade member password`, `returns global first when a duplicate exists`, `a null hash matches nothing`. Mock `@/lib/db` with the existing test style (see `tests/unit/api/festivals.test.ts`).
- [ ] **Step 2:** Run. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement the module. Move the scrypt code out of `lib/auth.ts` (do not duplicate). Keep `verifyHash` behavior for `ADMIN_PASSWORD_HASH`.
- [ ] **Step 4:** Edit `prisma/schema.prisma`: add the §3 columns, remove `EnvironmentRegistration.role` and `enum EnvironmentRole`. Create the migration without `migrate dev` (it may offer a reset): run `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` against the dev database (it is at the current migration state), save the output as `prisma/migrations/<timestamp>_role_passwords/migration.sql`, review it (four `ADD COLUMN`s on two tables, one `DROP COLUMN`, one `DROP TYPE`), then apply with `npx prisma migrate deploy`.
- [ ] **Step 5:** Run `npx prisma generate`, the new tests, and `npm run typecheck`. Expected: PASS and clean (the role column's only consumers were the seed and `environment-authorization.ts`, both handled in this task).
- [ ] **Step 6:** Commit `feat: password module and role-password columns`.

---

## Task 8: Session grants (§4)

**Files:**
- Create: `lib/auth/types.ts` (if not created in Task 7), `lib/auth/session.ts`
- Test: `tests/unit/auth/session.test.ts` (new; mock `next/headers` as in `tests/unit/auth.test.ts`)

**Interfaces:**
- Produces:
  - `type GrantRole = "member" | "envAdmin" | "festivalAdmin" | "global"`.
  - `type Grant = { role: GrantRole; scopeId: string | null; v: number }`.
  - `readSession(): Promise<{ grants: Grant[]; exp: number } | null>` (verifies signature and expiry, returns `null` otherwise).
  - `writeSession(grants: Grant[]): Promise<void>` (sets httpOnly `session`, same cookie options and TTL as the current `createSession`).
  - `addGrant(existing: Grant[], grant: Grant): Grant[]` (replaces a grant with the same role and scope, otherwise appends).
  - `clearSession(): Promise<void>`.

- [ ] **Step 1: Failing tests:** `writeSession then readSession round-trips grants`, `a tampered cookie reads as null`, `an expired cookie reads as null`, `addGrant replaces the same role and scope`, `addGrant keeps other grants`, `the cookie is httpOnly`, `clearSession deletes it`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement with `signValue` / `verifyValue` from `lib/crypto.ts`; payload is JSON. Expiry uses `SESSION_TIMEOUT_MINUTES` (default 60).
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: signed session cookie carrying grants`.

---

## Task 9: Route guard and wrappers (§5)

**Files:**
- Create: `lib/auth/access.ts`, `lib/api/withAccess.ts`
- Modify: `lib/api/withErrorHandling.ts` (map the three error classes), `lib/api-errors.ts` (add `createForbiddenResponse` if absent; it is already imported by `festivals/route.ts`, so only reuse)
- Test: `tests/unit/auth/access.test.ts` (new), `tests/unit/api/withAccess.test.ts` (new)

**Interfaces:**
- Consumes: `readSession`, `writeSession`, `Grant`, `GrantRole`.
- Produces:
  - `type Scope = { environmentId: string } | { festivalId: string } | "global"`.
  - `type AccessContext = { grants: Grant[]; accessibleEnvironmentIds: string[] | "all"; accessibleFestivalIds: string[] | "all"; roleIn(scope: Scope): GrantRole | null }`.
  - `requireAccess(scope: Scope, minRole: GrantRole | "any"): Promise<AccessContext>`. Hierarchy: global > festivalAdmin (all trades of the festival) > envAdmin (one trade) > member (one trade).
  - Errors `UnauthorizedError`, `ForbiddenError`, `NotFoundError` (names fixed; `withErrorHandling` checks by `error.name`, like `StatusGuardError`).
  - `getAccessContext(): Promise<AccessContext>` (session plus stale-grant pruning; rewrites the cookie when grants were dropped; throws `UnauthorizedError` when none remain).
  - `withAccess(minRole: GrantRole | "any", resolveScope: (request: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Scope> | Scope, handler: AnyHandler): AnyHandler`. The handler receives `(request, routeCtx, access: AccessContext)`.
  - `withPublic(handler: AnyHandler): AnyHandler`.
  - `requireEnvironmentIdQuery(request: Request): string` throws `ZodError`-style 400 via a `BadRequestError` (name fixed, maps to 400) when `environmentId` is missing.

- [ ] **Step 1: Failing tests** (mock `@/lib/db` and `session`):
  - `no session throws Unauthorized`
  - `member of trade A on trade A with minRole member passes`
  - `member of trade A on trade A with minRole envAdmin is Forbidden`
  - `member of trade A on trade B (same festival) is NotFound`
  - `festivalAdmin of F covers every trade of F, NotFound on another festival's trade`
  - `global covers everything`
  - `a grant whose v differs from the scope's current pwVersion is dropped and the cookie rewritten`
  - `all grants stale throws Unauthorized`
  - `withAccess maps the errors to 401, 403, 404, 400`
  - `withPublic does not check the session`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Load `pwVersion` for the grant scopes in one query each for festivals and environments (not per grant). Resolve a trade's festival with one lookup.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: access guard, withAccess and withPublic wrappers`.

---

## Task 10: Login, grants, check, logout, middleware, login page (§4)

**Files:**
- Modify: `app/api/auth/login/route.ts`, `app/api/auth/logout/route.ts`, `app/api/auth/check/route.ts`, `middleware.ts`, `lib/auth.ts`, `lib/auth-client.ts`, `components/layout/Header.tsx`, `components/layout/UserSidebar.tsx`, `app/login/page.tsx`
- Create: `app/api/auth/grants/route.ts`
- Test: `tests/unit/api/auth-login.test.ts`, `tests/unit/api/auth-grants.test.ts`, `tests/unit/middleware.test.ts` (new), update `tests/unit/auth.test.ts`, `tests/unit/auth-hash.test.ts`, `tests/unit/auth-client.test.ts`

**Interfaces:**
- Consumes: `findGrantsForPassword`, `writeSession`, `addGrant`, `readSession`, `getAccessContext`.
- Produces:
  - `POST /api/auth/login` body `{ password }` → `{ success: true, landing: "/admin/setup" | "/admin/shifts/schedule" | "/app/identity" }`, keeps rate limiting and the generic 401 "Invalid password".
  - `POST /api/auth/grants` body `{ password, memberId?: string }` (session required) → `{ success: true, environmentId?: string }`. A member grant plus `memberId` registers that profile in the trade (reuse the registration repository, status REGISTERED, idempotent).
  - `GET /api/auth/check` → `{ authenticated: boolean, roles: GrantRole[], accessibleEnvironmentIds: string[] | "all", isAdmin: boolean }` (isAdmin true when any envAdmin, festivalAdmin or global grant).
  - `lib/auth-client.ts`: `fetchAuthSummary(): Promise<AuthSummary>`; `isAdminClient` is replaced by a hook `useAuthSummary()` used by `Header.tsx` and `UserSidebar.tsx` (the cookie is httpOnly now, so `document.cookie` cannot be read).
  - Middleware: reads the `session` cookie, verifies signature and expiry only, redirects `/admin/*` to `/app/calendar` when no admin grant is in the payload.

- [ ] **Step 1: Failing tests:** global password → global grant and landing `/admin/setup`; a trade member password → member grant, landing `/app/identity`; trade admin → `/admin/shifts/schedule`; unknown → 401 "Invalid password"; rate limit unchanged; grants route adds a second grant to the existing cookie, rejects without a session (401), rejects an unknown password (401); a member grant with `memberId` registers the profile once (second call does not duplicate); middleware lets a member grant into `/app/*` and redirects it from `/admin/*`, lets an admin grant into `/admin/*`; `USER_PASSWORD` set in env has no effect.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Strip the user-password branch and the `authenticated` / `user_role` cookie code from `lib/auth.ts`; keep a `verifyGlobalAdmin(password)` helper that `findGrantsForPassword` uses (supports `ADMIN_PASSWORD_HASH` and the plain-text fallback exactly as today). Login page: label "Password", remove "event password" copy, and redirect to the returned `landing`.
- [ ] **Step 4:** Update the three existing auth tests to the new shapes (drop user-password cases, replace cookie assertions with `session`).
- [ ] **Step 5:** Run `npm run test` and `npm run typecheck`. Expected: PASS. Routes not yet migrated still use `withAuth`, which must keep working: re-implement `withAuth` in `lib/api/withAuth.ts` as "any valid session" on top of `getAccessContext` until Task 18 deletes it.
- [ ] **Step 6:** Commit `feat: single-field login resolving to role grants`.

---

## Task 11: Visibility lists (§4 Visibility)

**Files:**
- Modify: `app/api/environments/route.ts` (GET), `app/api/environments/current/route.ts`, `app/api/festivals/route.ts` (GET), `lib/repositories/environment.repository.ts`, `lib/repositories/festival.repository.ts`, `lib/contexts/EnvironmentContext.tsx`
- Test: `tests/unit/api/visibility.test.ts` (new)

**Interfaces:**
- Consumes: `withAccess("any", () => "global", handler)` is not used here: these use `withAccess("any", …)` with `access.accessibleEnvironmentIds` / `accessibleFestivalIds` from `AccessContext`.
- Produces: `EnvironmentRepository.findAllWithStats(filter?: { environmentIds: string[] | "all" })` and `FestivalRepository.findAll(filter?: { festivalIds: string[] | "all" })`.

- [ ] **Step 1: Failing tests:** `member of one trade lists only that trade`, `festival admin lists all trades of the festival and only that festival`, `global lists everything`, `environments/current returns the current trade among accessible ones`, `the list never contains a password hash field`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the filters. `EnvironmentContext` keeps working unchanged apart from receiving fewer rows. Ensure repository `select` clauses exclude the hash columns.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: environment and festival lists follow the session's grants`.

---

## Task 12: Setting passwords (§3 Who sets what)

**Files:**
- Modify: `app/api/festivals/[id]/route.ts` (PUT), `app/api/environments/[id]/route.ts` (PUT), `lib/validations/festival.ts`, `lib/validations/environment.ts`, `lib/repositories/festival.repository.ts`, `lib/repositories/environment.repository.ts`, `app/admin/setup/components/FestivalForm.tsx`, `app/admin/setup/components/EnvironmentSettings.tsx`
- Test: `tests/unit/api/set-passwords.test.ts`, `tests/unit/components/password-fields.test.tsx` (new)

**Interfaces:**
- Consumes: `assertPasswordAvailable`, `hashPassword`, `requireAccess`.
- Produces: optional write-only fields `adminPassword` on the festival PUT body (global only) and `adminPassword`, `memberPassword` on the environment PUT body (festival admin or global only). Responses carry `adminPasswordSet: boolean` and `memberPasswordSet: boolean`, never a hash. Setting increments the matching `…PwVersion` by 1.

- [ ] **Step 1: Failing tests:** `global sets a festival admin password and pwVersion increments`, `festival admin cannot set a festival admin password (403)`, `festival admin sets a trade admin and member password`, `trade admin cannot set passwords (403)`, `a duplicate password is rejected with "password already in use" (409)`, `response contains adminPasswordSet and no hash`, `FestivalForm shows the field only for global`, `EnvironmentSettings shows Trade admin password and Member password only for festival admin and global`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Both forms show "set / not set" and a write-only input. A trade admin does not see the fields.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: set festival and trade passwords from the existing setup forms`.

---

## Task 13: Migrate environment-scoped routes (§5 inventory)

**Files:**
- Modify: every `app/api/environments/[id]/**/route.ts` listed in §5 except those handled in Task 12/16, plus `app/api/environments/route.ts` POST and `app/api/environments/[id]/route.ts` GET/DELETE
- Test: `tests/unit/api/access-environments.test.ts` (new), update the existing tests in `tests/unit/api/` for these routes

**Interfaces:** Consumes `withAccess`, `requireAccess`. Produces nothing new.

- [ ] **Step 1: Failing tests (table-driven from §5):** for each route and method, `a member of another trade gets 404`, `a member gets 403 on a TA route`, `a trade admin of the trade gets through`. Include `POST /api/environments` needs `festivalAdmin` of the body's `festivalId`, and `DELETE /api/environments/[id]` needs `festivalAdmin`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Replace `withAuth(withErrorHandling(...))` with `withAccess(minRole, resolveScope, ...)` per the §5 table, and remove the inline `isAdmin()` calls these routes had.
- [ ] **Step 4:** Run the tests and `npm run test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: guard environment routes by role and scope`.

---

## Task 14: Migrate member, registration and attribute routes (§5, F4 server side)

**Files:**
- Modify: `app/api/members/route.ts`, `app/api/members/[id]/route.ts`, `app/api/members/[id]/attributes/route.ts`, `app/api/members/[id]/permanent/route.ts`, `app/api/environments/[id]/registrations/**`, `app/api/environments/[id]/attributes/**`, `app/api/environments/[id]/attribute-requirements/route.ts`, `app/api/festivals/[id]/attribute-definitions/route.ts`, `lib/domain/members.ts`
- Delete: `app/api/members/[id]/joinable-environments/route.ts` and its test `tests/unit/api/member-joinable-environments.test.ts`; `tests/unit/api/members-scoped.test.ts` and `tests/unit/domain/environment-authorization.test.ts` are replaced
- Test: `tests/unit/api/access-members.test.ts` (new)

**Interfaces:**
- Consumes: `withAccess`, `AccessContext.accessibleEnvironmentIds`.
- Produces: `GET /api/members?environmentId=` (400 when missing) returns the members registered in that trade. `POST /api/members` body gains required `environmentId` and registers the new member there in one transaction. `POST /api/environments/[id]/registrations` for a member grant accepts only a profile the member is creating or already holds (member role registers self; trade admin registers anyone).

- [ ] **Step 1: Failing tests:** `members list without environmentId is 400`, `members list in another trade is 404`, `POST /api/members registers the new member in the given trade`, `POST /api/members without environmentId is 400`, `a trade admin of A cannot edit a member registered only in B (404)`, `member answers are limited to questions required by accessible trades`, `permanent delete is global only`, `joinable-environments route no longer exists`, `the empty "if (!admin) {}" self-registration branch is gone: a member grant can register only the profile in the body that has no registration yet`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement per §5. Remove `x-member-id` handling and `isEnvironmentAdmin`. Remove the `EnvironmentRegistration.role` usages (the column is already gone from the schema, Task 7).
- [ ] **Step 4:** Run tests, `npm run typecheck` (it must now be clean, no stubs left from Task 7).
- [ ] **Step 5:** Commit `feat: scope member, registration and attribute routes`.

---

## Task 15: Migrate assignment, swap, conflict and preference routes with the overlap rule (§5, §6)

**Files:**
- Modify: `app/api/assignments/route.ts`, `app/api/assignments/swap/route.ts`, `app/api/swap-requests/route.ts`, `app/api/swap-requests/[id]/route.ts`, `app/api/conflicts/route.ts`, `app/api/conflicts/resolve/route.ts`, `app/api/preferences/route.ts`, `lib/domain/swap.ts`
- Create: `lib/domain/overlap.ts` (shared overlap check)
- Test: `tests/unit/domain/overlap.test.ts`, `tests/unit/api/access-assignments.test.ts` (new)

**Interfaces:**
- Produces: `assertNoCrossTradeOverlap(memberId: string, shift: { id: string; startTime: Date; endTime: Date; environmentId: string }, options?: { excludeShiftIds?: string[] }): Promise<void>`. It loads the member's assignments in every other trade (independent of the session), reuses `validateNoOverlaps` and the config's rest period, and throws `ConflictError` mapped to 409 with the message "This person already has a shift at that time in another trade" (names no trade).

- [ ] **Step 1: Failing tests:** `manual assignment overlapping a shift in another trade is 409 and the message names no trade`, `swap execution rejects when the receiving member overlaps in another trade`, `swap-requests PUT accept rejects the same`, `conflicts/resolve rejects the same`, `the member's other trade is not in the session and the overlap is still rejected`, `non-overlapping shift in another trade passes`, `preferences require the profile to be registered in a held trade`, `assignments list without environmentId is 400`, role and scope table tests for each route per §5.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Reuse the allocator's `validateNoOverlaps` instead of a second implementation (DRY).
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: guard assignment paths and enforce cross-trade overlap`.

---

## Task 16: Migrate shift, marker, template, festival, audit routes (§5)

**Files:**
- Modify: `app/api/shifts/**`, `app/api/markers/**`, `app/api/shifts/templates/**`, `app/api/festivals/route.ts` (POST), `app/api/festivals/[id]/route.ts`, `app/api/audit/**`
- Test: `tests/unit/api/access-shifts.test.ts` (new), update `tests/unit/api/shift-template-routes.test.ts`, `markers.test.ts`, `festivals.test.ts`

**Interfaces:** Consumes `withAccess`. Produces: template routes resolve scope from the template (trade, festival library or global per §5).

- [ ] **Step 1: Failing tests:** per §5, including `shifts, markers and templates list endpoints require environmentId (or festivalId for templates)`, `a trade admin cannot PUT/DELETE a festival library template (403)`, `a festival admin can`, `global templates are global only`, `audit and rollback are global only`, `festivals POST is global only`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Drop the remaining inline `isAdmin()` calls.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: guard shift, marker, template, festival and audit routes`.

---

## Task 17: Route gate test and removal of the old wrapper (§5 Gate test)

**Files:**
- Create: `tests/unit/api/route-gate.test.ts`
- Delete: `lib/api/withAuth.ts`, `tests/unit/api/withAuth.test.ts`; remove the remaining `isAuthenticated`/`isAdmin` exports from `lib/auth.ts` if unused

**Interfaces:** Consumes `withAccess`, `withPublic`. Produces the CI guarantee.

- [ ] **Step 1: Write the failing test** `every exported route handler is wrapped in withAccess or withPublic`: read every `app/api/**/route.ts`, find exported `GET|POST|PUT|PATCH|DELETE`, fail with the list of unwrapped ones. Wrapping is detected by the export's initializer starting with `withAccess(` or `withPublic(`. Add a case `the test detects a deliberately unwrapped handler` against a temp fixture string.
- [ ] **Step 2:** Run it. Expected: FAIL if any route is still on `withAuth` or bare (`auth/login`, `auth/logout`, `auth/check`, `health` need `withPublic`; `auth/grants` needs `withAccess("any", …)`).
- [ ] **Step 3:** Wrap the remaining routes, delete `withAuth`, and fix imports.
- [ ] **Step 4:** Run `npm run test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `test: gate test fails when a route handler is not guarded`.

---

## Task 18: F1 attribute questions in the existing tab (§7)

**Files:**
- Modify: `app/admin/setup/components/AttributeDefinitions.tsx`, `app/admin/setup/components/EnvironmentSettings.tsx` (remove the "Manage attribute questions" link)
- Delete: `app/admin/environments/[id]/attributes/page.tsx`, the `festivals/[id]/attribute-definitions` POST handler and its tests
- Test: `tests/unit/components/attribute-definitions.test.tsx` (new)

**Interfaces:** Consumes `GET /api/festivals/[id]/attribute-definitions` (library), `GET/POST/DELETE /api/environments/[id]/attribute-requirements` (pick), `POST/PUT/DELETE /api/environments/[id]/attributes` (create, edit, delete; festival admin and global).

- [ ] **Step 1: Failing tests:** `shows the festival library with a required-by-this-trade checkbox and a required or optional select`, `checking a question posts an attribute requirement`, `a trade admin sees no create or edit controls`, `a festival admin creating "First aid" posts the name as first_aid`, `the options input appears only for SELECT and MULTISELECT`, `a 400 shows the field-level message from details`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement in the existing tab using the existing normalization (`toLowerCase().replace(/\s/g, "_")`). Delete the side-route page and its link.
- [ ] **Step 4:** Run tests, then in the browser create a TIME_CONSTRAINT question: no CSV prompt, no 400.
- [ ] **Step 5:** Commit `refactor: attribute questions live only in the setup tab`.

---

## Task 19: F4 member registration and "Join Another" by password (§7)

**Files:**
- Modify: `app/(routes)/app/identity/components/CreateProfileForm.tsx`, `app/(routes)/app/identity/page.tsx`, `app/admin/team/components/MemberListByEvent.tsx`, `components/ui/EnvironmentSwitcher.tsx`, `components/layout/MemberEnvironmentSwitcher.tsx`
- Test: update `tests/unit/CreateProfileForm.test.tsx`; new `tests/unit/components/join-by-password.test.tsx`

**Interfaces:** Consumes `POST /api/auth/grants`, `POST /api/members` (with `environmentId`). Produces: `CreateProfileForm` prop `environmentId: string` (required) replacing `defaultEventId`.

- [ ] **Step 1: Failing tests:** `the form has no "Register for Event" select`, `submitting posts the given environmentId`, `Create New Member in the admin list passes the admin's current trade`, `Join Another shows a password field and lists no unlocked-only trades`, `a correct password adds the trade and, when a profile is selected, registers it`, `a wrong password shows "Invalid password"`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Labels use "Trade" ("Join another trade", "Trade password").
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: members register into their trade, join other trades by password`.

---

## Task 20: Seed passwords, env and deployment files, e2e updates

**Files:**
- Modify: `prisma/seed.ts`, `.env.example`, `docker-compose.prod.yml`, `docs/ARCHITECTURE.md` (the user-facing one, not the local-only architecture folder), `tests/e2e/pages/LoginPage.ts`, `tests/e2e/auth.spec.ts`, `tests/e2e/critical-flows.spec.ts`, `tests/e2e/first-run.spec.ts`, `tests/e2e/lane-calendar.spec.ts`
- Test: the e2e specs themselves

**Interfaces:** Produces fixed development passwords printed by the seed: one festival admin, one admin and one member password per trade (names in the seed constants, 8+ characters, unique).

- [ ] **Step 1:** In the seed, hash and store the passwords on the festival and the three trades, and print them after "Seed data written". Remove `USER_PASSWORD(_HASH)` from `.env.example` and `docker-compose.prod.yml`.
- [ ] **Step 2:** Update the e2e login helpers to the seeded passwords and the new landing routes. `first-run.spec.ts` logs in with the global admin on an empty database.
- [ ] **Step 3:** With the user's approval, reset the dev DB: `npx prisma migrate reset --force` (backup exists at `~/shiftaware_dev_pre_env_migration.dump`), then confirm `npx prisma migrate deploy` prints no pending migrations.
- [ ] **Step 4:** Run `npm run test:e2e`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: seed role passwords, drop the shared user password`.

---

## Task 21: User manual

**Files:**
- Modify: `docs/user-manual/USER-MANUAL.md` (login and setup chapters), `docs/user-manual/README.md`

- [ ] **Step 1:** Rewrite the login chapter for the four password kinds, "Join another trade", and who sets which password. Use "trade" for the child concept in the lines you touch and leave F5's other lines alone.
- [ ] **Step 2:** Re-check each changed claim against the code (login landing, field names). Commit `docs: user manual covers role passwords`.

---

## Task 22: Database and first-run checks (carried over from the earlier plan)

**Files:** none (verification only; record results in the final report)

- [ ] **Step 1:** Empty database: `npx prisma migrate reset --force --skip-seed`, then `npx prisma migrate deploy`. Expected: "No pending migrations", and the global admin can log in and create a festival (first-run e2e).
- [ ] **Step 2:** Seeded database: `docker exec shiftaware-db psql -U shiftaware -d shiftaware_dev -c "<queries>"` (standalone, one per call): one festival, three environments, requirements per environment, registrations per environment, hashes set and no plaintext in any column.
- [ ] **Step 3:** Old-data transfer path: restore the pre-migration dump into a scratch database (user's approval first) and run `migrate deploy`, recording whether the `Event`-to-`Environment` data survives. Report the result either way.
- [ ] **Step 4:** Browser pass with Playwright over the manual-test list in the findings: F2, F3, F7, F8, F9, the attribute tab, the registration flow, and the older time-constraint UI items in `TODO.txt`. Report each as verified or still failing.

---

## Task 23: Local architecture documents (local-only)

**Files:** the local architecture folder (never committed, never named in any committed file)

- [ ] **Step 1:** Use the architecture skill in create mode for an access-control scope (sources: `lib/auth/**`, `lib/api/withAccess.ts`, `middleware.ts`, `app/api/auth/**`). Update the scheduling scope surgically for the changes to `lib/domain/allocation.ts` and the overlap helper.
- [ ] **Step 2:** Run the verify pass (anchors, edges, `check`, `sync --check`, globs match, reverse check, README row). Stamp only after it passes.
- [ ] **Step 3:** No commit (the folder is excluded from git).

---

## Task 24: Final gates, review, and hand-over (no push)

**Files:** none

- [ ] **Step 1:** Run the build gates (typecheck, lint, unit, e2e) via the `atlas:build-runner` agent. Expected: all PASS.
- [ ] **Step 2:** Run `/code-review` over `main..HEAD` and fix confirmed findings with tests.
- [ ] **Step 3:** Update the findings file's status per finding (fixed, verified, or open) and commit `docs: update findings status`.
- [ ] **Step 4:** Dry-run `.git/hooks/pre-push` for `main` and `feature/multi-environment-scoping`. Expected: both pass.
- [ ] **Step 5:** Run `superpowers:finishing-a-development-branch` and present the merge/PR options. Do not push. State the two commands for the user: `git push origin main`, then `git push origin feature/multi-environment-scoping`.
- [ ] **Step 6:** Remind the user of the deploy facts: only the global admin can log in until festival and trade passwords are set, and all existing sessions end at deploy. Leave `local/atlas-notes` for the user's decision.

---

## Self-Review

- **Spec coverage:** §1–2 roles → Tasks 9, 13–16. §3 passwords → 7, 12, 20. §4 session/login/visibility → 8, 10, 11. §5 guard and inventory → 9, 13–17. §6 overlap → 3, 15. §7 screens → 18, 19 (switcher dismissal → 4). §8 migration → 7, 20, 22. §9 tests → within each task. §10 docs → 21, 23. Findings F2, F3, F7, F8, F9 → 2–6.
- **Types:** `Grant`, `GrantRole`, `Scope`, `AccessContext`, `withAccess(minRole, resolveScope, handler)` are defined in Tasks 7–9 and used unchanged afterwards.
- **Gaps noted:** `shifts/from-scheduled/[scheduledId]` and `shifts/[id]/cleanup` are in Task 16's `app/api/shifts/**` glob. The "now only allows" breadcrumb note stays open until the user answers; Task 19 removes the list it describes.
