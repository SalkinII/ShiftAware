# Festival and Trade Setup, Pool Pull-in and Manual-Test Bugs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One setup flow for festivals and trades, admins pulling any pool member onto their trade's shifts, "Trade" as the UI word, and the bugs from the manual test fixed.

**Architecture:** Server rules first (booking scope, pool search, password rights, date rules), each behind route tests in `tests/unit/api`. Then the UI: a shared password field, the setup page rebuilt as festival bar, trade list and trade editor driven by `EnvironmentContext`, and the alias search in the shift picker and team page. The rename and the E2E checks close the plan.

**Tech Stack:** Next.js (App Router), TypeScript, Prisma 5.22 on PostgreSQL, Zod, Vitest with Testing Library, Playwright 1.64.1, Node 24.

**Spec:** `docs/superpowers/specs/2026-11-02-festival-trade-setup-design.md`

## Global Constraints

- "Trade" is the UI name only. Prisma models, identifiers, route paths (`/api/environments/…`, `/admin/events/[id]/…`), cache keys and audit `EntityType` values keep `Environment`/`Event`.
- "Core Event" (shift priority) is not renamed.
- Schema migrations: none are needed. If one becomes necessary, use `prisma migrate deploy`, never `migrate dev`, and ask before touching database data.
- Passwords: at least 8 characters, unique across all stored passwords and the global admin password (`assertPasswordAvailable`).
- Pool search: admin role in the trade, at least 2 characters, at most 20 matches, returns `id` and `alias` only.
- Every route handler stays wrapped in `withAccess` or `withPublic` (`tests/unit/api/route-gate.test.ts`).
- Unit tests run with `npx vitest run <path>`; the whole suite with `npm test`; types with `npm run typecheck`.
- Commit after each task. Do not push.

## Review Focus

1. **Admin changes the password of their own grant.** They stay signed in; their other grants are untouched. Pinned in Task 4.
2. **A festival date change while trades use the full range.** Shrinking the festival by one day is refused with 409 listing the trades; widening it always succeeds. Pinned in Task 5.
3. **Booking a pool member who is already booked elsewhere at the same time.** The overlap rule refuses it, and no registration is left behind. Pinned in Task 6.
4. **Header switches to a trade of another festival while the setup page is open.** The festival bar follows, and the editor shows that trade's values, never the previous one's. Pinned in Task 9.
5. **A trade admin opens the setup page.** No festival bar, no trade list, no empty form; only their trade's editor. Pinned in Task 9.

---

### Task 1: B4, a booking only reaches shifts of the caller's trade

**Files:**
- Modify: `app/api/assignments/route.ts` (POST scope)
- Modify: `lib/domain/route-scopes.ts`
- Test: `tests/unit/api/access-assignments.test.ts`

**Interfaces:**
- Produces: `environmentOfManualBooking(request: Request): Promise<{ environmentId: string }>` in `lib/domain/route-scopes.ts`. For a body with a non-empty `assignments` array it returns the single trade of all listed shifts (via `environmentOfShift`) and ignores `body.environmentId`; shifts from two trades throw `BadRequestError("All shifts must belong to one trade")`. For a body without `assignments` it behaves like `environmentFromBody`.

- [ ] **Step 1: Write the failing tests** in `access-assignments.test.ts`:
  - `it("a trade admin of A cannot book a shift of B by sending A's id (404)")`: grant `envAdmin` on A, body `{ environmentId: A, assignments: [{ shiftId: shiftInB, teamMemberId }] }`, expect status 404 and no assignment created.
  - `it("booking shifts of two trades in one request is 400")`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/api/access-assignments.test.ts`. Expected: both FAIL (first returns 201 or a domain error).
- [ ] **Step 3: Implement** `environmentOfManualBooking` and use it as the scope of `POST` in `app/api/assignments/route.ts`.
- [ ] **Step 4: Run** the same file. Expected: PASS. Then `npx vitest run tests/unit/api/route-gate.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `fix: manual booking scopes to the trade of the shifts`.

