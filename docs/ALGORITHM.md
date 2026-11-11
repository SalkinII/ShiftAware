# ShiftAware Allocation Algorithm

The allocation algorithm assigns team members to shifts fairly, respecting hard constraints and optimizing for soft scoring factors. It runs during the ASSIGNING event status.

---

## File Architecture

| File                              | Role                                                                                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/algorithm/types.ts`          | Interfaces: AssignmentState (incl. reservedSlots), AllocationRule, AlgorithmWeights, AlgorithmResult, Violation, ConstraintViolation, AssignmentScore |
| `lib/algorithm/can-assign.ts`     | Unified pure gate: max shifts, capacity, overlap/rest, FILTER rules (client-safe)                                                               |
| `lib/algorithm/optimizer.ts`      | Main entry point: `runAssignmentAlgorithm()` — 3-phase orchestration; calls `canAssign` in Phase 1+2                                            |
| `lib/algorithm/scorer.ts`         | Scoring functions: calculatePreferenceScore, calculateExperienceBalance, calculateWorkloadFairness, calculateCoreShiftCoverage, scoreAssignment |
| `lib/algorithm/validator.ts`      | Constraint functions: validateMinimumShifts, validateShiftCapacity, validateNoOverlaps, validateRestPeriod                                      |
| `lib/algorithm/rule-validator.ts` | Attribute rules: evaluateRule, filterByRules, validateComplementaryRules, BALANCE reservedSlots helpers                                         |

---

## Entry Point

```typescript
// lib/domain/allocation.ts → runAllocation() calls:
runAssignmentAlgorithm(
  members: TeamMemberWithRelations[],
  shifts: ShiftWithRelations[],
  eventConfig: { weights, minRestMs, maxShiftsPerPerson, allocationRules }
): AlgorithmResult
```

Invoked by: `POST /api/assignments` with `{ environmentId, dryRun, scope?, seed?, inputHash? }`.

---

## Algorithm Phases

### Phase 1 — Preference-Based Matching

For each member with WANT preferences (top 10), for each preferred shift:

1. Check `validateShiftCapacity()` — skip if shift is full
2. Check `validateNoOverlaps()` — skip if member has overlapping shift (including rest period)
3. Check `evaluateRule()` for each AllocationRule matching this shift type — skip if rule violated
4. Assign member to shift. Update AssignmentState.

**Effect:** Preference voters get priority. Hard constraints are enforced before scoring.

### Phase 2 — Score-Based Filling

For each unfilled shift slot, collect remaining candidates (not yet assigned, no overlap, rules pass):

1. `filterByRules()` — remove candidates violating allocation rules for this shift type
2. Score each candidate with `scoreAssignment()` — weighted sum of 4 factors
3. Sort by score descending, assign highest scorer
4. Repeat until shift is full or candidates exhausted

**Effect:** Remaining capacity filled optimally. Workload balanced, experience distributed.

### Phase 3 — Post-Hoc Validation

After all assignments are made:

1. `validateMinimumShifts()` — check each member meets minimum shift count (if configured)
2. `validateRestPeriod()` — scan all member assignments chronologically, report gaps < minRestMs
3. `validateComplementaryRules()` — check each shift has complementary attribute coverage (REQUIRE_ONE / REQUIRE_RATIO)

**Effect:** Violations collected and returned in AlgorithmResult.violations. Assignments are NOT rolled back — violations are advisory.

---

## Scoring Model

```typescript
interface AlgorithmWeights {
  preferenceMatch: number; // default: 0.35
  experienceBalance: number; // default: 0.25
  workloadFairness: number; // default: 0.15
  coreShiftCoverage: number; // default: 0.05
}
```

**Scoring factors:**

| Factor              | What it measures                                                      | Score range |
| ------------------- | --------------------------------------------------------------------- | ----------- |
| `preferenceMatch`   | WANT → +100, DONT_WANT → -50, none → 0                                | -50 to 100  |
| `experienceBalance` | Prefer members whose level differs from current shift average         | 0–100       |
| `workloadFairness`  | Prefer members with fewer current assignments                         | 0–100       |
| `coreShiftCoverage` | Prefer members for their "core" shift type (from template.type match) | 0 or 100    |

**Overall score:** `Σ(factor * weight)` — normalized to 0–100 range.

---

## Constraint System

### Hard Constraints (enforced — candidates filtered out)

| Constraint               | Function                              | What it checks                                               |
| ------------------------ | ------------------------------------- | ------------------------------------------------------------ |
| Capacity                 | `validateShiftCapacity()`             | `shift.capacity > current assigned count`                    |
| Overlap                  | `validateNoOverlaps()`                | No shift time ranges overlap for member (+ rest buffer)      |
| Rest period              | `validateNoOverlaps()` with minRestMs | Gap between shifts ≥ minRestHours from config                |
| Max shifts               | Checked inline in optimizer           | `memberShifts[memberId].length < maxShiftsPerPerson`         |
| Allocation rule (direct) | `evaluateRule()`                      | Member attribute satisfies rule (EQUALS/NOT_EQUALS/CONTAINS) |

### Soft Constraints (scored against — never block assignment)

- Workload fairness, experience balance, core shift coverage

### Allocation Rules

Rules are stored in `EnvironmentConfig.allocationRules` (JSON array). Each rule:

```typescript
interface AllocationRule {
  id: string;
  shiftType: string; // template type to match (e.g. "MOBILE_TEAM")
  attribute: string; // attribute name to check (e.g. "firstAid")
  operator: "EQUALS" | "NOT_EQUALS" | "CONTAINS";
  value: string; // expected value (e.g. "true")
  balanceMode?: "REQUIRE_ONE" | "REQUIRE_RATIO";
  minRatio?: number; // for REQUIRE_RATIO (e.g. 0.4)
  maxRatio?: number; // for REQUIRE_RATIO (e.g. 0.6)
}
```

**REQUIRE_ONE (default):** At least one member on each matching shift must satisfy the rule. Members who don't satisfy it are filtered out only if no one else on the shift does.

**REQUIRE_RATIO:** A configurable min/max ratio of members on each shift must satisfy the rule (e.g. 40–60% female). Checked post-hoc in Phase 3.

---

## Configuration Mapping

Config stored in `EnvironmentConfig.algorithmWeights` (JSON) and `EnvironmentConfig.balanceThresholds` (JSON).

**UI sliders → algorithm weights:**

```
fairnessWeight slider (0–100)
  → workloadFairness: (fairnessWeight / 200)
  → experienceBalance: (fairnessWeight / 200) * 1.67

