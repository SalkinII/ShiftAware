# Role passwords and scoped access — design

**Date:** 2026-11-01
**Branch:** `feature/multi-environment-scoping`
**Resolves:** F10, F1 and F4 of `docs/superpowers/reviews/2026-11-01-multi-env-todo-findings.md`
**Out of scope:** F5 (full "event" → "trade" rename) and F6 ("Not available" windows) get their own specs. F2, F3, F7, F8 and F9 are defects handled by debugging. Only F9's rule appears here (§6).

## 1. Intent

A group is a group. Each trade (Environment) is entered with its own password, and nobody sees beyond what their passwords unlock. Separation of concerns comes from four kinds of password, not from per-person accounts:

1. **Member:** one password per trade.
2. **Trade admin:** one password per trade.
3. **Festival admin:** one password per festival.
4. **Global admin:** one password, in the environment.

Within a group, people are trusted to play along. Across groups, the software enforces order without getting in the way. Above all, no person is ever booked on two overlapping shifts, in any trade or festival, whether or not anyone can see both.

**Success:**
- A trade admin who logs in can see and change only their trade, and the server enforces this.
- Every API route declares its required role and scope, and a test fails when one does not.

**Vocabulary:** new UI labels use **Trade** for the Environment concept. Code identifiers keep `Environment`.

## 2. Roles and rights

Each role acts inside its scope. A higher grant includes the rights of a lower one within its scope. A festival-admin grant covers every trade of that festival.

| Area | Member (trade) | Trade admin (trade) | Festival admin (festival) | Global admin |
|---|---|---|---|---|
| See the trade calendar, shifts, own assignments | ✓ | ✓ | ✓ all trades in the festival | ✓ |
| Preferences, swap requests for own profile | ✓ | ✓ | ✓ | ✓ |
| Own profile and answers to required questions | ✓ | ✓ | ✓ | ✓ |
| Members list | own trade | own trade | festival's trades | all |
| Create a member (auto-registered into the current trade) | self only | ✓ | ✓ | ✓ |
| Shifts, markers, schedule, trade-specific templates | — | ✓ | ✓ | ✓ |
| Status transitions, config, allocation, dry run, redistribute, conflicts | — | ✓ | ✓ | ✓ |
| Pick which festival questions the trade requires | — | ✓ | ✓ | ✓ |
| Create or edit festival questions, festival template library | — | — | ✓ | ✓ |
| Create trades, set trade admin and member passwords | — | — | ✓ | ✓ |
| Create festivals, set festival admin passwords, global templates | — | — | — | ✓ |
| Audit log and rollback, permanent member delete | — | — | — | ✓ |

## 3. Passwords

**Schema.** Additive, nullable columns:

- `Festival`: `adminPasswordHash String?`, `adminPwVersion Int @default(0)`
- `Environment`: `adminPasswordHash String?`, `adminPwVersion Int @default(0)`, `memberPasswordHash String?`, `memberPwVersion Int @default(0)`

**Hashing.** One module (`lib/auth/passwords.ts`) owns `hashPassword` and `verifyPassword`, using the existing scrypt `salt:key` format moved out of `lib/auth.ts`. A plaintext password is never stored, logged or returned. APIs expose only `isSet: boolean`.

**Uniqueness.** Setting a password checks it against every stored hash and against the global admin password. A match is rejected with "password already in use". So a password always resolves to exactly one grant. The minimum length is 8.

**Change.** Setting a new password replaces the hash and increments that scope's `pwVersion`. Sessions holding the old version lose that grant on their next request.

**Unset (`null`).** The scope cannot be entered at that level. A higher admin still reaches it. A new trade stays closed until a festival admin or the global admin sets its passwords.

**Who sets what:**
- The global admin sets festival admin passwords.
- A festival admin sets the admin and member passwords of their trades. The global admin can too.
- No one sets or reads their own level's password.

These are write-only fields in the existing components only:
- `FestivalForm`: "Festival admin password"
- `EnvironmentSettings`: "Trade admin password" and "Member password"

Each field renders only for a role allowed to set it.