### Task 2: B5 and the pool search on `GET /api/members`

**Files:**
- Modify: `app/api/members/route.ts`
- Modify: `lib/repositories/team-member.repository.ts`
- Test: `tests/unit/api/access-members.test.ts`

**Interfaces:**
- Produces: `GET /api/members?environmentId=<id>&pool=<text>`. Needs `envAdmin` or higher in that trade; `pool` shorter than 2 characters after trim is 400 `"Search needs at least 2 characters"`. Returns `{ id: string; alias: string }[]`, active members whose alias contains `pool` (case-insensitive), ordered by alias, at most 20, registered or not.
- Produces: `TeamMemberRepository.searchPool(text: string, limit: number): Promise<{ id: string; alias: string }[]>`.
- Removes: the `includeUnregistered` parameter. `findForEnvironment(environmentId, { search })` always filters to registered members.

- [ ] **Step 1: Write the failing tests:**
  - `it("a member grant cannot list unregistered members")`: `?environmentId=A&includeUnregistered=true` with a `member` grant returns only members registered in A.
  - `it("pool search needs an admin role in the trade (403 for a member)")`.
  - `it("pool search with one character is 400")`.
  - `it("pool search returns id and alias only, at most 20")`: seed 25 matching members; expect length 20 and `Object.keys(row)` equal to `["id", "alias"]`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/api/access-members.test.ts`. Expected: the four new tests FAIL.
- [ ] **Step 3: Implement** `searchPool` and the `pool` branch; drop `includeUnregistered` from the route and the repository.
- [ ] **Step 4: Run** the same file. Expected: PASS. Run `npm run typecheck`; fix the callers it reports in `MemberListByEvent.tsx` by removing the second fetch (Task 7 replaces it with the search).
- [ ] **Step 5: Commit** `fix: members list no longer exposes the pool; add admin alias search`.

### Task 3: B1, the member directory for trade and festival admins

**Files:**
- Modify: `app/admin/team/components/MemberManagement.tsx:56-67`
- Modify: `app/api/auth/check/route.ts`, `lib/auth-client.ts` (`AuthSummary`)
- Test: `app/admin/team/components/__tests__/MemberManagement.scope.test.tsx` (create)

**Interfaces:**
- Produces: `AuthSummary.tradeAdminIds: string[]`, the trade ids of `envAdmin` grants. `SIGNED_OUT.tradeAdminIds` is `[]`. Task 9 uses it.
- Behaviour: with the `global` role, `MemberManagement` fetches `/api/members?includeInactive=true` as today. Otherwise it fetches `/api/members?environmentId=<selectedEnvironmentId>` and shows "Select a trade in the header" when none is selected. The cache key includes the trade id.

- [ ] **Step 1: Write the failing tests:** mock `useAuthSummary` and `useEnvironmentContext`. `it("a trade admin loads the selected trade's members")` asserts the fetch URL contains `environmentId=env-a`; `it("the global admin loads every member")` asserts `includeInactive=true` and no `environmentId`.
- [ ] **Step 2: Run** `npx vitest run app/admin/team/components/__tests__/MemberManagement.scope.test.tsx`. Expected: the trade-admin test FAILS.
- [ ] **Step 3: Implement** the summary field and the scoped fetch.
- [ ] **Step 4: Run** the new test and `MemberManagement.exportMapping.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `fix: member directory loads the selected trade for non-global admins`.

### Task 4: Password rights per scope, and keeping the session

**Files:**
- Modify: `app/api/festivals/[id]/route.ts:41-52`
- Modify: `app/api/environments/[id]/route.ts:42-48`
- Create: `lib/auth/refresh-grant.ts`
- Test: `tests/unit/api/set-passwords.test.ts`

