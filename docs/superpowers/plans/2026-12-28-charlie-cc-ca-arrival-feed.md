# Charlie CC & CA Arrival Feed Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the Charlie arrival filter into Charlie CC (C01–C14) and Charlie CA (C16–C23) in the Arrivals Live Feed on the AOCC Overview tab and the standalone Arrivals Feed tab, without changing any gate mapping, stand assignment, or other module.

**Architecture:** Keep `resolveArrivalMapping` and `StandGateStore` as the only mapping authority. Add one pure helper, `src/utils/arrivalSubArea.ts`, that takes the resolved arrival mapping and classifies a Charlie arrival as `Charlie CC`, `Charlie CA`, or the parent `Charlie` by exact gate match against the live `arrivalMappings` in `StandGateStore`. Only `ArrivalsPanel.tsx` (used by both tabs) consumes the helper.

**Tech Stack:** React 19, TypeScript, Vite, tsx test scripts, Playwright (`playwright-core` + Edge) for runtime check.

**Spec:** This plan. The approved design and the user's confirmed 22-gate list are copied into the Global Constraints below.

## Global Constraints

- Confirmed Charlie arrival gates: CC = C01–C14 (14), CA = C16–C23 (8). Total 22.
- Excluded from CC/CA: C12A, C15, C15A (remote departure gates in `DEFAULT_REMOTE_DEPARTURE_GATES`). C12 remains mapped to Stand B06.
- Exact gate matching only. `C12` and `C12A` must never match each other. `C15` and `C15A` must never match each other. `C1` and `C01` may match (existing zero-padding normalization).
- Never classify from the stand alone when a gate exists. Never change a flight's operation. Never create a new mapping or edit `DEFAULT_ARRIVAL_MAPPINGS` / `stand-gate-mappings.json`.
- Parent area stays `Charlie` in `resolveArrivalMapping`, Action Plan, ITT Bus, Paging Placard, Gate Change Monitor, Connection Alerts, Flight Details.
- Preserve the 22 existing Charlie arrivals and every other area filter: ALL, Alpha, Golf, H1, Juliet, Remote, Concourse D, Concourse F, Unmapped.
- Allow CC and CA to be selected together, and with any other area.
- Saved preference `'Charlie'` must load as `['Charlie CC', 'Charlie CA']`. Do not reset other saved areas.
- Theme tokens only. No `slate`/`gray`/`black`/`white` classes, no `dark:`, no raw hex, no inline colors. `npm run test:compliance` must pass.
- Do not modify `P2-DXB-OPS-23DEC`. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`.
- Do not add WebSocket connections or new stores. `StandGateStore` already syncs mapping changes (`useChatSocket.ts` calls `applyServerMappings`, and `useStandGateStore` re-renders).
- Add a minimal mapping-review flag when an authorized Charlie arrival has an excluded gate. Do not invent a stand.
- uberdesigner studio is not used: this change is filter logic, not a visual redesign.

## Current Behavior (from inspection)

- `src/App.tsx` renders `ArrivalsPanel` with `isAoccOverview={true}` on the AOCC Overview tab (`activeTab === 'all'`, lines ~714–731) and `isAoccOverview={false}` on the Arrivals Feed tab (`activeTab === 'arrivals'`, lines ~783–799). Both get the same `arrivalFlights` prop (`filterByShift` already applied upstream in `App.tsx` line 468). A PiP panel also renders `ArrivalsPanel` (~line 1064).
- `src/components/ArrivalsPanel.tsx`:
  - `SelectableArrivalArea = ArrivalArea | 'Unmapped'`.
  - `ARRIVAL_AREA_LABELS`, `ALL_SELECTABLE_ARRIVAL_AREAS` (9 items), `AOCC_ARRIVAL_AREA_GRID_ORDER` (9 items) all include `'Charlie'`.
  - `areaCounts` (lines ~262–279), `filteredFlights` (lines ~282–318), and `sortField === 'area'` (lines ~341–344) call `resolveArrivalMapping(...)` and use `.arrivalArea`.
  - AOCC Overview area buttons use a 4-column grid (`grid-cols-2 lg:grid-cols-4`) with an ALL button plus `AOCC_ARRIVAL_AREA_GRID_ORDER`.
  - Standalone tab uses `ALL_SELECTABLE_ARRIVAL_AREAS` in one horizontal-scroll row.
  - The table Area badge (line ~1020) and PiP/mobile card badge (line ~1582) show `mapping.arrivalArea`.
- `src/utils/standGateStore.ts` `DEFAULT_ARRIVAL_MAPPINGS` already has the correct 22 Charlie entries (C01→F02 … C14→B08, C16→B09 … C23→F13). `DEFAULT_REMOTE_DEPARTURE_GATES` contains `C12A`, `C15`, `C15A`. No mapping change is needed.
- `getNormalizationKeys` in `standGateMapping.ts` strips suffixes (`C12A` yields key `C12`). Do NOT use it for CC/CA gate matching. Use exact canonical matching.
- `UserPreferencesStore.getSelectedArrivalAreas` / `setSelectedArrivalAreas` store a string array per user in `workspacePreferences.selectedArrivalAreas`.
- `src/tests/aoccOverviewFilters.test.ts` asserts the 9-item AOCC grid order and static `grid-cols-2 lg:grid-cols-4`. `src/tests/multiAreaFilter.test.ts` uses `['Alpha', 'Charlie']` and expects `'Charlie'` in `ALL_SELECTABLE_ARRIVAL_AREAS`.

## Review Focus

- Gate `C12A` on an authorized arrival must not count as CC (C12) or CA. Expected: parent `Charlie` badge with a mapping-review hint, visible only under ALL.
- A flight whose `gateNumber` is missing but whose stand maps to C01–C23 (for example EK236 stand D04 → A11 is Alpha; a Charlie example is stand F02 → C01) must classify from the mapped gate, not from the stand text alone.
- A saved preference `['Alpha', 'Charlie']` must load and show Alpha + CC + CA flights, and stay saved for that user only.
- When mappings change through `StandGateStore.applyServerMappings` (server or WebSocket), counts and visible rows must update without a reload.
- A Charlie flight in the parent fallback (unclassified) must count in ALL and in no sub-area.

---

### Task 1: Sub-area classifier helper

**Files:**
- Create: `src/utils/arrivalSubArea.ts`
- Test: `src/tests/charlieSubArea.test.ts`

**Interfaces:**
- Produces:
  - `export type CharlieSubArea = 'Charlie CC' | 'Charlie CA';`
  - `export type ArrivalDisplayArea = ArrivalArea | 'Unmapped' | CharlieSubArea;`
  - `export function canonicalGateKey(raw?: string): string;`
  - `export function getCharlieSubAreaForGate(gateRaw: string | undefined, mappings?: StandGateMappingItem[]): { subArea?: CharlieSubArea; reviewRequired: boolean };`
  - `export function resolveArrivalDisplayArea(flight: { aircraftParkingPosition?: string; gateNumber?: string; aircraftTerminal?: string }, mappings?: StandGateMappingItem[]): { area: ArrivalDisplayArea; mappedGate: string; reviewRequired: boolean };`
  - `export const EXCLUDED_CHARLIE_ARRIVAL_GATES = ['C12A', 'C15', 'C15A'] as const;`

- [ ] **Step 1: Write the failing test**

```ts
// src/tests/charlieSubArea.test.ts
import { canonicalGateKey, getCharlieSubAreaForGate, resolveArrivalDisplayArea } from '../utils/arrivalSubArea';
import { DEFAULT_ARRIVAL_MAPPINGS, DEFAULT_REMOTE_DEPARTURE_GATES } from '../utils/standGateStore';