**Environment variables:**
- `ADMIN_PASSWORD_HASH` / `ADMIN_PASSWORD` is the global admin.
- `USER_PASSWORD(_HASH)` is removed from the code, `.env.example` and the docs.

**Seed.** The seed sets fixed development passwords for its festival and its three trades, and prints them at the end of seeding.

## 4. Session and login

**Cookie.** One httpOnly cookie, `session`, replaces `authenticated` and `user_role`. It is signed with `lib/crypto` `signValue` and carries the existing `SESSION_TIMEOUT_MINUTES` expiry. Payload:

```
{ grants: [ { role: "member" | "envAdmin" | "festivalAdmin" | "global", scopeId: string | null, v: number } ], exp: number }
```

`scopeId` is `null` only for `global`. `v` is the scope's `pwVersion` at grant time.

**Login.** `POST /api/auth/login` keeps the same page and the same single field.
- The password is matched against the global admin password first, then against all festival and environment hashes.
- A match starts a fresh session with that one grant. No match returns the existing generic error.
- Landing pages:
  - global admin and festival admin: `/admin/setup`
  - trade admin: `/admin/shifts/schedule`
  - member: `/app/identity`

**Adding a grant.** `POST /api/auth/grants` requires a valid session.
- It matches a password and appends its grant. A grant already held is replaced, not duplicated.
- If the grant is a member grant and the client sends a selected profile, the server registers that profile into the trade.
- The environment switcher's "Join Another" becomes a password field. It never lists trades the session does not hold.

**Per-request checks.**
- `middleware.ts` verifies signature and expiry only, with no database access. `/admin/*` additionally requires at least one admin grant (`envAdmin`, `festivalAdmin`, `global`).
- The route guard (§5) loads the current `pwVersion` of the scopes in use. It drops stale grants and rewrites the cookie. With no grant left, it responds 401 and the client returns to `/login`.

**Visibility.**
- Accessible trades are the session's trade grants plus every trade of its festival grants. A global grant sees all.
- `GET /api/environments`, `GET /api/festivals` and `GET /api/environments/current` return only accessible items.
- `EnvironmentContext` and the switcher list only these, grouped by festival. Groups are keyed by festival id.

**Member identity.**
- The selected profile stays client-side, consistent with the trust-within-a-group decision.
- Member-level writes (preferences, swap requests, own answers) are accepted only if the profile is registered in a trade the session holds.
- `x-member-id`, `isEnvironmentAdmin`, `getVisibleAttributeDefinitionIds` and `EnvironmentRegistration.role` / `EnvironmentRole` are removed. Removing the column and enum needs a migration, and nothing reads them.

**Logout.** It clears the cookie.

## 5. Route guard and inventory

**Module.** `lib/auth/access.ts`

- `getSession()` returns the verified grants with stale versions removed.
- `requireAccess(scope, minRole)`. `scope` is one of `{ environmentId }`, `{ festivalId }` or `"global"`. It resolves a trade to its festival for hierarchy checks. It throws:
  - `UnauthorizedError` (401) when there is no valid session.
  - `ForbiddenError` (403) when the scope is within the session's grants but the role is too low.
  - `NotFoundError` (404) when the scope is outside the session's grants, so the existence of other groups' data is not revealed.

`withErrorHandling` maps these to responses.

**Wrappers.**
- `withAccess(minRole, resolveScope, handler)` replaces `withAuth`. `resolveScope(request, params)` derives the scope from the path, from a lookup (shift, marker, template, swap request, registration → environment), or from a required `environmentId` query or body field.
- `withPublic(handler)` marks the intentionally open routes.

**Gate test.** A unit test scans every `app/api/**/route.ts` file. It fails if any exported `GET`, `POST`, `PUT`, `PATCH` or `DELETE` handler is not wrapped in `withAccess` or `withPublic`.

**Inventory.** Roles: **M** member, **TA** trade admin, **FA** festival admin, **G** global, **P** public. "Scope from" names how `resolveScope` derives the environment or festival.

