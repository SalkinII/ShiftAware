# Spec — Complete scope-level cues in the admin UI

- **Register ids:** A7, A8, A9, A10
- **Plan / architecture:** A5 (setting levels), S5 (UI level-cue walkthrough)
- **Author:** n8n Werk
- **Date:** 2026-12-24
- **Status:** implemented

## Problem and intent
The refurbish introduced the Global / Festival / Trade scope badges, but a live walkthrough found
surfaces that still hide their level or trade context (S5): the existing festival editor has no
Festival badge, Member Directory has no Global/Trade cue, Trade Members has a name only, and the
Availability Heatmap only inherits trade context from the header switcher. Global is defined in
`ScopeBadge` but rendered nowhere.

## Scope
### In scope
- Show the level badge and name on the existing festival edit form (A7).
- Show Global on the global admin's Member Directory and Trade plus trade name for a trade admin;
  show Trade on Trade Members (A8).
- Show an Availability Heatmap heading with Trade badge and trade name (A9).
- Verify and close the loop (A10).

### Non-goals
- Renaming the Event Setup navigation and remaining "event" copy across the app and user manual
  (tracked as a deferred delta-ledger entry).
- Redesigning `ScopeBadge` colours or changing API/authorization behaviour.

## Requirements
| Id | Requirement | Origin |
| --- | --- | --- |
| A7 | FestivalEditForm renders an "Editing: <festival>" heading and a Festival ScopeBadge. | S5 |
| A8 | MemberManagement renders Global or Trade according to the admin's scope, plus the trade name for a trade admin; MemberListByEvent renders a Trade ScopeBadge. | S5 |
| A9 | DistributionControlCenter renders an Availability Heatmap heading with a Trade ScopeBadge and the selected trade name. | S5 |
| A10 | Tests, typecheck, lint and build pass; targets and ledger updated. | human |

## Acceptance criteria
- [x] Existing festival editor shows the Festival badge and heading (A7) — test: `tests/unit/components/festival-form.test.tsx` (“shows the Festival level badge when editing an existing festival”).
- [x] Member Directory shows Global for global admin and Trade + trade name for a trade admin (A8) — test: `app/admin/team/components/__tests__/MemberManagement.scope.test.tsx`.
- [x] Trade Members header shows the Trade badge (A8) — test: `app/admin/team/components/__tests__/MemberListByEvent.mobile.test.tsx` (“shows the Trade scope badge in the header”).
- [x] Heatmap view shows the Trade badge, trade name and heading (A9) — test: `app/admin/team/components/distribution/__tests__/DistributionControlCenter.flow.test.tsx`.
- [x] Quality gates pass and factory validates (A10) — `npm test` 161 files / 968 tests, `npm run typecheck`, `npm run lint` 0 errors / 418 warnings, `npm run build`, validator OK.

## Deterministic outputs (C3)
No generated outputs; badge labels and scope attributes are fixed literals rendered in DOM order.

## Architecture decisions (C1)
No new ADR: this finishes the existing ScopeBadge decision from A5.

## Shortcuts and deviations (A5/B5)
Admin navigation and remaining "event" wording stay unchanged; recorded as closed decision OE-0003 in `factory/ledger/open-ends.yaml`.

## Targets check
- E1 attack surface: unchanged (presentation only).
- E2 run cost: unchanged (no new requests).
- E3 efficiency: one shared badge component continues to be reused.
- E4 UX/UI appeal: levels become visible on the remaining settings and list surfaces.
