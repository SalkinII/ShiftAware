# Architecture baseline — 2026-12-24 (starting point for the refurbish)

Snapshot taken before the refurbish on branch `feature/arch-refurbish`. Findings come from a code survey
(no product changes were made to produce this document). Numbered sources: S1 (wiring and stale code),
S2 (scoping and settings), S3 (docs/superpowers/reviews/2026-11-01-multi-env-todo-findings.md).
Work items: A1–A6.

## 1. How a request travels

```
Pages (setup, team, schedule, calendar, identity)
  ├─ EnvironmentContext  → GET /api/environments (selected trade, kept in two localStorage keys)
  ├─ useCache            → 4 files only
  └─ inline fetch()      → ~106 sites in 33 files, each reading the envelope its own way
        ↓ every call
withAccess(resolveScope, minRole)  → 46 route handlers under app/api/**
        ↓ orchestration                    ↓ simple CRUD
   lib/domain/** (allocation, swap, …)   ─→ lib/repositories/** → Prisma → PostgreSQL
```

- Only `useCache` is a shared client abstraction. Mutations ignore `res.ok` in the heatmap, canvas and
  identity page; several reads swallow errors into `[]`. Three cache-invalidation mechanisms coexist.
- `app/admin/audit/page.tsx` imports Prisma enums as values, pulling Prisma into the client bundle.
- Environment selection is stored under `selectedEnvironmentId` (member) and `adminSelectedEnvironmentId`
  (admin), so `/app` and `/admin` never share the active trade.

## 2. Levels and where a setting lives

Global (TeamMember profile + answers, SystemConfig) · Festival (dates, admin password, attribute and
template library) · Trade = Environment (dates, passwords, status, weights, limits, required attributes) ·
Trade records (shifts, registrations, scheduled shifts, markers). Member answers are stored once and shared
across trades.

| Setting | Level | Edited at | Problem found |
| --- | --- | --- | --- |
| Festival name, dates, admin password | Festival | `app/admin/setup/components/FestivalForm.tsx` | global admin password has no UI |
| Trade name, dates, passwords | Trade | `app/admin/setup/components/EnvironmentSettings.tsx` | a set password cannot be cleared |
| Trade status and transition | Trade | schedule page only | read-only in Setup |
| Weights, min/max shifts, allocation rules | Trade | `DistributionSettings.tsx` | panel never names the trade; min is a column, max sits in JSON; max input rejects 0; server accepts 0 |
| Attribute definitions | Festival | `AttributeDefinitions.tsx` | two write APIs set `required` at different roles; “Delete attribute” only unlinks yet toasts “deleted” |
| Attribute required in a trade | Trade | same list | library and trade requirement mixed, no level shown |
| Shift templates (library / active in trade) | Festival / Trade | `TemplateManager.tsx` | one panel mixes both levels; trade admins see edit buttons that return 403 |
| Member answers incl. blackouts | Global member | Identity and profile modals | blackouts are UTC whole hours with no units |
| Session timeout, default avatar set | System | seeded only | `SystemConfig` is never read; session timeout comes from an env var |
| Plan markers, scheduled shifts | Trade | schedule page / no UI | `/api/shifts/templates/[id]/schedule` has no UI caller |

## 3. Wiring gaps

- **Orphan components (6):** ConflictWizard (only caller of `/api/conflicts*`), AttributeFieldEditor,
  ProgressBar, StatusBadge (test only), ShiftCardActions (commented out), DaySeparatorNode; plus two unused
  barrels (`components/features/LaneCalendar/index.ts`, `nodes/index.ts`).
- **Orphan page:** `app/admin/team/manage/page.tsx` (no link points at it).
- **Unused lib:** `lib/types/calendar-view.ts`; 51 unused exports across `lib/**`; old “event” naming in
  cache keys and props.
- **Routes without a UI caller (6):** `/api/assignments/swap`, `/api/environments/current`,
  `/api/health` (scripts), `/api/shifts/[id]/cleanup` (script), `/api/shifts/from-scheduled/[id]`,
  `/api/shifts/templates/[id]/schedule`. The first five are covered by tests or scripts and were treated as
  API-only contract during the refurbish (see delta ledger).
- **Duplicated UI:** 3 preference-voting UIs (ShiftBlockNode, ShiftPreferencePanel, MyShiftsList), 2 shift
  side panels in two folders, 2 attribute editors, 3 member lists each with its own fetch/loading/error code;
  `/api/members?environmentId=`, `/api/festivals` and templates are fetched in several components.

## 4. Scope gaps in the route guard

Every route is wrapped by `withAccess(resolveScope, minRole)`, but some handlers act wider than the role
that guards them.

| Route | Guard | Gap |
| --- | --- | --- |
| `PUT /api/members/[id]` | member | any member in reach can edit another member’s global profile |
| `POST /api/members` | member | any member can create and register a profile, bypassing the zero-registration rule |
| `POST/DELETE /api/preferences` | member | `teamMemberId` comes from the client, not the session |
| `PUT /api/environments/[id]/config` | trade admin | no status guard, while shifts and markers lock |
| `DELETE /api/environments/[id]/attributes/[attrId]` | festival admin | does not verify the definition belongs to the trade’s festival; unlinks only |
| `POST /api/environments/[id]/attribute-requirements` | trade admin | second write path for `required` at a lower role than the attributes route |
| `POST /api/shifts/templates/[id]/schedule` | trade admin | never checks the template belongs to the trade’s festival |
| `POST /api/auth/grants` | session | trusts `memberId` from the client |

## 5. Refurbish order

A2 stale cleanup → A3 one client data layer → A4 scope hardening → A5 levels visible → A6 verification.