preferenceWeight slider (0–100)
  → preferenceMatch: (preferenceWeight / 100) * 0.35

coreShiftCoverage: fixed at 0.05
```

**Balance thresholds:**

- `minRestHours` → threaded as `minRestMs = minRestHours * 3600000` to optimizer
- `maxShiftsPerPerson` → threaded as hard cap to optimizer

**Config flow:**

```
UI sliders (DistributionSettings.tsx)
  → handleSave() → PUT /api/environments/{id}/config
  → EnvironmentConfig.algorithmWeights (DB, canonical 4-factor format)
  → loadConfig() → reverse-maps to slider values for display
  → AssignmentsService.runAllocation() → extracts weights + thresholds
  → runAssignmentAlgorithm() → optimizer
```

---

## Preview Mode

`POST /api/assignments` with `{ "environmentId": "...", "dryRun": true, "scope"?: { "memberIds": [...] } }`:

- Draws a fresh 32-bit seed; both shuffles use a seeded generator (`lib/algorithm/random.ts`)
- Runs all 3 phases; does NOT write to the database
- Returns `seed`, `inputHash` (SHA-256 of the canonical inputs), proposed assignments, violations, rule summaries, member aliases and shift coverage

Commit: `{ "environmentId": "...", "dryRun": false, "seed": ..., "inputHash": "..." }` (plus the same scope):

- Without seed and inputHash: 400
- In one serializable transaction: rechecks the trade status, reloads the inputs and recomputes the input hash; if it differs: 409 "Data changed since preview, preview again", nothing written
- Otherwise reruns with the seed, which reproduces the preview, and replaces the assignments in the same transaction (with a scope, only the scoped members' assignments)
- A serialization failure from a concurrent write (Prisma P2034, Postgres 40001) gets the same 409

Inputs are loaded in a fixed order (members by id, shifts by start time and id, preferences by shift id), so the seed alone decides the shuffles. Only preferences for this trade's assignable shifts (capacity above zero) are loaded, so the top-10 WANT slice is not spent on other trades or on marker shifts. A scoped run passes the bookings of members outside the scope, with their roles and attributes, as fixed: they fill coverage, roles and balance rules, and count toward the workload average.

---

## Data Flow Diagram

```
EnvironmentConfig (DB)
  └─► runAllocation(environmentId, { dryRun, scope, seed, inputHash })
        ├─ EnvironmentRepository.findById(environmentId) → config
        ├─ Load members + shifts (with preferences, attributes)
        ├─ Parse: weights, minRestMs, maxShiftsPerPerson, allocationRules
        └─► runAssignmentAlgorithm(members, shifts, eventConfig)
              ├─ Phase 1: preference matching + rule filtering
              ├─ Phase 2: score-based filling + rule filtering
              └─ Phase 3: post-hoc validation
                    ├─ validateMinimumShifts()
                    ├─ validateRestPeriod()
                    └─ validateComplementaryRules()
              └─► AlgorithmResult { assignments, violations, scores, explanations }
        ├─ If dryRun: return result with seed and inputHash (no writes)
        └─ If commit: hash must match → delete (trade or scope) → create, one transaction

Route → audit log → response
```

---

## Testing

**Location:** `tests/unit/algorithm/`

| File                     | Tests                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `scorer.test.ts`         | Each scoring function: preference match, experience balance, workload fairness, core coverage                    |
| `validator.test.ts`      | Each constraint: capacity, overlap, rest period, minimum shifts                                                  |
| `rule-validator.test.ts` | evaluateRule (EQUALS/NOT_EQUALS/CONTAINS), filterByRules, validateComplementaryRules (REQUIRE_ONE/REQUIRE_RATIO) |
| `optimizer.test.ts`      | Full 3-phase runs: happy path, capacity full, overlap skip, max shifts, rest period violation, rule filtering    |
| `helpers.ts`             | Factory functions: buildMember(), buildShift(), buildPreference(), buildAssignmentState()                        |

**Run:**

```bash
npm test                                           # All tests
npx vitest run tests/unit/algorithm/              # Algorithm tests only
npx vitest run tests/unit/algorithm/optimizer.test.ts  # Single file
```