const CC = ['C01','C02','C03','C04','C05','C06','C07','C08','C09','C10','C11','C12','C13','C14'];
const CA = ['C16','C17','C18','C19','C20','C21','C22','C23'];
// assert each CC gate → 'Charlie CC', each CA gate → 'Charlie CA', reviewRequired false
// assert C12A, C15, C15A → subArea undefined, reviewRequired true
// assert canonicalGateKey('C1') === canonicalGateKey('C01') === 'C1'
// assert canonicalGateKey('C12A') === 'C12A' !== canonicalGateKey('C12')
// assert canonicalGateKey('C15A') === 'C15A' !== canonicalGateKey('C15')
// assert 'C12A','C15','C15A' are in DEFAULT_REMOTE_DEPARTURE_GATES and none of the 22 are in it
// assert arrival {aircraftParkingPosition:'F02', gateNumber:''} → area 'Charlie CC', mappedGate 'C01'
// assert arrival {aircraftParkingPosition:'B09', gateNumber:''} → area 'Charlie CA', mappedGate 'C16'
// assert arrival {aircraftParkingPosition:'', gateNumber:'C23'} → area 'Charlie CA'
// assert arrival {aircraftParkingPosition:'B01', gateNumber:'C15'} → reviewRequired true, not CC/CA
// assert arrival with unknown gate/stand → area 'Unmapped'
// assert mappedGate for C12 is 'C12' against DEFAULT_ARRIVAL_MAPPINGS (stand B06)
```

The test prints `✅`/`❌` like other tests in `src/tests/` and throws on failure. Test command: `npx tsx src/tests/charlieSubArea.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 2: Implement `src/utils/arrivalSubArea.ts`**