| Route | Method | Min role | Scope from |
|---|---|---|---|
| `auth/login`, `auth/logout`, `auth/check`, `health` | all | P | — |
| `auth/grants` (new) | POST | any session | — |
| `assignments` | GET | M | `environmentId` query (required) |
| `assignments` | POST, DELETE | TA | `environmentId` body / assignment → shift → environment |
| `assignments/swap` | POST | TA | shifts → environment (both must be in scope) |
| `audit`, `audit/rollback` | GET, POST | G | global |
| `conflicts` | GET | TA | `environmentId` query (required) |
| `conflicts/resolve` | POST | TA | body → environment |
| `environments` | GET | any session | filtered to accessible |
| `environments` | POST | FA | `festivalId` body |
| `environments/current` | GET | any session | filtered to accessible |
| `environments/[id]` | GET | M | path |
| `environments/[id]` | PUT | TA | path (password fields: FA) |
| `environments/[id]` | DELETE | FA | path → festival |
| `environments/[id]/assignments/preview`, `/redistribute` | POST | TA | path |
| `environments/[id]/attribute-requirements` | GET | M | path |
| `environments/[id]/attribute-requirements` | POST, DELETE | TA | path |
| `environments/[id]/attributes` | GET | M | path |
| `environments/[id]/attributes` | POST | FA | path → festival (create in library and attach) |
| `environments/[id]/attributes/[attrId]` | PUT, DELETE | FA | path → festival |
| `environments/[id]/config` | GET | M | path |
| `environments/[id]/config` | PUT | TA | path |
| `environments/[id]/distribution/analysis`, `/heatmap` | GET | TA | path |
| `environments/[id]/members/[memberId]/missing-attributes` | GET | M | path |
| `environments/[id]/registrations` | GET | M | path |
| `environments/[id]/registrations` | POST | M (self, profile) / TA (any) | path |
| `environments/[id]/registrations/[memberId]` | GET | M | path |
| `environments/[id]/registrations/[memberId]` | PUT, DELETE | TA | path |
| `environments/[id]/templates` | GET | M | path |
| `environments/[id]/templates` | POST | TA | path |
| `environments/[id]/templates/[templateId]`, `/reorder` | DELETE, PATCH | TA | path |
| `environments/[id]/transition` | POST | TA | path |
| `festivals` | GET | any session | filtered to accessible |
| `festivals` | POST | G | global |
| `festivals/[id]` | PUT | FA (password field: G) | path |
| `festivals/[id]/attribute-definitions` | GET | M | path (definitions visible to members of its trades) |
| `festivals/[id]/attribute-definitions` | POST | — | **removed** (side-route endpoint; creation stays on `environments/[id]/attributes` POST) |
| `markers` | GET | M | `environmentId` query (required) |
| `markers` | POST | TA | body `environmentId` |
| `markers/[id]` | PATCH, DELETE | TA | marker → environment |
| `members` | GET | M | `environmentId` query (required); members registered there |
| `members` | POST | M (self, auto-registered to current trade) / TA | body `environmentId` (required) |
| `members/[id]` | GET, PUT | M (own profile) / TA (registrant of a held trade) | member → registrations ∩ accessible |
| `members/[id]` | DELETE | TA | member → registrations ∩ accessible (unregisters from that trade) |
| `members/[id]/attributes` | GET, POST | M (own) / TA | member → registrations ∩ accessible; answers limited to questions required by accessible trades |
| `members/[id]/joinable-environments` | GET | — | **removed** (replaced by password join) |
| `members/[id]/permanent` | DELETE | G | global |
| `preferences` | GET, POST, DELETE | M | shift → environment; profile must be registered there |
| `shifts` | GET | M | `environmentId` query (required) |
| `shifts` | POST | TA | body `environmentId` |
| `shifts/[id]` | GET | M | shift → environment |
| `shifts/[id]` | PUT, DELETE | TA | shift → environment |
| `shifts/[id]/cleanup` | DELETE | TA | shift → environment |
| `shifts/from-scheduled/[scheduledId]` | POST | TA | scheduled → environment |
| `shifts/templates` | GET | M | `environmentId` or `festivalId` query (required) |
| `shifts/templates` | POST | TA (trade template) / FA (festival library) / G (global) | body |
| `shifts/templates/[id]` | GET | M | template → environment or festival |
| `shifts/templates/[id]` | PUT, DELETE | as POST, by the template's scope | template → environment or festival |
| `shifts/templates/[id]/schedule` | POST | TA | target `environmentId` |
| `swap-requests` | GET, POST | M | shift → environment; profile must be registered there |
| `swap-requests/[id]` | GET | M | request → shift → environment |
| `swap-requests/[id]` | PUT, DELETE | M (own request) / TA | request → shift → environment |