**Interfaces:**
- Produces: `refreshOwnGrant(scope: { festivalId: string } | { environmentId: string; kind: "admin" | "member" }, newVersion: number): Promise<void>` in `lib/auth/refresh-grant.ts`. It reads the session and, if it holds the grant of exactly that role and scope, rewrites it with `v = newVersion` through `addGrant` and `writeSession`. Otherwise it does nothing.
- Rights: festival admin password: `festivalAdmin` of that festival or `global`. Trade admin and member passwords: `envAdmin` of that trade, `festivalAdmin` of its festival, or `global`. Clearing (`null`) follows the same rights.

- [ ] **Step 1: Write the failing tests:**
  - `it("a festival admin sets their own festival password")`: 200, hash changed.
  - `it("a trade admin sets the trade admin and member passwords of their trade")`: 200.
  - `it("a trade admin cannot set passwords of another trade (404)")`.
  - `it("a festival admin sets a new trade admin password after it was cleared")`: PUT `adminPassword: null`, then a new value; 200 both times.
  - `it("an admin who changes their own password stays signed in")`: trade admin sets the trade admin password, then `GET /api/environments/A` with the same cookie jar returns 200.
  - `it("changing the own password keeps the other grants")`: session with a member grant on B too; after the change both grants are present with B's version unchanged.