- `canonicalGateKey`: `normalizeIdentifier(raw)` then `match(/^([A-Z]+)0*(\d+)([A-Z]*)$/)` → `${prefix}${parseInt(num,10)}${suffix}`; no match → normalized string. Preserves suffixes exactly.
- `getCharlieSubAreaForGate(gateRaw, mappings = StandGateStore.getState().arrivalMappings)`:
  1. Compute key with `canonicalGateKey`. Empty → `{ reviewRequired: false }`.
  2. If key is one of `EXCLUDED_CHARLIE_ARRIVAL_GATES` (canonical) → `{ reviewRequired: true }`.
  3. Build a map from `mappings.filter(m => m.area === 'Charlie')` using `canonicalGateKey(m.gate)`.
  4. If the key is not in that map → `{ reviewRequired: false }` (not an authorized Charlie gate; caller handles non-Charlie area).
  5. Read the gate number from the key: `/^C0*(\d+)$/`. 1–14 → `'Charlie CC'`, 16–23 → `'Charlie CA'`, else `{ reviewRequired: true }` (authorized Charlie gate outside the confirmed list).
- `resolveArrivalDisplayArea(flight, mappings)`:
  1. `const m = resolveArrivalMapping(flight.aircraftParkingPosition, flight.gateNumber, flight.aircraftTerminal)`.
  2. If `m.arrivalArea !== 'Charlie'` → return `{ area: (m.arrivalArea || 'Unmapped') as ArrivalDisplayArea, mappedGate: m.mappedGate || '', reviewRequired: false }`.
  3. Resolved gate = `normalizeIdentifier(m.mappedGate || m.gate || flight.gateNumber)`. Do not classify from stand text.
  4. `const c = getCharlieSubAreaForGate(resolvedGate, mappings)`.
  5. Return `{ area: c.subArea ?? 'Charlie', mappedGate: resolvedGate, reviewRequired: c.reviewRequired }`.

- [ ] **Step 3: Run test**

Run: `npx tsx src/tests/charlieSubArea.test.ts`. Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/utils/arrivalSubArea.ts src/tests/charlieSubArea.test.ts
git commit -m "feat: add Charlie CC/CA arrival sub-area classifier"
```

---

### Task 2: ArrivalsPanel filters, counts, sorting, badges

**Files:**
- Modify: `src/components/ArrivalsPanel.tsx`
- Modify: `src/tests/aoccOverviewFilters.test.ts`
- Modify: `src/tests/multiAreaFilter.test.ts`

**Interfaces:**
- Consumes: `ArrivalDisplayArea`, `resolveArrivalDisplayArea` from `src/utils/arrivalSubArea.ts`.

- [ ] **Step 1: Update test expectations (write the failing checks)**

- `aoccOverviewFilters.test.ts`: expected grid order becomes
  `['Alpha','Golf','Remote','H1','Juliet','Charlie CC','Charlie CA','Concourse D','Concourse F','Unmapped']` (length 10). Update `filterArrivals` to use `resolveArrivalDisplayArea`, and add assertions: `EK006` (F02/C01) matches `['Charlie CC']`, a C16 flight matches `['Charlie CA']`, `['Charlie CC','Charlie CA']` returns both, and `[]` returns all 11.
- `multiAreaFilter.test.ts`: replace `'Charlie'` in `ALL_SELECTABLE_ARRIVAL_AREAS` check with `'Charlie CC'` and `'Charlie CA'`; update the mock count/area logic to use `resolveArrivalDisplayArea`; change combinations that used `'Charlie'` to `'Charlie CC'` or both; update the saved-preference test to check `'Charlie'` loads as CC + CA.
- Add script entry in `package.json`: `"test:charlie": "tsx src/tests/charlieSubArea.test.ts"`.

- [ ] **Step 2: Run tests to confirm they fail**

Run: `npx tsx src/tests/aoccOverviewFilters.test.ts` and `npx tsx src/tests/multiAreaFilter.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement in `ArrivalsPanel.tsx`**

