# Festival and trade setup, pool pull-in, and the manual-test bugs

**Branch:** `feature/multi-environment-scoping`
**Input:** the user's manual-test notes in `docs/superpowers/TODO.txt` (commit `72b2d798`)
**Date:** 2026-11-02

## Goal

Make festival and trade setup follow one obvious flow, let admins pull any member of the global pool onto their trade's shifts, call the second level "Trade" everywhere in the UI, and fix the bugs found in the manual test.

## Concepts

- **Festival** (`model Festival`): the parent. It has a name, dates and a festival admin password.
- **Trade** (`model Environment`): a child of one festival, e.g. Bar, Gate, Stage. It has a name, dates, a status, a trade admin password and a member password. "Trade" is the UI name only. Prisma models, identifiers, route paths, cache keys and audit history keep the name `Environment`.
- **Pool**: every `TeamMember`. Members are global (unique alias) and serve in any trade through `EnvironmentRegistration`.

## Track 1: bugs

Each bug gets a failing test that reproduces it before the fix (systematic debugging). Where the cause below is marked "to reproduce", it is not established yet.

| ID | Bug | Known so far |
|---|---|---|
| B1 | A trade admin gets "Failed to fetch members" on the team page | `app/admin/team/components/MemberManagement.tsx` calls `GET /api/members?includeInactive=true` without `environmentId`. `app/api/members/route.ts` answers 400 "environmentId is required" to anyone without the global grant. Fix: pass the selected trade, and keep the unscoped list for the global admin. |
| B2 | The identity page shows no members; "create member" does not create one; no password can be entered | `MemberList` loads members only when an environment is selected in context. The rest: to reproduce. |
| B3 | Dev server warns "Prisma client missing models" | The schema has all three models and the current generated client passes the same check in `lib/db.ts`. To reproduce on a fresh dev-server start. If it does not recur, remove the stale check or base it on the generated client's model list. |
| B4 | `POST /api/assignments` books shifts outside the caller's trade | Access is checked against `environmentId` from the body (`environmentFromBody`), but `createManualAssignment` (`lib/domain/allocation.ts`) never checks that the shift belongs to that trade. Fix: take the trade from the shift, or refuse a mismatch. |
| B5 | Any session with a role in a trade can list the whole pool | `GET /api/members?environmentId=…&includeUnregistered=true` needs only a role in that trade, so a member grant returns every active member. Replaced by the alias search in the pull-in section. |

Item "PUT /api/environments/null 409" from the TODO list is fixed by the setup flow below, which removes the empty editable form.

## Track 2: setup flow

### Layout of `/admin/setup`, tab "Event Settings" (renamed "Festival and trades")

1. **Festival bar.** Festival picker, "New festival", and the festival's name, dates and admin password.
2. **Trade list.** The selected festival's trades with name, dates and status, and "+ New trade".
3. **Trade editor.** Opens below the list for the selected trade, or for a new trade. Name, dates, status, and the trade passwords.

With no trade selected, only the list is shown. No form can save without a target, which removes the `PUT /api/environments/null` path.

The "Shift Templates" and "Team Attributes" tabs follow the same festival selection.

### One selection, everywhere

The setup page and the header switcher share one selection (`EnvironmentContext`):

- Clicking a trade in the setup list selects it in the header.
- Selecting a trade in the header switches the setup page to that trade's festival and highlights the trade.
- The setup page keeps no festival state of its own; the festival is derived from the selected trade, or from the festival picker when no trade of it is selected yet.

### Dates

- A new trade's dates are prefilled with its festival's dates.
- A trade's dates must lie within its festival's dates. The server refuses dates outside with 400 naming the field.
- Creating a trade without dates takes the festival's dates on the server too.
- Changing a festival's dates is refused with 409 when any of its trades would fall outside them. The message lists those trades.

### Password fields

For the festival admin password and both trade passwords:

- Not set: the password input is shown.
- Set: "Set ✓" and a **Reset** button. Reset shows an empty input and **Cancel**. Saving with the input empty keeps the stored password.
- Server rules are unchanged: at least 8 characters, unique across all passwords, and grants of the old password stop working.

### Who sets which password

