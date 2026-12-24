# Architecture after the refurbish — 2026-12-24

End state of branch `feature/arch-refurbish`. Starting point: `docs/superpowers/specs/2026-12-24-arch-refurbish-baseline.md`.
Work items A2–A6.

## 1. How a request travels

```
Pages (setup, team, schedule, calendar, identity)
  ├─ EnvironmentContext  → apiGet<EnvironmentSummary[]>("/api/environments")
  │                        one selected trade shared by /app and /admin
  ├─ useCache            → cached reads (4 files)
  └─ apiFetch / apiGet / apiPost / apiPut / apiPatch / apiDelete (lib/api/client.ts)
        ↓ every call: JSON body + Content-Type, throws ApiRequestError(status, message),
          unwraps the { data } envelope
withAccess(resolveScope, minRole)  → 46 route handlers under app/api/**
        ↓ orchestration                    ↓ simple CRUD
   lib/domain/** (allocation, swap, …)   ─→ lib/repositories/** → Prisma → PostgreSQL
```

- **One client data layer.** All client reads and mutations go through `lib/api/client.ts`
  (`apiFetch` and its method helpers). No raw `fetch(` remains under `app/**`, `components/**`,
  `lib/contexts`, `lib/hooks` outside `app/api/**`. Failures raise `ApiRequestError` with the server
  message and `status`, so callers branch on status (403/404/429) and surface the message instead of
  silently ignoring `res.ok`.
- **One cache invalidation path.** `invalidateCache(...keys)` in `lib/cache/invalidateCache.ts`
  dispatches the single `shiftaware:cache-invalidate` event. `invalidateEventCache` and
  `invalidateIdentity` delegate to it; components only listen. Cache key format is unchanged
  (`shifts:event:<id>`, `event-templates-*` kept to avoid breaking listeners and tests).
- **No Prisma in the browser bundle.** `app/admin/audit/page.tsx` reads `AuditAction` and
  `EntityType` from `lib/constants/audit.ts`; the remaining client imports from `@prisma/client`
  are type-only. Client `Role` imports are `import type`.
- **Selected trade** is written to both `selectedEnvironmentId` and `adminSelectedEnvironmentId`
  and restored from either, so `/app` and `/admin` share the active trade while older tabs still
  work. The switcher re-reads `/api/festivals` when the environment list changes (stale festival
  headings fixed).

## 2. Levels and where a setting lives

The hierarchy is unchanged: Global (TeamMember profile + answers, SystemConfig) → Festival (dates,
admin password, attribute library, template library) → Trade = Environment (dates, passwords, status,
weights, limits, rules, required attributes, active templates) → Trade records (shifts,
registrations, scheduled shifts, markers).

Setting surfaces now carry a level badge (`components/ui/ScopeBadge.tsx`: Global / Festival / Trade):

| Setting | Level | Edited at | State after refurbish |
| --- | --- | --- | --- |
| Festival name, dates, admin password | Festival | `FestivalForm.tsx` | badge added; global admin password still has no UI (env var only) |
| Trade name, dates, passwords | Trade | `EnvironmentSettings.tsx` | badge added; status still read-only there (transition stays on schedule page); a set password still cannot be cleared |
| Weights, min/max shifts, rest, rules | Trade | `DistributionSettings.tsx` | badge + trade name in the heading; max input accepts 0; min error clears on edit |
| Attribute library | Festival | `AttributeDefinitions.tsx` | legend explains festival vs trade scope; edit/create/delete library buttons only for festival/global admin |
| Attribute required in trade | Trade | same tab, same list | checkbox + required/optional labelled as trade-only; delete dialog and toast say “removed from this trade”, requirement unlink only |
| Template library / active in trade | Festival / Trade | `TemplateManager.tsx` | heading shows Festival → Trade with the trade name; edit/new/delete buttons hidden without festival/global admin |
| Member answers incl. blackouts | Global member | Identity and profile modals | unchanged; blackouts are still UTC whole hours without units |
| Session timeout, default avatar set | System | seeded only | `SystemConfig` still never read; session timeout from env var |
| Plan markers, scheduled shifts | Trade | schedule page / no UI | unchanged |