1. Import `resolveArrivalDisplayArea` and `type ArrivalDisplayArea` (keep `resolveArrivalMapping` for the Gate & Stand columns).
2. `export type SelectableArrivalArea = ArrivalDisplayArea;` and add labels `'Charlie CC': 'Charlie CC'`, `'Charlie CA': 'Charlie CA'`. Keep `'Charlie'` in `ARRIVAL_AREA_LABELS` for the parent fallback badge.
3. `ALL_SELECTABLE_ARRIVAL_AREAS`: replace `'Charlie'` with `'Charlie CC'`, `'Charlie CA'`.
4. `AOCC_ARRIVAL_AREA_GRID_ORDER`: replace `'Charlie'` with `'Charlie CC'`, `'Charlie CA'` after `'Juliet'`. Result: 11 buttons (ALL + 10) in `grid-cols-2 lg:grid-cols-4` → rows 4 / 4 / 3. No horizontal scroll.
5. `areaCounts`: add `'Charlie CC': 0`, `'Charlie CA': 0`; use `resolveArrivalDisplayArea(f)`; key `'Charlie'` (parent fallback) is not counted in any button, only in ALL. Deps: `[activeFlights, store.lastUpdated]` so mapping sync updates counts.
6. `filteredFlights`: replace `resolveArrivalMapping(...).arrivalArea` with `resolveArrivalDisplayArea(f).area`. Deps add `store.lastUpdated`.
7. `sortField === 'area'`: sort by `resolveArrivalDisplayArea(...).area`.
8. Table Area badge (line ~1020) uses `displayArea` (resolved once per row alongside `mapping`). If `displayArea === 'Charlie'` and `reviewRequired`, add `title="Mapping review: gate is not an authorized Charlie arrival gate"` and show text `Charlie`. Mobile/PiP badge (line ~1582) uses the same resolved display area.
9. `arrivalAreaButtonTitle` uses the new label; no other text change.

- [ ] **Step 4: Run tests**

Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`, `npx tsx src/tests/multiAreaFilter.test.ts`, `npx tsx src/tests/charlieSubArea.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/ArrivalsPanel.tsx src/tests/aoccOverviewFilters.test.ts src/tests/multiAreaFilter.test.ts package.json
git commit -m "feat: show Charlie CC and Charlie CA filters in Arrivals Live Feed"
```

---

### Task 3: Saved preference migration and real-time sync check

**Files:**
- Modify: `src/components/ArrivalsPanel.tsx`
- Test: `src/tests/charlieSubArea.test.ts`

**Interfaces:**
- Consumes: Task 1 helper, `SelectableArrivalArea`.

- [ ] **Step 1: Add failing tests**

In `charlieSubArea.test.ts` add:
- A pure exported helper `normalizeSelectedArrivalAreas(areas: string[]): SelectableArrivalArea[]` (export from `ArrivalsPanel.tsx` or `arrivalSubArea.ts`; plan: put it in `arrivalSubArea.ts` and use it in `ArrivalsPanel.tsx`):
  - `['Alpha','Charlie']` → `['Alpha','Charlie CC','Charlie CA']` (order of other entries preserved, no duplicates).
  - `['Charlie','Charlie CC']` → `['Charlie CC','Charlie CA']`.
  - `[]` → `[]`.
  - `['Remote']` → `['Remote']`.
- Mapping sync: call `StandGateStore.applyServerMappings({ arrivalMappings: mappingsWithoutC01, version: <higher> })` where C01 is removed; then `getCharlieSubAreaForGate('C01')` returns no sub-area (reviewRequired true because C01 is no longer authorized? decide: `reviewRequired: false`, not authorized Charlie gate). Restore defaults after the test via `StandGateStore.resetToDefaults()`. Use a high version so the store accepts it.

Run: `npx tsx src/tests/charlieSubArea.test.ts`. Expected: FAIL.

- [ ] **Step 2: Implement**

- Add `normalizeSelectedArrivalAreas` to `src/utils/arrivalSubArea.ts`.
- In `ArrivalsPanel.tsx`, use it in the `useState` initializer and in the `userId` effect. If the input contained `'Charlie'`, write the normalized list back with `UserPreferencesStore.setSelectedArrivalAreas` and the matching `sessionStorage` key. Leave other preferences untouched. Do not write when nothing changed.
- Confirmed real-time path: `useStandGateStore()` subscribes to `StandGateStore`; `useChatSocket.ts` applies server mappings through `applyServerMappings`; `store.lastUpdated` in memo deps recalculates counts and rows. No new socket or store.

- [ ] **Step 3: Run tests**

Run: `npx tsx src/tests/charlieSubArea.test.ts`, `npx tsx src/tests/multiAreaFilter.test.ts`, `npx tsx src/tests/aoccOverviewFilters.test.ts`. Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/utils/arrivalSubArea.ts src/components/ArrivalsPanel.tsx src/tests/charlieSubArea.test.ts
git commit -m "feat: migrate saved Charlie arrival filter to CC and CA"
```