Every admin sets the passwords of their own scope. A higher admin can always reset a lower one, including one that was cleared.

| Password | Set by |
|---|---|
| Global admin | Deployment environment (`.env`), not in the UI |
| Festival admin | The festival admin of that festival, or the global admin |
| Trade admin and member | The trade admin of that trade, the festival admin of its festival, or the global admin |

Today `PUT /api/festivals/[id]` lets only the global admin set the festival admin password, and `PUT /api/environments/[id]` lets only the festival admin or the global admin set trade passwords. Both checks change to the table above.

An admin who changes the password their own grant came from keeps their session: the route writes the grant again with the new version counter. Without this, the version check in `getAccessContext` would drop the grant and sign them out.

### Who sees what on the setup page

| Role | Festival bar | Trade list and "+ New trade" | Trade editor | Passwords shown |
|---|---|---|---|---|
| Global admin | All festivals, "New festival" | Yes | Yes | Festival admin, trade admin, member |
| Festival admin | Own festival, no "New festival" | Own festival | Yes | Festival admin, trade admin, member |
| Trade admin | Hidden | Hidden | Own trade only | Trade admin, member |

Anchors: `POST /api/festivals` needs `global`; `PUT /api/festivals/[id]` and `POST /api/environments` need `festivalAdmin`; `PUT /api/environments/[id]` needs `envAdmin`.

## Track 2: pull-in from the pool

### Rule

A member gets into a trade in one of two ways:

1. **The member joins** with the trade's member password, at login or from the identity page. Unchanged.
2. **An admin pulls them in.** A trade admin, festival admin or global admin books any pool member onto a shift of a trade they administer, or registers them in that trade from the team page. The admin's action stands for the member's consent. The member is registered in that trade in the same transaction as the booking, and an audit entry records it.

After registration, the existing reach rule (`requireMemberInReach`) gives the admin access to the member's profile and answers. No extra exception is needed.

### Still strict

- An admin books only shifts of a trade they administer (B4).
- The cross-trade overlap rule (`assertNoCrossTradeOverlap`) applies to every booking. A member is never booked into two overlapping shifts.
- The trade's status rules (`assertEventStatusAllows`) apply as before.

### Picker

- The shift picker (`ShiftPropertiesPanel`) lists the trade's registered members first.
- Below them, a search by alias over the whole pool. It needs at least 2 characters and returns at most 20 matches. The full pool is never listed.
- The search needs an admin role in the trade. It returns alias and id only.
- When a pulled-in member has not answered the trade's required questions, the picker shows a warning. The booking still goes through.

### Code changes

- `createManualAssignment`: replace "Member is not registered for this event" with registration in the same transaction.
- `GET /api/members`: drop `includeUnregistered`; add the admin-only alias search.
- `MemberListByEvent`: use the alias search instead of the full pool list.

## Track 2: rename to "Trade"

- Every visible "Environment", and every leftover "Event" that means the child level, becomes "Trade": header, switcher, sidebar, setup, team, identity, schedule and distribution pages, toasts, API and domain error messages, and the user manual.
- Stays: "Core Event" (shift priority, another concept), route paths, identifiers, models and audit history.
- The plan starts with a grep inventory of the strings, so the change is checked against a list.

## Testing

- **Unit:** password rights per the table, including a festival admin resetting a cleared trade password and an admin keeping their session after changing their own password; trade dates inside festival dates; festival date change refused when it strands a trade; booking auto-registers; booking a shift of another trade is refused; overlap rule still blocks a pulled-in member; alias search needs an admin role and 2 characters.
- **Component:** password field with Reset and Cancel; setup page with no trade selected shows no form.
- **E2E (Chromium):** a festival admin creates a trade and the dates are prefilled; selecting a trade in setup selects it in the header and back; a trade admin finds a pool member by alias, books them, and sees them in the team list.
- **Bugs:** a failing reproduction per bug before its fix.

## Out of scope

- Renaming `Environment` in code or database.
- Member-level admin rights (`EnvironmentRegistration.role = ADMIN`).
- Findings F6, F7, F8 and F9 from `docs/superpowers/reviews/2026-11-01-multi-env-todo-findings.md`.