- [ ] **Step 2: Run** `npx vitest run tests/unit/api/set-passwords.test.ts`. Expected: the new tests FAIL with 403 or 401.
- [ ] **Step 3: Implement** the new rights checks and `refreshOwnGrant`, called after the update with the version returned by the repository.
- [ ] **Step 4: Run** the same file and `tests/unit/auth`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: admins set the passwords of their own scope and keep their session`.

### Task 5: Trade dates inside festival dates

**Files:**
- Create: `lib/domain/trade-dates.ts`
- Modify: `lib/validations/environment.ts` (`startDate` and `endDate` optional in `createEnvironmentSchema`; the end-after-start refine runs only when both are given)
- Modify: `app/api/environments/route.ts` (POST), `app/api/environments/[id]/route.ts` (PUT), `app/api/festivals/[id]/route.ts` (PUT)
- Test: `tests/unit/domain/trade-dates.test.ts` (create), `tests/unit/api/environments-create.test.ts`, `tests/unit/api/festivals.test.ts`

**Interfaces:**
- Produces in `lib/domain/trade-dates.ts`:
  - `assertTradeWithinFestival(trade: { startDate: Date; endDate: Date }, festival: { startDate: Date; endDate: Date }): void`. Throws `BadRequestError("Start date must not be before the festival starts")` or `BadRequestError("End date must not be after the festival ends")`. Comparison by calendar day (UTC date part).
  - `findStrandedTrades(festivalId: string, range: { startDate: Date; endDate: Date }): Promise<{ id: string; name: string }[]>`.
- Route behaviour: POST without dates takes the festival's dates. POST and PUT outside the festival are 400 with the message above. Festival PUT whose new range strands trades is 409 `"Trades outside the new dates: Bar, Gate"`.

- [ ] **Step 1: Write the failing tests:**
  - Domain: same day as the festival is allowed; one day before start throws the start message; one day after end throws the end message.
  - `it("POST without dates takes the festival dates")`.
  - `it("PUT with an end date after the festival is 400")`.
  - `it("festival PUT that shrinks past a trade is 409 and names it")`, and `it("festival PUT that widens the range is 200")`.
- [ ] **Step 2: Run** the three test files. Expected: FAIL.
- [ ] **Step 3: Implement** `trade-dates.ts` and call it from the three routes.
- [ ] **Step 4: Run** the three files. Expected: PASS.
- [ ] **Step 5: Commit** `feat: trade dates stay inside their festival`.

### Task 6: Pulling a pool member onto a shift registers them

**Files:**
- Modify: `lib/domain/allocation.ts` (`createManualAssignment`)
- Modify: `app/api/assignments/route.ts` (audit entry for the registration)
- Test: `tests/unit/domain/manual-booking-pull-in.test.ts` (create)

**Interfaces:**
- Consumes: Task 1's scope.
- Changes: `createManualAssignment(data)` returns `{ assignment, registered: boolean }`. When the member has no registration in the shift's trade, it creates `EnvironmentRegistration` with status `"REGISTERED"` and the assignment in one `prisma.$transaction`. `registered` is `true` only then. The route writes an extra audit entry (`AuditAction.CREATE`, `EntityType.TEAM_MEMBER`, as `app/api/environments/[id]/registrations/route.ts` does) when `registered` is true. Callers of `createManualAssignment` that read the old return value are updated.
- Order of checks inside the transaction: shift exists → marker (capacity 0) refused → status allows `ASSIGNMENT_MANUAL` → `assertNoCrossTradeOverlap` → registration (if missing) → assignment.

- [ ] **Step 1: Write the failing tests:**
  - `it("booking an unregistered member registers them and books the shift")`.
  - `it("booking a registered member does not create a second registration")`, expects `registered: false`.
  - `it("an overlapping booking in another trade is refused and leaves no registration")` (Review Focus 3).
- [ ] **Step 2: Run** `npx vitest run tests/unit/domain/manual-booking-pull-in.test.ts`. Expected: FAIL with "Member is not registered for this event".
- [ ] **Step 3: Implement** the transaction and update the route and other callers (`grep -rn createManualAssignment app lib`).
- [ ] **Step 4: Run** the new file, `tests/unit/domain`, and `tests/unit/api/overlap-routes.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: admins pull pool members onto shifts; the booking registers them`.

### Task 7: Pool search in the shift picker and on the team page

**Files:**
- Create: `components/features/Team/PoolSearch.tsx`
- Modify: `components/features/LaneCalendar/sidebar/ShiftPropertiesPanel.tsx:107-119` and its assign UI
- Modify: `app/admin/team/components/MemberListByEvent.tsx` (the "unregistered members" section around line 275 and 390)
- Test: `tests/unit/components/pool-search.test.tsx` (create)

**Interfaces:**
- Consumes: Task 2's `GET /api/members?environmentId=&pool=`; Task 6's booking.
- Produces: `PoolSearch({ environmentId: string; excludeIds: string[]; onPick: (member: { id: string; alias: string }) => void })`. Input labelled "Find someone by alias"; queries after 2 characters with a 250 ms debounce; lists matches not in `excludeIds`; shows "No one with that alias" for an empty result.
- Shift picker: registered members first (unchanged list), then `PoolSearch`. After a pick that books an unregistered member, a toast says `"<alias> added to <trade name>"`. If `GET /api/environments/[id]/members/[memberId]/missing-attributes` returns missing questions, the toast adds `" (required questions not answered yet)"` as a warning; the booking is not blocked.
- Team page: the full unregistered list is replaced by `PoolSearch`; picking registers the member through the existing `POST /api/environments/[id]/registrations` call.

- [ ] **Step 1: Write the failing tests:** one character triggers no fetch; two characters fetch `pool=ab` once after the debounce; `excludeIds` are hidden; picking calls `onPick` with `{ id, alias }`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/components/pool-search.test.tsx`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `PoolSearch` and wire it into both places.
- [ ] **Step 4: Run** the new test, `tests/unit/MemberList.test.tsx` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: find and add pool members by alias`.

### Task 8: Password field with Reset

**Files:**
- Create: `components/ui/PasswordSetting.tsx`
- Modify: `app/admin/setup/components/FestivalForm.tsx:240-250`, `app/admin/setup/components/EnvironmentSettings.tsx:248-266`
- Test: `tests/unit/components/password-fields.test.tsx`

**Interfaces:**
- Produces: `PasswordSetting({ label: string; isSet: boolean; value: string; onChange: (value: string) => void })`. Not set: a password input. Set: the text "Set ✓" and a "Reset" button; Reset shows an empty password input and "Cancel"; Cancel hides the input and calls `onChange("")`. Callers send the field only when `value` is non-empty, as today.

- [ ] **Step 1: Write the failing tests:** `isSet=false` shows the input; `isSet=true` shows "Set ✓" and no input; Reset shows the input; Cancel hides it and calls `onChange("")`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/components/password-fields.test.tsx`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** the component and use it for the festival admin, trade admin and member passwords.
- [ ] **Step 4: Run** the same file plus `festival-form.test.tsx` and `environment-settings.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: set passwords show Reset instead of an input`.

