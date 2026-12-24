# Spec — European date and time display

- **Register ids:** A11, A12
- **Plan / architecture:** S6
- **Author:** n8n Werk
- **Date:** 2026-12-24
- **Status:** implemented

## Problem and intent
A pass over UI and exports found mixed date/time presentation: en-US month-first dates
("Jun 20th, 2026", "Dec 24, 2026"), ISO-style timestamps in CSV/PDF headers, browser-locale
PDF generation, a 12-hour time picker default, a native time input, and US-formatted native date
inputs when the browser locale is en-US (S6). The UI should read day-first with 24-hour times
everywhere.

## Scope
### In scope
- One shared date-format utility for full dates, short days, timestamps and ranges (A11).
- Convert shift dates, calendar details, audit UI/CSV/filename, PDF timestamps and filenames,
  identity blackouts, time picker defaults, template start time and native date/time display (A11).
- Verify with tests and quality gates (A12).

### Non-goals
- Changing stored timestamps, API payload formats or timezone handling.
- Changing the en-GB textual range style (`26 Jun 2026 – 29 Jun 2026`) that already reads day-first.

## Requirements
| Id | Requirement | Origin |
| --- | --- | --- |
| A11 | Every UI/export date is day-first (e.g. `20 Jun 2026`, `20.06.2026`, `Sat 20 Jun`) and every time is 24-hour (`HH:mm`); no en-US `MMM d, yyyy` / `MMM do, yyyy` or locale-default `toLocaleString()` remains. | S6 |
| A12 | Tests, typecheck, lint and build pass; targets and ledger updated. | human |

## Acceptance criteria
- [x] Shared date-format helpers return European day-first/24-hour outputs (A11) — test: `tests/unit/date-format.test.ts`.
- [x] Shift display date is "20 Jun 2026" and times remain 24-hour (A11) — test: `tests/unit/shift-display.test.ts`.
- [x] Calendar selected-shift date is day-first (A11) — helpers used in `app/(routes)/app/calendar/page.tsx` and `MyShiftsList.tsx`; verified in live UI and tests.
- [x] Audit UI/CSV/filename and PDF timestamps use day-first dates (A11) — test: `tests/export.test.ts`.
- [x] Time pickers default to 24-hour and template start time uses the 24-hour picker (A11) — test: `tests/unit/components/time-picker.test.tsx`.
- [x] Native date/datetime inputs display European day-first/24-hour text while storing ISO values (A11) — test: `tests/unit/components/temporal-input.test.tsx`.
- [x] Member blackout display is day-first (A11) — test: `components/features/Identity/__tests__/AttributeValueField.test.tsx`.
- [x] Quality gates pass and factory validates (A12) — `npm test` 163 files / 975 tests, `npm run typecheck`, `npm run lint` 0 errors / 418 warnings, `npm run build`, factory validator OK.

## Deterministic outputs (C3)
Format helpers use explicit en-GB locale and fixed patterns; tests run with a fixed TZ where dates cross UTC.

## Architecture decisions (C1)
No new ADR: this finishes the en-GB, 24-hour convention recorded in the distribution-cleanup design.

## Shortcuts and deviations (A5/B5)
Native temporal controls reveal the browser-local editor on focus so keyboard and picker editing stay usable; logged as OE-0004 in `factory/ledger/open-ends.yaml`.

## Targets check
- E1 attack surface: unchanged.
- E2 run cost: unchanged.
- E3 efficiency: one shared formatting module reduces duplicated format calls.
- E4 UX/UI appeal: readable European dates and 24-hour times throughout.