Attribute questions keep the existing endpoints that the existing tab uses:
- `environments/[id]/attributes` for create-and-attach, plus edit and delete.
- `environments/[id]/attribute-requirements` for picking.
- `festivals/[id]/attribute-definitions` GET to list the library.

The side route's create endpoint (`festivals/[id]/attribute-definitions` POST) is removed with its tests.

## 6. Overlap rule outside the allocator

The allocator already blocks cross-trade overlaps through `canAssign` → `validateNoOverlaps` with assignments from all other environments. The same check must hold for every path that creates an assignment:
- manual assignment (`assignments` POST)
- swap execution (`assignments/swap`, `swap-requests/[id]` PUT on accept)
- conflict resolution (`conflicts/resolve`)

Each of these loads the member's assignments in every other environment, regardless of the session's grants. It rejects a direct overlap with a 409 that names only "another trade", never which one.

Current behaviour of these routes is unverified. The plan starts with a failing test per route. The F9 reproduction (allocator case) is a separate debugging task.

## 7. Screens

**F1, attribute questions.**
- The existing `/admin/setup` "Team Attributes" tab (`AttributeDefinitions`) is the only surface. It shows the festival's question library with a checkbox (required by this trade) and a required/optional setting per question.
- Create and edit render only for FA and G, keep the existing name normalization (lowercase, whitespace → `_`), and show the options input only for SELECT and MULTISELECT.
- Validation errors show the response's field-level `details`.
- Removed:
  - `app/admin/environments/[id]/attributes/page.tsx`
  - the "Manage attribute questions" link in `EnvironmentSettings`
  - `festivals/[id]/attribute-definitions` POST (§5)

**F4, member registration.**
- `CreateProfileForm` loses the "Register for Event" select. A new profile is registered into the trade it was created from: the member grant's trade on `/app/identity`, or the admin's current trade in "Create New Member" (`MemberListByEvent`), which reuses the same form.

**Switcher (`EnvironmentSwitcher`, `MemberEnvironmentSwitcher`).**
- Lists only accessible trades. "Join Another" is a password field posting to `auth/grants`.
- Dismissal on outside click and Escape is part of the F2 fix, not this spec.

**Login page.** The copy no longer says "event password". The field is labelled "Password".

## 8. Migration and rollout

- One Prisma migration adds the §3 columns and drops `EnvironmentRegistration.role` and the `EnvironmentRole` enum. Apply with `prisma migrate deploy`.
- After deploy, only the global admin can enter until festival and trade passwords are set. The deployment notes state this, and drop `USER_PASSWORD(_HASH)`.
- Existing sessions (old cookies) become invalid at deploy. Everyone logs in again.

## 9. Testing

- `passwords`: hash and verify, uniqueness rejection, `pwVersion` increment.
- `access`: `requireAccess` across the role × scope matrix (in scope, sibling trade, other festival, too low a role). Status codes 401, 403 and 404.
- Gate test: every route handler wrapped (§5).
- Login and grants: each password kind lands on the right grant; adding a grant; a stale grant is dropped after a password change.
- Overlap: one test per §6 route showing the cross-trade overlap rejected.
- Registration: a profile created under a member grant is registered into that trade; "Join Another" registers the selected profile.
- e2e: login flows updated from the user password to seeded trade passwords; first-run e2e (global admin, empty DB) still passes.

## 10. Documentation

- User manual: the login and setup chapters (password kinds, where to set them, "Join Another").
- The local architecture document for access control is created and verified (local-only, not committed).