### Task 9: Setup page as festival bar, trade list and trade editor

**Files:**
- Modify: `app/admin/setup/page.tsx` (drop `selectedFestivalId` state; tab "Event Settings" becomes "Festival and trades")
- Modify: `app/admin/setup/components/FestivalForm.tsx` (festival bar)
- Create: `app/admin/setup/components/TradeList.tsx`
- Modify: `app/admin/setup/components/EnvironmentSettings.tsx` (trade editor only)
- Test: `tests/unit/components/setup-page-festival.test.tsx`, `tests/unit/components/environment-settings.test.tsx`, `tests/unit/components/trade-list.test.tsx` (create)

**Interfaces:**
- Consumes: `useEnvironmentContext()` (`selectedEnvironmentId`, `selectedEnvironment`, `environments`, `setSelectedEnvironmentId`, `refreshEnvironments`); `useAuthSummary()` with `tradeAdminIds` (Task 3); `PasswordSetting` (Task 8); Task 5's server date rules.
- Produces:
  - `useSetupFestival(): { festivalId: string | null; selectFestival: (id: string) => void }` in `app/admin/setup/page.tsx` or a sibling hook file. `festivalId` is the selected trade's `festivalId`; `selectFestival` sets it while no trade of that festival is selected, and clears the trade selection when it belongs to another festival.
  - `TradeList({ festivalId: string; onNew: () => void })`: the festival's trades (name, date range via `formatEnvironmentDateRange`, status). Clicking a row calls `setSelectedEnvironmentId(id)`; the selected row is highlighted.
  - `EnvironmentSettings({ festival: { id: string; startDate: string; endDate: string }; mode: "edit" | "new"; onDone: () => void })`. Renders nothing in `"edit"` mode without a selected trade of that festival. `"new"` prefills dates from `festival`.
- Role views follow the spec table: global sees all festivals and "New festival"; festival admin sees their festival without "New festival"; a trade admin without a festival grant sees only `EnvironmentSettings` for the selected trade, with the trade admin and member `PasswordSetting`s.
- The "Shift Templates" and "Team Attributes" tabs receive `festivalId` from `useSetupFestival`.

- [ ] **Step 1: Write the failing tests:**
  - `it("selecting a trade in the list selects it in the header context")`.
  - `it("a header switch to a trade of another festival moves the festival bar and shows that trade's values")` (Review Focus 4): rerender with a new `selectedEnvironmentId`, expect the festival name and the trade name input to be the new ones.
  - `it("with no trade selected there is no editable form")`: no "Update" button, no name input.
  - `it("a new trade starts with the festival's dates")`.
  - `it("a trade admin sees only their trade's editor")` (Review Focus 5).
- [ ] **Step 2: Run** the three component test files. Expected: new tests FAIL.
- [ ] **Step 3: Implement** the hook, `TradeList`, and the reduced `EnvironmentSettings`; remove the "Select an environment from the header" banner and the `PUT …/${selectedEnvironmentId}` path when no trade is selected.
- [ ] **Step 4: Run** the three files, `template-manager-library.test.tsx`, `attribute-definitions.test.tsx` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: setup picks the festival, lists its trades and shares the header selection`.

### Task 10: B2, identity page: empty member list, create member, password field

**Files:** found during reproduction; start at `app/(routes)/app/identity/page.tsx`, `components/MemberList.tsx`, `components/CreateProfileForm.tsx`.
**Test:** `tests/unit/components/identity-page-trade.test.tsx` or `tests/unit/MemberList.test.tsx`.

This task follows superpowers:systematic-debugging. The cause is not established.

- [ ] **Step 1: Reproduce** in the browser on the seeded database, signed in once as global admin and once with `bar-member-2026`: open `/app/identity`, note the members request, its status and body, and what "Create member" does (requests, console). Write the findings into the task's commit message draft.
- [ ] **Step 2: Write a failing test** that reproduces the established cause (one test per distinct cause).
- [ ] **Step 3: Run** it. Expected: FAIL for the reproduced reason.
- [ ] **Step 4: Fix** the cause; run the test and `tests/unit/CreateProfileForm.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `fix: identity page <established cause>`.