`SystemConfig` remains dead storage; leaving it is intentional until a settings need appears.

Follow-up (2026-12-24): `docs/superpowers/specs/2026-12-24-ui-level-cues-spec.md` (A7–A9) adds the
Festival badge to the existing festival editor, the Global/Trade badge and trade name to the Member
Directory, the Trade badge to Trade Members, and the Trade badge + trade name to the Availability
Heatmap. A final pass (`docs/superpowers/specs/2026-12-24-european-date-time-spec.md`, A11–A12)
switches every displayed and exported date and time to day-first European format with 24-hour times.

## 3. Route guard and scoping — fixed and known limits

Applied in A4 (with tests):

| Route | Change |
| --- | --- |
| `PUT /api/environments/[id]/config` | requires `CONFIG_MUTATE` (allowed in PLANNING, OPEN_FOR_PREFERENCES, ASSIGNING; blocked in FINALIZED, COMPLETED) |
| `DELETE /api/environments/[id]/attributes/[attrId]` | verifies the definition belongs to the trade’s festival (404 otherwise) |
| `DELETE /api/environments/[id]/attribute-requirements` | verifies the definition belongs to the trade’s festival (404 otherwise) |
| `POST /api/shifts/templates/[id]/schedule` | verifies the template exists and belongs to the trade’s festival (or is global), 404 otherwise |
| `DELETE /api/preferences` | requires the profile to be registered in the shift’s trade, matching POST |
| `POST /api/auth/grants` | with `memberId`: profile must exist (404) and, when not yet registered, must have no registration in any trade (403), matching the registrations route |

Known limits kept by design (recorded as OE-0002):

- The session holds password grants only (`Grant = { role, scopeId, v }`); there is no per-member
  identity. So `PUT /api/members/[id]` still lets any member in reach edit a profile in their trade,
  `POST /api/members` keeps minRole `member` for the join flow, and `teamMemberId` in
  `/api/preferences` remains client-supplied. Binding these needs a per-member session token, which
  is a larger change.
- Two write paths still set `required`: `/attribute-requirements` (envAdmin) and `/attributes`
  (festivalAdmin). The setup UI uses `/attribute-requirements`; the attributes route keeps
  `required` for create-with-requirement. Merging them is left for a follow-up.
- `/api/conflicts*`, `/api/assignments/swap`, `/api/environments/current`,
  `/api/shifts/[id]/cleanup`, `/api/shifts/from-scheduled/[id]`, `/api/shifts/templates/[id]/schedule`
  have no UI caller but are covered by tests or scripts; they are kept as API-only contract (OE-0001).

## 4. Stale code removed in A2

- Deleted: `components/features/ConflictWizard/`, `components/ui/AttributeFieldEditor.tsx`,
  `ProgressBar.tsx`, `StatusBadge.tsx` (+ its test), `ShiftCardActions.tsx`,
  `components/features/LaneCalendar/nodes/DaySeparatorNode.tsx`, both unused LaneCalendar barrels,
  `lib/types/calendar-view.ts`, `app/admin/team/manage/page.tsx` (e2e paths now point at `/admin/team`).
- Still duplicated, left for a follow-up: three preference-voting UIs (ShiftBlockNode,
  ShiftPreferencePanel, MyShiftsList), two shift side panels in two folders, two attribute editor
  implementations (one removed; the admin form and member field editor remain), three member lists
  with their own loading code, and old “event” naming in cache keys and props.

## 5. Verification

`npm run typecheck`, `npm run lint` (0 errors), `npm run test` (161 files, 963 tests), `npm run build`
passed on the branch. After the level-cue follow-up: 161 files, 968 tests.