---

### Task 4: Regression, build, and runtime verification

**Files:** none (verification only). Write results to `progress.md`.

- [ ] **Step 1: Run typecheck and build**

Run: `npx tsc --noEmit` and `npm run build`. Expected: exit 0.

- [ ] **Step 2: Run related regression tests**

Run: `npm run test:compliance`, `npx tsx src/tests/aoccOverviewFilters.test.ts`, `npx tsx src/tests/multiAreaFilter.test.ts`, `npm run test:remote-stands`, `npm run test:placard`, `npm run test:placard-guide`, `npm run test:itt`, `npm run test:flight-lookup`. Expected: PASS (the two known date-hardcoded failures noted in `findings.md` are unrelated).

- [ ] **Step 3: Runtime check with Playwright (dev server on 127.0.0.1:3000)**

1. Open AOCC Overview tab, expand "Arrival filters". Expect buttons `CHARLIE CC` and `CHARLIE CA` in Row 2, no plain `CHARLIE`. Check counts match live feed C01–C14 and C16–C23 rows.
2. Select CC only → only CC rows. Select CC + CA → both. Select ALL → all arrivals.
3. Open Arrivals Feed tab. Repeat the filter checks. Expect the same counts.
4. Confirm Departures feed, Gate Change Monitor, Paging Placard still show parent Charlie where they did before.
5. Confirm no overflow: area grid in AOCC Overview must not scroll horizontally.
6. Check light and dark themes.

- [ ] **Step 4: Multi-user mapping sync (simulated with two browser contexts)**

Open two isolated browser contexts on the Arrivals tab. In one, simulate a mapping change through the shared API (or `StandGateStore.applyServerMappings` via the socket path) that removes one Charlie gate. Confirm the other context updates counts without reload. Record the result.

- [ ] **Step 5: Update planning files and report**

Update `progress.md` with commands and results. Report files inspected, files modified, classification logic, tests run and passed/failed, runtime results, sync results, and open conflicts (none expected).

## Self-Review

- Spec coverage: 22 gates, 3 exclusions, exact matching, C1/C01, CC/CA independent and together, ALL, saved preferences, sync, parent area preserved, theme tokens, tests and build — each maps to Task 1–4.
- Interfaces match across tasks (`ArrivalDisplayArea`, `resolveArrivalDisplayArea`, `getCharlieSubAreaForGate`, `normalizeSelectedArrivalAreas`).
- Review Focus items each have a test or runtime step.
- Open question for the user before implementation: should a row in the table show `Charlie CC` / `Charlie CA` in the Area badge, or keep the parent `Charlie` badge and use CC/CA only in the filters? Plan default: show CC/CA in the badge (same text as the filter).