### Task 11: B3, the Prisma model warning

**Files:** `lib/db.ts:18-32`

- [ ] **Step 1: Reproduce:** stop any dev server, run `npx prisma generate`, start `npm run dev`, load `/admin`, and check the server log for "Prisma client missing models".
- [ ] **Step 2a, warning absent:** delete the dev-only check in `lib/db.ts` (the schema and generated client already guarantee the models; `npm run db:verify` remains for manual checks). Run `npm test`. Expected: PASS.
- [ ] **Step 2b, warning present:** stop and hand back to systematic-debugging with the log; do not change the check blindly.
- [ ] **Step 3: Commit** `chore: drop the stale Prisma model check` (2a only).

### Task 12: Rename the second level to "Trade" in the UI

**Files:** from the inventory; `docs/user-manual/USER-MANUAL.md`.

- [ ] **Step 1: Build the inventory:** `grep -rnE "\b(Environments?|Events?)\b" app components lib --include=*.tsx --include=*.ts | grep -vE "import|interface|type |Prisma|EntityType|Core Event|/api/|/admin/events"`, then go through it by hand and keep only user-visible strings (JSX text, labels, placeholders, toasts, `title`, `aria-label`, error messages returned to the client). Save it to the scratchpad, not the repo.
- [ ] **Step 2: Replace** each kept string ("Environment" → "Trade", "Event" meaning the child level → "Trade", plural forms accordingly). Leave "Core Event".
- [ ] **Step 3: Update** the user manual's wording the same way.
- [ ] **Step 4: Run** `npm test`. Fix tests that assert the old strings by updating the expected text only. Expected: PASS. Run `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Re-run** the inventory grep. Expected: only identifiers, paths and "Core Event" remain.
- [ ] **Step 6: Commit** `refactor: call the second level "Trade" in the UI`.

### Task 13: End-to-end checks

**Files:**
- Create: `tests/e2e/setup-and-pull-in.spec.ts`

**Interfaces:** seeded passwords from `prisma/seed.ts`: festival admin `starlight-admin-2026`, Bar admin `bar-admin-2026`; global from `ADMIN_PASSWORD`.

- [ ] **Step 1: Write the tests:**
  - Festival admin creates a trade; its date fields show the festival's dates.
  - Clicking a trade in setup changes the header's trade, and switching in the header highlights it in setup.
  - Bar admin opens a Bar shift, finds a member registered only in Gate by alias, books them; the member appears in the Bar team list.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/setup-and-pull-in.spec.ts --project=chromium` with the database container running. Expected: 3 passed.
- [ ] **Step 3: Run** `npx playwright test --project=chromium`. Expected: everything passes except `first-run.spec.ts`, which needs an empty database.
- [ ] **Step 4: Commit** `test: e2e for trade setup and pool pull-in`.

### Task 14: Final verification

- [ ] **Step 1:** `npm run typecheck`, `npm run lint`, `npm test`. Expected: all pass; report counts.
- [ ] **Step 2:** Strike the done items in `docs/superpowers/TODO.txt` and mark F5 as done in `docs/superpowers/reviews/2026-11-01-multi-env-todo-findings.md`.
- [ ] **Step 3: Commit** `docs: close the manual-test items`. Do not push.
