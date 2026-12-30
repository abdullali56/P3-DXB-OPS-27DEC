# DXB ITT Bus Control Center Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the single ITT Bus Operations window into a shared control center: separate Dispatch, Live Board and Movement History windows, F/J/W/Y cabin counts, generated Teams updates, a live dashboard, rush and congestion monitoring, T2 transfer control, handover and exception tracking, route schedules and supervisor controls.

**Architecture:** Keep the existing single source of truth: Express endpoints in `server.ts` write `src/data/itt-bus-movements.json`, broadcast `itt_bus:movement_update`, and the shared `IttBusTripStore` feeds every ITT window. Pure helpers in `src/utils/ittBus*.ts` hold all calculations and text builders so they can be unit-tested with `tsx`. New ITT screens are separate floating tools registered in `ToolRegistry`, `moduleRegistry`, `WorkspaceSettingsService` and the `renderToolContent` switch in `App.tsx`.

**Tech Stack:** TypeScript, React 19, Express, WebSocket (`ws`), Tailwind with `--theme-*` tokens, `tsx` test scripts with the existing `check()` pattern, Playwright (`playwright-core` + Edge) for the final runtime check. No new npm dependencies.

**Spec:** `docs/superpowers/specs/2026-12-30-itt-bus-control-center-design.md` (decision record) and the 15-section proposal it refers to.

## Scope

The proposal covers five subsystems. Execute this plan one release at a time; each release leaves the app working and testable. After Release 1 ships, Releases 2–4 can be re-planned separately if priorities change. Release 1 contains the three immediate requests: Movement History on its own window, Dispatch on its own window without retyping, and F/J/W/Y passenger counts.

## Global Constraints

- No new npm dependencies. No new animation libraries. Use `animate-in` utilities from `src/index.css` and respect `prefers-reduced-motion`.
- Theme tokens only (`var(--theme-*)`). Check contrast in light and dark mode for every new screen.
- Server is authoritative for totals, timestamps, status, roles and validation. Never trust the client for `passengerCount`, `t2Verified`, or supervisor rights.
- Keep existing trip records readable: new fields are optional; old trips must render without `NaN`, `undefined` or fake zeros.
- Keep the existing API contract for old clients: a release without cabin fields still uses `passengerCount`; arrival without escort/note still works.
- No passenger names, PNRs, passports or ticket numbers.
- Do not commit data files (`src/data/itt-bus-movements.json*`, `src/data/itt-bus-routes.json*`, `src/data/action-plans.json`).
- Do not restart, kill or modify the user's dev server on port 3000 from tests. Tests spawn their own server on the ports named in each task.
- Commit to `main` only when a task's steps say so. Never push.
- Restart the dev server after every `server.ts` change (it is not in watch mode).

## Review Focus

1. Old trips with no cabin, handover or exception fields render `—` / `Pending`, never `NaN`, `undefined` or `0` as a real count (Tasks 2, 6 tests; Task 12 runtime check).
2. A release with all four cabin fields empty behaves as before (uses `passengerCount`, keeps old clients working) (Task 2 test).
3. Rush status with unset thresholds says "Not set", and a trip whose outbound flight is not in the live feed says "Flight not found"; neither becomes Normal or Critical by default (Tasks 4, 5 tests).
4. T2 release is refused on the server when `t2Verified` is not true, when the outbound flight is not FZ, or when from/to are both T2 (Task 8 test).
5. Supervisor-only endpoints (settings, routes, cancel) return 403 for a normal operator (Tasks 5, 6, 9 tests).
6. Two browser sessions: a release in Dispatch appears in the other session's Live Board and History without reload; a stale `recordVersion` never overwrites a newer trip (Task 12 runtime check; Task 6 API test).

---

## Release 1 — Separate windows, cabin counts, generated dispatch

### Task 1: Split ITT Bus into Dispatch, Live Board and History windows

**Files:**
- Modify: `src/components/floating/ToolRegistry.ts` (add ids and definitions after `ITT_BUS_DEFINITION`)
- Modify: `src/utils/moduleRegistry.ts` (two `CORE_MODULES` entries after the ITT Bus entry)
- Modify: `src/services/WorkspaceSettingsService.ts` (imports, `toolOrder`, `enabledTools`)
- Modify: `src/App.tsx` (lazy imports near line 59; `renderToolContent` branches near line 1343)
- Create: `src/components/ittbus/IttBusDispatchPanel.tsx`
- Create: `src/components/ittbus/IttBusMovementHistoryPanel.tsx`
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (remove Dispatch and Movement History sections; keep search/filters, board table, selected trip, arrival dialog, `arriveMsg`)
- Test: `src/tests/ittBusWindows.test.ts` (create), `src/tests/workspaceHub.test.ts` (run, do not weaken)

**Interfaces:**
- Consumes: `useIttBusTrips`, `releaseTrip`, `arriveTrip`, `IttBusTripStore`, `filterTrips`, `tripFlightsLabel`, `findIttBusFlight`, `useGlobalLiveFlights`, `useActiveUserId`, `IttFlightDetailCard`.
- Produces:
  - `ITT_BUS_DISPATCH_TOOL_ID = 'itt_bus_dispatch'`, title `ITT Bus Dispatch`, 1100×700, min 760×560.
  - `ITT_BUS_HISTORY_TOOL_ID = 'itt_bus_history'`, title `ITT Bus Movement History`, 1180×700, min 760×560.
  - `IttBusDispatchPanel({ onOpenTool }: { onOpenTool?: (toolId: string) => void })`
  - `IttBusMovementHistoryPanel({ onOpenTool }: { onOpenTool?: (toolId: string) => void })`
  - `IttBusOperationsScreen({ onOpenTool }: { onOpenTool?: (toolId: string) => void })`

- [ ] **Step 1: Write the failing source test**

Create `src/tests/ittBusWindows.test.ts` in the `check()` style of `src/tests/ittBusTripApi.test.ts` with these checks:
- `ToolRegistry.ts` exports `ITT_BUS_DISPATCH_TOOL_ID = 'itt_bus_dispatch'` and `ITT_BUS_HISTORY_TOOL_ID = 'itt_bus_history'`, and registers both in the `tools` map.
- `moduleRegistry.ts` contains entries with `toolId: ITT_BUS_DISPATCH_TOOL_ID` and `toolId: ITT_BUS_HISTORY_TOOL_ID`.
- `WorkspaceSettingsService.ts` lists both ids in `toolOrder` and `enabledTools`.
- `App.tsx` contains `toolId === ITT_BUS_DISPATCH_TOOL_ID` and `toolId === ITT_BUS_HISTORY_TOOL_ID`, and passes `onOpenTool={openTool}` to all three ITT screens.
- `IttBusOperationsScreen.tsx` contains `ITT BUS OPERATIONS — DISPATCH` nowhere and `Movement History (Completed Trips)` nowhere; it contains the text `Open Dispatch` and `Open History`.
- `IttBusDispatchPanel.tsx` contains `ITT BUS OPERATIONS — DISPATCH` and `Release Bus`.
- `IttBusMovementHistoryPanel.tsx` contains `Movement History (Completed Trips)` and `Load more`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusWindows.test.ts`
Expected: FAIL (files and ids missing).

- [ ] **Step 3: Add the tool registrations**

In `ToolRegistry.ts`, export both ids and definitions (description for Dispatch: "Release buses, enter F/J/W/Y cabin counts, copy the Teams update."; for History: "Search, filter and review completed ITT bus trips."), and add both to the `Map` in `ToolRegistry`. In `moduleRegistry.ts`, add two `CORE_MODULES` entries (`title: 'ITT Bus Dispatch'`, `subtitle: 'Release & Teams Update'`, `iconName: 'Bus'`, `category: 'Operations'`, `kind: 'floating'`, `toolId: ITT_BUS_DISPATCH_TOOL_ID`, `enabled: true`; and `title: 'ITT Bus Movement History'`, `subtitle: 'Completed Trips Archive'`, `iconName: 'Layers'`, same flags with `toolId: ITT_BUS_HISTORY_TOOL_ID`). In `WorkspaceSettingsService.ts`, put both ids in `toolOrder` right after `ITT_BUS_TOOL_ID` and set both to `true` in `enabledTools`.

In `App.tsx`: lazy-import both panels at the top next to `IttBusOperationsScreen`, then render:
```tsx
if (toolId === ITT_BUS_TOOL_ID) return wrapSuspense(<IttBusOperationsScreen onOpenTool={openTool} />);
if (toolId === ITT_BUS_DISPATCH_TOOL_ID) return wrapSuspense(<IttBusDispatchPanel onOpenTool={openTool} />);
if (toolId === ITT_BUS_HISTORY_TOOL_ID) return wrapSuspense(<IttBusMovementHistoryPanel onOpenTool={openTool} />);
```
(`openTool` is already the 6th argument of `renderToolContent`.)

- [ ] **Step 4: Extract the two panels**

`IttBusDispatchPanel.tsx`: move the Dispatch `<section>` (form, datalists, `IttFlightDetailCard` pair, `pendingActive` override box, `releaseMsg`) and its state/handlers (`handleRelease`, `confirmForceRelease`, `handleFromAreaChange`, `autoDestRef`, `autoGateRef`, flight option builders, `genKey`) from `IttBusOperationsScreen.tsx` unchanged. Wrap in a scroll container with the same `data-design-id="itt-bus-dispatch"` root classes used by the ITT screen. Add a header row button `Open Live Board` calling `onOpenTool?.(ITT_BUS_TOOL_ID)`. Pass `setSelectedTripId` nothing; the board reads the shared store.

`IttBusMovementHistoryPanel.tsx`: move the Movement History `<section>` and its own `search`, `filter`, `shiftFilter`, `historyLimit`, `historyTrips` state. Reuse `filterTrips` and the `inShift`/`currentShift` logic copied from the screen. Add header button `Open Live Board` calling `onOpenTool?.(ITT_BUS_TOOL_ID)` and search/filter controls identical to the board (search input, `Reset Search`, board filters, shift select). Clicking a row keeps `selectedTripId` locally; no detail panel here.

`IttBusOperationsScreen.tsx` keeps: `arriveMsg` banner, search input, `Search All Movements`, `Reset Search`, board filters, shift select, board table, selected trip detail panel, arrival dialog, and the arrival defaults helpers. Add a header row with two buttons: `Open Dispatch` → `onOpenTool?.(ITT_BUS_DISPATCH_TOOL_ID)` and `Open History` → `onOpenTool?.(ITT_BUS_HISTORY_TOOL_ID)`. Remove the now-unused imports (`Play`, `History`, `IttFlightDetailCard` only if unused — it is still used in the detail panel).

Keep all existing text, labels, aria attributes and the arrival dialog exactly as they are.

- [ ] **Step 5: Run the tests and typecheck**

Run:
```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusWindows.test.ts && npm run test:workspace-hub && npx tsx src/tests/ittBusTrips.test.ts && npx tsx src/tests/ittBusTripApi.test.ts && npm run lint
```
Expected: all pass. If `workspaceHub.test.ts` fails because it asserts a fixed module count or tool order, update only that guard to include the two new tools; do not remove checks.

- [ ] **Step 6: Commit**

```bash
git add src/components/floating/ToolRegistry.ts src/utils/moduleRegistry.ts src/services/WorkspaceSettingsService.ts src/App.tsx src/components/ittbus/IttBusOperationsScreen.tsx src/components/ittbus/IttBusDispatchPanel.tsx src/components/ittbus/IttBusMovementHistoryPanel.tsx src/tests/ittBusWindows.test.ts
git commit -m "feat: split ITT Bus into dispatch, board and history windows"
```

---

### Task 2: F/J/W/Y passenger counts on trips

**Files:**
- Modify: `src/utils/ittBusTrips.ts` (types, helpers, haystack)
- Modify: `src/utils/ittBusTripStore.ts` (`ReleaseTripInput`)
- Modify: `server.ts` (`IttBusTripRecord` near line 2293, release handler near line 2878)
- Modify: `src/components/ittbus/IttBusDispatchPanel.tsx` (cabin inputs and total)
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (board PAX column, detail panel, arrival dialog PAX line)
- Modify: `src/components/ittbus/IttBusMovementHistoryPanel.tsx` (PAX column)
- Test: `src/tests/ittBusTrips.test.ts` (extend), `src/tests/ittBusTripApi.test.ts` (extend)

**Interfaces:**
- Consumes: Task 1 panels.
- Produces:
  - `IttBusTrip` adds optional `firstClass?: number; businessClass?: number; premiumEconomy?: number; economyClass?: number;` and required `handoverStatus?: 'Pending' | 'Confirmed'` is NOT added here (Task 6).
  - `export interface IttTripCabins { firstClass: number; businessClass: number; premiumEconomy: number; economyClass: number }`
  - `export function tripCabinBreakdown(t: Partial<IttTripCabins>): IttTripCabins | null` — `null` when all four are `undefined` (old trip); otherwise each missing value is `0`.
  - `export function cabinTotal(c: IttTripCabins): number` — sum of the four.
  - `export function cabinLabel(c: IttTripCabins | null): string` — `F 2 · J 4 · W 0 · Y 6`, or `—` for `null`.
  - `ReleaseTripInput` adds `firstClass?: number; businessClass?: number; premiumEconomy?: number; economyClass?: number;`
  - Server release body accepts those four numbers (integer, clamped 0–999). If at least one of the four keys is present in the body, `passengerCount = F + J + W + Y` and the four values are saved on the trip; otherwise `passengerCount` is used as today and no cabin fields are saved.

- [ ] **Step 1: Write the failing unit tests**

In `src/tests/ittBusTrips.test.ts` add:
- `tripCabinBreakdown({}) === null` and `cabinLabel(null) === '—'`.
- `tripCabinBreakdown({ firstClass: 2, businessClass: 4, premiumEconomy: 0, economyClass: 6 })` gives total 12 and label `F 2 · J 4 · W 0 · Y 6`.
- `tripCabinBreakdown({ economyClass: 5 })` gives `{0,0,0,5}` (partial old data never yields `NaN`).
- A cabin breakdown with one cabin at 0 still shows `W 0`, not a blank.

In `src/tests/ittBusTripApi.test.ts` add, after the existing release checks:
- Release with `firstClass: 1, businessClass: 2, premiumEconomy: 3, economyClass: 4, passengerCount: 99` → 200 and `trip.passengerCount === 10`, `trip.firstClass === 1`, `trip.economyClass === 4`, `trip.dispatchPaxSnapshot === 10`.
- The existing release (`busNumber: '12'`, no cabin keys) → 200 and `trip.firstClass === undefined`, `trip.passengerCount === 0` (unchanged old behavior).
- Release with negative cabin `economyClass: -5, firstClass: 3` → `passengerCount === 3` (clamped at 0).
- After the restart-persistence check, the persisted cabin trip still has `firstClass === 1` and `passengerCount === 10`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTrips.test.ts; npx tsx src/tests/ittBusTripApi.test.ts`
Expected: FAIL — helpers missing, server ignores cabin fields.

- [ ] **Step 3: Implement the helpers**

Add the types and helpers to `src/utils/ittBusTrips.ts` exactly as in Interfaces. Add `tripCabinBreakdown` output to `tripHaystack` by appending `cabinLabel(tripCabinBreakdown(t))` so a search for `F 2` finds the trip.

- [ ] **Step 4: Implement the server and store**

In `server.ts` add the four optional fields to `IttBusTripRecord`. In the release handler parse:
```ts
const hasCabins = ['firstClass', 'businessClass', 'premiumEconomy', 'economyClass'].some((k) => body[k] !== undefined && body[k] !== null && body[k] !== '');
const cabin = (v: unknown) => (Number.isFinite(Number(v)) ? Math.min(999, Math.max(0, Math.round(Number(v)))) : 0);
const firstClass = cabin(body.firstClass), businessClass = cabin(body.businessClass), premiumEconomy = cabin(body.premiumEconomy), economyClass = cabin(body.economyClass);
const passengerCount = hasCabins ? firstClass + businessClass + premiumEconomy + economyClass : (Number.isFinite(Number(body.passengerCount)) ? Math.max(0, Math.round(Number(body.passengerCount))) : 0);
```
Add `...(hasCabins ? { firstClass, businessClass, premiumEconomy, economyClass } : {})` to the new trip object, and include the four values in `fingerprint` (use `hasCabins ? [firstClass, businessClass, premiumEconomy, economyClass] : null`). In `ittBusTripStore.ts` add the four optional fields to `ReleaseTripInput` (they pass through the existing `JSON.stringify(input)`).

- [ ] **Step 5: Implement the UI**

Dispatch panel: replace the single `PAX Count` input with four number inputs (`min=0`, `max=999`, `step=1`) in one row labelled `F`, `J`, `W`, `Y`, with `aria-label` values `First class (F)`, `Business class (J)`, `Premium economy (W)`, `Economy (Y)`, plus a read-only `Total PAX` box showing their sum. Send the four values (empty input = 0, and send `passengerCount: total`) in `releaseTrip`. Keep the old input removed; total 0 is allowed.

Board table: add a `PAX` column after `Flights & Gate` showing `{t.passengerCount}` and, when `tripCabinBreakdown(t)` is not null, a second muted line `cabinLabel(...)`. `colSpan` for the empty row becomes 8. Detail panel `Passengers`: `{t.passengerCount} Pax` plus `· {cabinLabel(...)}` when present. Arrival dialog: add a `Passengers: {n} Pax (F.. J.. W.. Y..)` line when the breakdown exists. History table: add a `PAX` column after `Route` with the same two-line cell; empty-row `colSpan` becomes 10; `min-w` becomes 940.

- [ ] **Step 6: Run the tests and typecheck**

Run:
```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTrips.test.ts && npx tsx src/tests/ittBusTripApi.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npm run lint
```
Expected: all pass.

- [ ] **Step 7: Commit**

```bash
git add src/utils/ittBusTrips.ts src/utils/ittBusTripStore.ts server.ts src/components/ittbus/IttBusDispatchPanel.tsx src/components/ittbus/IttBusOperationsScreen.tsx src/components/ittbus/IttBusMovementHistoryPanel.tsx src/tests/ittBusTrips.test.ts src/tests/ittBusTripApi.test.ts
git commit -m "feat: record ITT bus passengers as F/J/W/Y cabin counts"
```

---

### Task 3: Dispatch draft memory and one-click Teams update

**Files:**
- Create: `src/utils/ittBusTeamsMessage.ts`
- Modify: `src/components/ittbus/IttBusDispatchPanel.tsx` (draft load/save, after-release reset, Copy Teams Update button)
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (Copy Arrival Update in the `arriveMsg` banner or selected trip panel)
- Test: `src/tests/ittBusTeamsMessage.test.ts` (create)

**Interfaces:**
- Consumes: `IttBusTrip`, `tripCabinBreakdown`, `cabinLabel`, `gstHmFromIso`, `routeLabel`, `formatDuration`, `journeyDurationMinutes`.
- Produces: `export function buildIttBusTeamsUpdate(trip: IttBusTrip): string` in `src/utils/ittBusTeamsMessage.ts`.
  Format (one line per item, no trailing spaces, blank line between blocks):
  ```
  ITT BUS CONNECTION UPDATE
  Direction: Alpha -> Charlie
  Trip: ITT-004 | Bus: 543
  Inbound Flight: EK 523
  Outbound Flight: EK 583 | Dest: London Heathrow | Gate: A22
  Total Passengers: 10 (F 0 J 0 W 0 Y 10)
  Released At: 07:17 by ALI
  Arrived At: 07:32 by ALI | Duration: 15m
  Escorted By: KHAN
  Note: PAX RUSH TO GATE BY KHAN
  Status: Arrived
  ```
  Rules: missing inbound/outbound/dest/gate print `-`; when the trip has no cabin breakdown print `Total Passengers: 10`; when not arrived print `Arrived At: Pending` and omit the Escorted By and Note lines; when escort/note are empty omit those lines. No emoji (simple text copies cleanly into Teams).

- [ ] **Step 1: Write the failing unit test**

`src/tests/ittBusTeamsMessage.test.ts` with `check()` assertions:
- Arrived trip with cabins/escort/note (use the ITT-004 shape from `src/data/itt-bus-movements.json` as a literal): contains `Direction: Alpha -> Charlie`, `Trip: ITT-004 | Bus: 543`, `Total Passengers: 10 (F 0 J 0 W 0 Y 10)`, `Released At: 07:17 by ALI`, `Arrived At: 07:32 by ALI | Duration: 15m`, `Escorted By: KHAN`, `Note: PAX RUSH TO GATE BY KHAN`, `Status: Arrived`.
- In-transit trip (no arrival, no escort): contains `Arrived At: Pending`, does not contain `Escorted By`, ends with `Status: In Transit`.
- Old trip without cabin fields: contains `Total Passengers: 12` (no parentheses) and no `undefined` or `NaN` anywhere.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTeamsMessage.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `buildIttBusTeamsUpdate`**

Implement the exact format above. Use `gstHmFromIso` for all times; use `routeLabel(fromArea) + ' -> ' + routeLabel(toArea)` with ASCII `->` (not the arrow glyph) so the text pastes cleanly into Teams.

- [ ] **Step 4: Wire the draft memory and copy button in the Dispatch panel**

Constants: `DISPATCH_DRAFT_KEY = 'itt_bus_dispatch_draft_v1'`. Draft shape: `{ busNumber, fromArea, toArea, inboundFlight, outboundFlight, destination, gate, firstClass, businessClass, premiumEconomy, economyClass }`. Load once on mount (guard `try/catch`, ignore bad JSON), save on every field change. After a successful release keep `fromArea`, `toArea`, `inboundFlight`, `outboundFlight`, `destination`, `gate`; clear `busNumber` and the four cabin inputs. Keep the existing success message.

After a successful release store the new trip in `lastReleased: IttBusTrip | null` and show a `Copy Teams Update` button (`aria-label="Copy Teams Update"`) next to the success message. On click call `navigator.clipboard.writeText(buildIttBusTeamsUpdate(lastReleased))`, then show `Copied` for 2 seconds. If the clipboard rejects, show `Copy failed - select and copy manually` and show the text in a read-only `<textarea aria-label="Teams update text">`.

In the board selected-trip panel add `Copy Teams Update` for the selected trip (same clipboard helper; put the helper in `ittBusTeamsMessage.ts` as `export async function copyIttBusTeamsText(text: string): Promise<boolean>`).

- [ ] **Step 5: Run the tests and typecheck**

Run:
```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTeamsMessage.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npm run lint
```
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/utils/ittBusTeamsMessage.ts src/components/ittbus/IttBusDispatchPanel.tsx src/components/ittbus/IttBusOperationsScreen.tsx src/tests/ittBusTeamsMessage.test.ts
git commit -m "feat: remember ITT dispatch draft and copy Teams update"
```

**Release 1 gate:** restart the dev server, open the three ITT windows from the Workspace Hub, release a bus with F/J/W/Y from Dispatch, check it appears in Live Board and History, and copy the Teams text. Check light and dark contrast on each window.

---

## Release 2 — Dashboard, rush control, handover, exceptions, congestion

### Task 4: Live dashboard indicators

**Files:**
- Create: `src/utils/ittBusMetrics.ts`
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (dashboard strip above the board)
- Test: `src/tests/ittBusMetrics.test.ts` (create)

**Interfaces:**
- Consumes: `IttBusTrip`, `gstDateFromIso`, `journeyDurationMinutes`.
- Produces:
  ```ts
  export interface IttBusThresholds { rushWarningMinutes: number | null; rushCriticalMinutes: number | null; congestionWindowMinutes: number }
  export interface IttBusMetrics {
    activeBuses: number;
    busesReleasedToday: number;
    busesArrivedToday: number;
    completedTransfersToday: number;
    totalPassengersToday: number;
    rushConnections: number | null;   // null until thresholds are set
    delayedTransfers: number | null;  // null until a max transfer duration is configured
    t2TransfersToday: number | null;  // null until T2 is enabled (Task 8)
    pendingTransfers: number | null;  // null: no assignment data source yet
  }
  export function computeIttBusMetrics(trips: IttBusTrip[], nowIso: string, thresholds: IttBusThresholds, rushCount?: number | null): IttBusMetrics
  ```
  "Today" = `gstDateFromIso(nowIso)`. Counts exclude `Cancelled` trips (Task 6 adds the status; until then only `In Transit` / `Arrived` exist). `totalPassengersToday` sums `passengerCount` of today's trips. `activeBuses` = all `In Transit` trips (any date). `completedTransfersToday` = today's `Arrived` trips with `handoverStatus === 'Confirmed'`; before Task 6 exists this equals today's arrived trips — implement it as: if no trip has a `handoverStatus` field, count today's `Arrived` trips.

- [ ] **Step 1: Write the failing unit test**

`src/tests/ittBusMetrics.test.ts`:
- Empty list → all numeric fields 0, `rushConnections === null`, `pendingTransfers === null`.
- Two trips today (one In Transit 8 pax today, one Arrived 12 pax today) plus one old Arrived trip yesterday → `activeBuses 1`, `busesReleasedToday 2`, `busesArrivedToday 1`, `totalPassengersToday 20`, `completedTransfersToday 1`.
- `<2` trick: assert `delayedTransfers === null` and `t2TransfersToday === null` before their features exist.
- `rushCount` argument of `7` → `rushConnections === 7`; `undefined` → `null`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusMetrics.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `computeIttBusMetrics`**

Implement as specified. Keep it pure: no React, no `fetch`, no `Date.now()` (use the `nowIso` argument).

- [ ] **Step 4: Render the dashboard strip**

In the board screen add a responsive grid (`grid-cols-2 sm:grid-cols-4 xl:grid-cols-5`) of small cards above the search bar, using theme tokens. Each card: label (spec names: Active Buses, Buses Released, Buses Arrived, Total Passengers, Completed Transfers, Rush Connections, Delayed Transfers, T2 Transfers, Pending Transfers) and value. A `null` value shows `—` with `title` text saying why (for example `Set rush limits in Supervisor settings`). Show a text status label on each card (`In transit`, `Today`, `Awaiting configuration`) — never colour alone. Compute `thresholds` from `useIttBusSettings()` (Task 5); until then pass `{ rushWarningMinutes: null, rushCriticalMinutes: null, congestionWindowMinutes: 20 }`. Use `useIttBusTrips()` (already loaded).

- [ ] **Step 5: Run the tests and typecheck**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusMetrics.test.ts && npm run lint`
Expected: pass.

- [ ] **Step 6: Commit**

```bash
git add src/utils/ittBusMetrics.ts src/components/ittbus/IttBusOperationsScreen.tsx src/tests/ittBusMetrics.test.ts
git commit -m "feat: add ITT bus live dashboard indicators"
```

---

### Task 5: Threshold settings and Rush Connection Monitor

**Files:**
- Modify: `server.ts` (`IttBusTripRecord` block: add `control` to the saved file load/save; new GET/PUT `/api/itt-bus/settings`)
- Create: `src/utils/ittBusSettingsStore.ts`
- Create: `src/components/ittbus/IttBusRushMonitor.tsx`
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (render the monitor; pass real thresholds to metrics)
- Test: `src/tests/ittBusSettingsApi.test.ts` (create), `src/tests/ittBusMetrics.test.ts` (extend)

**Interfaces:**
- Produces:
  - Server file key `control`: `{ rushWarningMinutes: number | null; rushCriticalMinutes: number | null; congestionWindowMinutes: number }`, default `{ rushWarningMinutes: null, rushCriticalMinutes: null, congestionWindowMinutes: 20 }`.
  - `GET /api/itt-bus/settings` → `{ success: true, settings }`.
  - `PUT /api/itt-bus/settings` (header `x-operator-id`) body `{ rushWarningMinutes, rushCriticalMinutes, congestionWindowMinutes }` → 401 if not signed in, 403 `SUPERVISOR_REQUIRED` if not a supervisor, 400 `INVALID_THRESHOLD` unless each rush value is `null` or an integer 1–1440 and `rushCriticalMinutes < rushWarningMinutes` when both are set, and `congestionWindowMinutes` is an integer 1–240. Saves atomically (same save function), returns `{ success: true, settings }`.
  - `export function isIttSupervisor(user: { role?: string } | null | undefined): boolean` in `server.ts` (role lower-case contains `supervisor` or `manager`; "Operations Controller" is a normal operator role, not a supervisor).
  - `src/utils/ittBusSettingsStore.ts`: `DEFAULT_ITT_BUS_SETTINGS`, `useIttBusSettings(): { settings: IttBusThresholds; loaded: boolean }` (fetches `/api/itt-bus/settings` on first subscribe, caches in module state, `useSyncExternalStore`), `saveIttBusSettings(operatorId, settings): Promise<{ ok: boolean; settings?: IttBusThresholds; error?: string }>`, `refreshIttBusSettings()`.
  - `src/utils/ittBusMetrics.ts` adds `export type IttRushLevel = 'Normal' | 'Rush' | 'Critical' | 'NotSet' | 'NoFlight'` and `export function classifyIttRush(minutesRemaining: number | null, thresholds: IttBusThresholds): IttRushLevel` — `null` minutes or unset thresholds → `'NotSet'`; `<= rushCriticalMinutes` or negative → `'Critical'`; `<= rushWarningMinutes` → `'Rush'`; else `'Normal'`.
  - `IttBusRushMonitor({ trips, onOpenTool }: { trips: IttBusTrip[]; onOpenTool?: (id: string) => void })` — lists `In Transit` trips with an outbound flight, sorted Critical → Rush → Normal → NoFlight → NotSet, each row showing Trip ID, Bus, Direction, Inbound/Outbound, PAX, Released time, minutes to outbound STD/ETD, and the rush label as text. When thresholds are unset it shows `Rush limits not set - set them in Supervisor settings` and lists trips without a rush label. Header button `Open Dispatch`.

- [ ] **Step 1: Write the failing API and unit tests**

`src/tests/ittBusSettingsApi.test.ts` (copy the server spawn/stop and `openClient` helpers from `ittBusTripApi.test.ts`; use port 3101 and a temp data file; override the settings file path with the same `ITT_BUS_MOVEMENTS_FILE` env):
- `GET /api/itt-bus/settings` → 200 with `rushWarningMinutes === null`, `congestionWindowMinutes === 20`.
- `PUT` as operator `opAlpha` (role `Operations Controller`) → 403 `SUPERVISOR_REQUIRED` (so "controller" must not count as supervisor).
- `PUT` as `opSup` with role `Supervisor` and `{ rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15 }` → 200 and values saved.
- `PUT` with critical 70 > warning 60 → 400 `INVALID_THRESHOLD`; warning `"abc"` → 400.
- After a server restart the saved thresholds load.
- `PUT` without operator header → 401.

In `ittBusMetrics.test.ts` add `classifyIttRush` checks: `null` → `'NotSet'`; `{rushWarningMinutes: null, rushCriticalMinutes: null}` with 10 minutes → `'NotSet'`; with 60/30: 45 → `'Rush'`, 30 → `'Critical'`, -5 → `'Critical'`, 75 → `'Normal'`, 61 → `'Normal'`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusSettingsApi.test.ts; npx tsx src/tests/ittBusMetrics.test.ts`
Expected: FAIL — 404 on `/api/itt-bus/settings`, helper missing.

- [ ] **Step 3: Implement server settings**

Load `control` in `loadPersistentIttBusMovements` (fallback to defaults if missing/invalid), write it in `savePersistentIttBusMovements`. Add `isIttSupervisor` next to `getFlightNotesOperator`. Add the GET and PUT routes next to the trip routes, under `withIttMovementLock`, using the same rollback-on-save-error pattern as release. On success `broadcast('itt_bus:settings_update', { settings })`.

- [ ] **Step 4: Implement the client store and monitor**

`ittBusSettingsStore.ts`: module-level `settings`, `loaded`, `listeners`; `ensureLoaded()` triggers one fetch; `useIttBusSettings` subscribes. In `useChatSocket.ts`, on `itt_bus:settings_update`, call `refreshIttBusSettings()` (import it) so open windows update. In the monitor, map each trip's `outboundFlight` to `findIttBusFlight(liveFlights, trip.outboundFlight, 'D')`; minutes remaining = `Math.round((depTime - now) / 60000)` where `depTime` is `estimatedOffBlockTime || scheduledoffblockTime`. A trip with no matched departure flight shows `Flight not found` (not a rush level).

Add a minimal "Rush limits" editor in the board's selected-detail area only for supervisors (show it always but the save button returns the server error text if not a supervisor; do not hide it with client-only logic). The editor has inputs `Warn (min)` and `Critical (min)`, a `Save` button, and a `Clear limits` button (sends `null` for both).

- [ ] **Step 5: Render the monitor on the board**

Place `IttBusRushMonitor` between the dashboard strip and the board table. Pass real `savedSettings` to `computeIttBusMetrics` with `rushCount` = count of trips whose rush level is `'Rush'` or `'Critical'` (only computed when both thresholds are set). Show `Rush limits not set` in the Rush Connections card otherwise.

- [ ] **Step 6: Run the tests and typecheck**

Run:
```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusSettingsApi.test.ts && npx tsx src/tests/ittBusMetrics.test.ts && npx tsx src/tests/ittBusTripApi.test.ts && npm run lint
```
Expected: pass.

- [ ] **Step 7: Commit**

```bash
git add server.ts src/utils/ittBusSettingsStore.ts src/utils/ittBusMetrics.ts src/components/ittbus/IttBusRushMonitor.tsx src/components/ittbus/IttBusOperationsScreen.tsx src/utils/useChatSocket.ts src/tests/ittBusSettingsApi.test.ts src/tests/ittBusMetrics.test.ts
git commit -m "feat: add ITT rush thresholds and rush connection monitor"
```

---

### Task 6: Handover confirmation and exception records

**Files:**
- Modify: `src/utils/ittBusTrips.ts` (types, `tripHaystack`)
- Modify: `src/utils/ittBusTripStore.ts` (`arriveTrip` unchanged; add `confirmHandover`, `addTripException`)
- Modify: `server.ts` (`IttBusTripRecord`; two endpoints)
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (detail panel buttons, dialog)
- Modify: `src/components/ittbus/IttBusMovementHistoryPanel.tsx` (status badge handles `Cancelled`; handover column)
- Modify: `src/utils/ittBusMetrics.ts` (`Cancelled` excluded; confirmed handover count)
- Test: `src/tests/ittBusTripApi.test.ts` (extend), `src/tests/ittBusTrips.test.ts` (extend), `src/tests/ittBusMetrics.test.ts` (extend)

**Interfaces:**
- Produces:
  - `IttTripStatus = 'In Transit' | 'Arrived' | 'Cancelled'`
  - `export type IttTripExceptionCode = 'BUS_DELAYED' | 'BUS_CHANGED' | 'PAX_NOT_LOCATED' | 'PARTIAL_TRANSFER' | 'MISSED_CONNECTION' | 'CANCELLED'`
  - `export interface IttTripException { code: IttTripExceptionCode; note: string; operator: string; at: string }`
  - `IttBusTrip` adds optional `handoverStatus?: 'Pending' | 'Confirmed'; handedOverBy?: string; handedOverAt?: string; exceptions?: IttTripException[]`
  - `IttBusTripAuditEvent.action` adds `'HANDOVER_CONFIRMED' | 'EXCEPTION_ADDED' | 'CANCELLED'`
  - `POST /api/itt-bus/trips/:tripId/handover` body `{ recordVersion }` → 401 no operator; 404; 409 `NOT_ARRIVED` unless status `Arrived`; 409 `ALREADY_HANDED_OVER` if already Confirmed; 409 `VERSION_CONFLICT` on stale version; sets `handoverStatus: 'Confirmed'`, `handedOverBy: operator.name`, `handedOverAt: now`, audit action `HANDOVER_CONFIRMED`; broadcast as arrive does.
  - `POST /api/itt-bus/trips/:tripId/exception` body `{ code, note, recordVersion }` → 400 `INVALID_EXCEPTION` for unknown code; `CANCELLED` requires supervisor (403) and only from `In Transit` (409 `CANNOT_CANCEL`), sets `status: 'Cancelled'`, audit `CANCELLED`; other codes allowed on `In Transit` or `Arrived`, append to `exceptions` (note max 300), audit `EXCEPTION_ADDED`; `VERSION_CONFLICT` check as above.
  - `src/utils/ittBusTripStore.ts`:
    ```ts
    export async function confirmHandover(operatorId: string, tripId: string, recordVersion?: number): Promise<ArriveTripResult>
    export async function addTripException(operatorId: string, tripId: string, code: IttTripExceptionCode, note: string, recordVersion?: number): Promise<ArriveTripResult>
    ```
    (Reuse `ArriveTripResult`; return `{ ok: false, error, conflict, alreadyArrived }` the same way as `arriveTrip`.)
  - `server.ts`: `isIttSupervisor` (Task 5) used for `CANCELLED`.

- [ ] **Step 1: Write the failing tests**

API test additions (new trip `ITT-003`):
- Handover before arrival → 409 `NOT_ARRIVED`.
- Arrive `ITT-003` → 200, then handover with stale `recordVersion` → 409 `VERSION_CONFLICT`; handover with right version → 200, `handoverStatus === 'Confirmed'`, `handedOverBy === 'AlphaOp'`; second handover → 409 `ALREADY_HANDED_OVER`.
- Exception `BUS_DELAYED` on an In Transit trip → 200, `exceptions.length === 1`, `exceptions[0].code === 'BUS_DELAYED'`, note saved.
- Exception `CANCELLED` by `opAlpha` → 403; by `opSup` → 200 and `status === 'Cancelled'`; a second cancel → 409 `CANNOT_CANCEL`.
- Unknown code → 400 `INVALID_EXCEPTION`.
- Unit test: `tripHaystack` includes exception codes and handover status.
- Metrics test: a `Cancelled` trip is not counted in `activeBuses` or `totalPassengersToday`; an `Arrived` trip with `handoverStatus: 'Pending'` is not counted in `completedTransfersToday`; one with `'Confirmed'` is.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTripApi.test.ts; npx tsx src/tests/ittBusMetrics.test.ts`
Expected: FAIL — endpoints 404, types missing.

- [ ] **Step 3: Implement server and store**

Add the fields/types in `server.ts` and the two routes after the arrive route, sharing a small helper for version checking, saving, rollback, broadcast. Remember the supervisor client (`openClient(base, 'opSup', 'SupOp', 'Terminal 3 Concourse A')` with `role: 'Supervisor'` — extend `openClient` with an optional role argument, default `'Operations Controller'`).

Implement the three store functions; factor the shared fetch/response handling out of `arriveTrip` into `postTripAction(operatorId, path, body)` so there is one copy.

- [ ] **Step 4: Implement the UI**

Selected trip detail panel:
- When `status === 'Arrived'` and `handoverStatus !== 'Confirmed'`: button `Confirm Handover` (`aria-label="Confirm Handover"`), calls `confirmHandover`, shows error inline on failure, on success the panel shows `Handover: Confirmed by {handedOverBy} at {HH:mm}`.
- When `status === 'Arrived'` and confirmed: show the handover line.
- Exception controls: a `<select aria-label="Exception type">` with the six codes and labels, a note input `aria-label="Exception note"` (max 300), and button `Record Exception`. Show existing exceptions as lines `BUS DELAYED · note · operator · HH:mm`. Client sends the current `recordVersion`; on conflict refresh and show the error.
- `Cancelled` trips: status chip style uses theme `text-[var(--theme-text-secondary)]` with a border, text `Cancelled`; in the board table show `Cancelled` with no Mark Arrived button. History includes `Cancelled` only if the filter includes them: change `historyTrips` to `status === 'Arrived' || status === 'Cancelled'`.

`StatusChip` takes `IttBusTrip['status']`; add the third style.

`IttBusMetrics`: exclude `Cancelled` from counts; `completedTransfersToday` counts today's `Arrived` trips with `handoverStatus === 'Confirmed'` (remove the Task 4 compatibility fallback now that the field exists; on the server, default missing `handoverStatus` to `'Pending'` when an old arrived trip is read, so old trips show Pending, not Confirmed).

History panel: add a `Handover` column showing `Confirmed · by · time` or `Pending` / `—` for In Transit; `colSpan` becomes 11 and `min-w` 1020.

- [ ] **Step 5: Run the tests and typecheck**

Run:
```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTripApi.test.ts && npx tsx src/tests/ittBusTrips.test.ts && npx tsx src/tests/ittBusMetrics.test.ts && npx tsx src/tests/ittBusTeamsMessage.test.ts && npm run lint
```
Expected: pass.

- [ ] **Step 6: Commit**

```bash
git add server.ts src/utils/ittBusTrips.ts src/utils/ittBusTripStore.ts src/utils/ittBusMetrics.ts src/components/ittbus/IttBusOperationsScreen.tsx src/components/ittbus/IttBusMovementHistoryPanel.tsx src/tests/ittBusTripApi.test.ts src/tests/ittBusTrips.test.ts src/tests/ittBusMetrics.test.ts
git commit -m "feat: add ITT handover confirmation and exception records"
```

---

### Task 7: Bus congestion monitor

**Files:**
- Modify: `src/utils/ittBusMetrics.ts`
- Create: `src/components/ittbus/IttBusCongestionMonitor.tsx`
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (render beside or below the rush monitor)
- Test: `src/tests/ittBusMetrics.test.ts` (extend)

**Interfaces:**
- Produces:
  ```ts
  export interface IttBusCongestionArea { area: IttBusRouteArea; inTransit: IttBusTrip[]; warning: boolean }
  export function computeIttBusCongestion(trips: IttBusTrip[], nowIso: string, windowMinutes: number): IttBusCongestionArea[]
  ```
  For each destination area (`A`, `C`, `T2` after Task 8), collect `In Transit` trips whose `releaseTimestamp` is within the last `windowMinutes` minutes of `nowIso`. `warning` is true when `inTransit.length >= 2`. Return only areas with at least one trip, sorted by count descending.
  - `IttBusCongestionMonitor({ trips, windowMinutes, onOpenTool }: { trips: IttBusTrip[]; windowMinutes: number; onOpenTool?: (id: string) => void })` — shows one row per destination area with count and bus numbers; when any area has `warning`, shows a warning box: `{Area} transfer point: {n} bus movements expected within {window} minutes. Coordinate with the {Area} receiving team.` Uses theme amber tokens and a text label `Congestion watch`.

- [ ] **Step 1: Write the failing unit test**

Add checks: two In Transit trips to `C` released 5 and 10 minutes ago with `windowMinutes: 20` → one area `C` with `warning: true`; one released 30 minutes ago is excluded; one trip only → `warning: false`; `Arrived` and `Cancelled` trips are ignored; empty input → `[]`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusMetrics.test.ts`
Expected: FAIL — helper missing.

- [ ] **Step 3: Implement and render**

Implement `computeIttBusCongestion`; render the monitor on the board using `settings.congestionWindowMinutes`. Coordinate wording: use the destination area name via `routeLabel`, where `'C'` reads `Charlie (Echo)` in this text only (keep `routeLabel('C') === 'Charlie'` unchanged so existing labels and tests stay valid; add a local map in the component: `{ A: 'Alpha', C: 'Charlie (Echo)', T2: 'Terminal 2' }`).

- [ ] **Step 4: Run tests and typecheck, then commit**

```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusMetrics.test.ts && npm run lint && git add src/utils/ittBusMetrics.ts src/components/ittbus/IttBusCongestionMonitor.tsx src/components/ittbus/IttBusOperationsScreen.tsx src/tests/ittBusMetrics.test.ts && git commit -m "feat: add ITT bus congestion monitor"
```

**Release 2 gate:** restart the dev server; set thresholds as a supervisor (role in the user name/role field of the app's sign-in); check rush, congestion and handover flows with two browser sessions.

---

## Release 3 — Terminal 2 transfers

### Task 8: T2 route area with verified flydubai release

**Files:**
- Modify: `src/utils/ittBusTrips.ts` (`IttBusRouteArea` adds `'T2'`, `routeLabel`, `normalizeRouteArea`, `filterTrips` adds `'t2'`)
- Modify: `src/utils/ittBusFlightLookup.ts` (`export function isFlydubaiFlight(flightNumber: string): boolean` — normalized number starts with `FZ`)
- Modify: `server.ts` (release: areas `A|C|T2`, T2 validation, `t2Verified` stored)
- Modify: `src/utils/ittBusTripStore.ts` (`ReleaseTripInput` adds `t2Verified?: boolean`)
- Modify: `src/utils/ittBusMetrics.ts` (`t2TransfersToday` counted)
- Modify: `src/components/ittbus/IttBusDispatchPanel.tsx` (T2 option, verification checklist, verification warning)
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (filter chip `T2 Transfers`, dashboard card wired)
- Test: `src/tests/ittBusTrips.test.ts`, `src/tests/ittBusMetrics.test.ts`, `src/tests/ittBusTripApi.test.ts` (extend)

**Interfaces:**
- Consumes: `findIttBusFlight`, `getIttFlightDetails`, Tasks 2 and 4.
- Produces:
  - `routeLabel('T2') === 'Terminal 2'`; `normalizeRouteArea('T2') === 'T2'`; `routeLabel('C')` stays `'Charlie'`.
  - Server release rules: `fromArea` and `toArea` each in `A|C|T2` and different (400 `INVALID_ROUTE` otherwise). When either is `T2`: `body.t2Verified === true` required (400 `T2_VERIFICATION_REQUIRED`), `outboundFlight` normalized (remove spaces) must match `/^FZ\d+$/` (400 `T2_FLIGHT_NOT_FZ`), and `inboundFlight` must be non-empty (400 `T2_INBOUND_REQUIRED`). Stored trip gets `t2Verified: true` (omit for non-T2 trips).
  - `IttTripFilter` adds `'t2'` and `filterTrips(..., 't2')` keeps trips where `fromArea === 'T2' || toArea === 'T2'`.
  - `t2TransfersToday` = count of today's trips with a T2 area (any status except `Cancelled`), number (not null) once T2 exists.
  - Dispatch verification state: `const [t2Checks, setT2Checks] = useState({ inbound: false, outbound: false, terminal: false, timing: false, pax: false, bus: false, auth: false })`. Release is blocked (with message `Complete all T2 verification checks before release.`) unless every box is checked and the lookup rules pass.

- [ ] **Step 1: Write the failing tests**

API tests:
- Release `fromArea: 'A', toArea: 'T2'` without `t2Verified` → 400 `T2_VERIFICATION_REQUIRED`.
- With `t2Verified: true`, `inboundFlight: 'EK 523'`, `outboundFlight: 'FZ 102'` → 200, `t2Verified === true`, route label data intact.
- With `outboundFlight: 'EK 583'` and `t2Verified: true` → 400 `T2_FLIGHT_NOT_FZ`.
- With empty inbound → 400 `T2_INBOUND_REQUIRED`.
- `fromArea: 'T2', toArea: 'T2'` → 400 `INVALID_ROUTE`.
- Release `A` → `C` still ignores `t2Verified` and stores no `t2Verified`.

Unit tests: `filterTrips` with `'t2'`; `routeLabel('T2')`; `normalizeRouteArea('T2')`; `isFlydubaiFlight('FZ 102') === true`, `isFlydubaiFlight('EK 583') === false`.

Metrics: one today's trip `C` → `T2` → `t2TransfersToday === 1`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTripApi.test.ts; npx tsx src/tests/ittBusTrips.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement server, helpers, store**

Apply the Interfaces exactly. In the release fingerprint include `t2Verified` only for T2 trips. Widen `IttBusTrip.fromArea/toArea` type to `IttBusRouteArea`; keep stored values as strings.

- [ ] **Step 4: Implement the Dispatch T2 panel**

`From` and `To` selects gain `<option value="T2">Terminal 2</option>`; `handleFromAreaChange` must not force the other side to `A`/`C` when the new value is `T2` (keep the opposite of the current other side unless equal, then default to `A`). When either side is `T2`, show a `T2 Transfer Verification` block with seven checkboxes (labels from the spec: Inbound flight verified, Outbound FZ flight verified, Terminal 2 confirmed, Departure timing verified, Passenger count confirmed, Bus number recorded, Release authorized) and:
- If the outbound flight is not found in live departures, or the typed number is not FZ, or the live flight `aircraftTerminal` is present and not `2`: show the exact text `FLIGHT DETAILS REQUIRE VERIFICATION` in an amber box and block release.
- Otherwise show the outbound flight's STD/ETD, terminal and gate in the block.
- `Release Bus` is disabled while any check is unchecked (and the block explains why).

In the board: add filter chip `T2 Transfers` mapped to `'t2'`; the dashboard `T2 Transfers` card shows the number.

- [ ] **Step 5: Run the tests and typecheck**

Run:
```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTripApi.test.ts && npx tsx src/tests/ittBusTrips.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npx tsx src/tests/ittBusMetrics.test.ts && npm run lint
```
Expected: pass.

- [ ] **Step 6: Commit**

```bash
git add src/utils/ittBusTrips.ts src/utils/ittBusFlightLookup.ts src/utils/ittBusTripStore.ts src/utils/ittBusMetrics.ts server.ts src/components/ittbus/IttBusDispatchPanel.tsx src/components/ittbus/IttBusOperationsScreen.tsx src/tests/ittBusTrips.test.ts src/tests/ittBusTripApi.test.ts src/tests/ittBusMetrics.test.ts
git commit -m "feat: add verified Terminal 2 flydubai transfers to ITT bus"
```

**Release 3 gate:** light/dark contrast check of the T2 block; confirm a non-T2 release is unchanged; confirm the server rejects an unverified T2 release with curl.

---

## Release 4 — Route schedules, Teams options, supervisor view, full verification

### Task 9: Bus route and schedule configuration

**Files:**
- Create: `src/data/itt-bus-routes.json` (seed: the six workbook reference routes from the spec: `CC -> CA` Orange, `T2 -> CB Q` Green, `CD -> CB Q` Brown, `T2 -> CC` Purple, `CA -> T2` Red, `T2 -> CD` Sky Blue, all `active: false`, `verified: false`)
- Create: `src/utils/ittBusRoutes.ts`
- Modify: `server.ts` (new file path `ITT_BUS_ROUTES_FILE` or default `src/data/itt-bus-routes.json`; GET/PUT `/api/itt-bus/routes`, supervisor-only PUT)
- Create: `src/components/ittbus/IttBusRouteSchedule.tsx` (rendered in a new `itt_bus_supervisor` tool? No — render it in the History window header area? Decision: add a `itt_bus_routes` floating tool)
- Modify: `ToolRegistry.ts`, `moduleRegistry.ts`, `WorkspaceSettingsService.ts`, `App.tsx` (register `itt_bus_routes`: title `ITT Bus Routes & Schedule`, icon `Layers`, 1000×680, min 720×480)
- Test: `src/tests/ittBusRoutes.test.ts` (create, pure helpers), `src/tests/ittBusRoutesApi.test.ts` (create, API)

**Interfaces:**
- Produces:
  - `export interface IttBusRouteConfig { id: string; name: string; colorName: string; from: string; to: string; frequencyMinutes: number | null; firstDeparture: string; lastDeparture: string; durationMinutes: number | null; active: boolean; verified: boolean }` (`firstDeparture`/`lastDeparture` are `HH:mm` GST; `null` means not configured).
  - `export function nextIttBusDeparture(route: IttBusRouteConfig, nowGstHm: string): string | null` — when `active`, `verified`, `frequencyMinutes` > 0 and the time is inside `firstDeparture..lastDeparture` (wrapping past midnight when last < first), returns the next `HH:mm` on the frequency grid from `firstDeparture`; else `null`.
  - `export function minutesUntil(nowGstHm: string, targetHm: string): number` — 0..1439.
  - `GET /api/itt-bus/routes` → `{ success: true, routes }`. `PUT /api/itt-bus/routes` (supervisor) body `{ routes }` → validates each route (non-empty `id`, `name`, `from`, `to`; `frequencyMinutes` null or 1–240; times `HH:mm` or empty; `durationMinutes` null or 1–600), saves atomically, returns the saved list. 403 for non-supervisors.
  - `IttBusRouteSchedule` shows each route with colour name, from/to, frequency, active/inactive, verified/not verified, next departure or `Schedule not verified`, and an edit form per route (name, from, to, colour, frequency, first, last, duration, active, verified) plus a `Save routes` button. Text status labels only.

- [ ] **Step 1: Write the failing tests**

`ittBusRoutes.test.ts`:
- Route `CA -> T2` active, verified, first `06:00`, last `22:00`, frequency 15: at `07:07` → `07:15`; at `07:15` → `07:15`; at `22:00` → `22:00`; at `22:01` → `null`.
- `active: false` or `verified: false` or `frequencyMinutes: null` → `null`.
- Wrap-around route first `22:00`, last `02:00`, frequency 30: at `23:10` → `23:30`; at `01:45` → `02:00`; at `03:00` → `null`.
- `minutesUntil('23:50', '00:10') === 20`.
- Seed file check: six routes, all `active: false`, all `verified: false`.

`ittBusRoutesApi.test.ts` (port 3102): GET returns the six routes; PUT as non-supervisor → 403; PUT as supervisor with one edited route → 200 and persisted after restart; PUT with frequency `0` → 400; PUT with bad time `25:00` → 400.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusRoutes.test.ts; npx tsx src/tests/ittBusRoutesApi.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement helpers and server**

Follow the existing data-file pattern (backup once, temp file, rename, read-back; env override for tests). The routes file is separate from trips so a route edit never touches trip data. Seed is loaded only when the file does not exist; never overwrite an existing file on start.

- [ ] **Step 4: Register the tool and build the screen**

Add the tool to all four registration points as in Task 1, with the source checks added to `ittBusWindows.test.ts`. Build `IttBusRouteSchedule` with a `Save routes` action that calls `PUT` and shows the server error inline. Header buttons `Open Dispatch` and `Open Live Board` via `onOpenTool`.

- [ ] **Step 5: Run tests and typecheck, then commit**

```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusRoutes.test.ts && npx tsx src/tests/ittBusRoutesApi.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npm run test:workspace-hub && npm run lint && git add src/data/itt-bus-routes.json src/utils/ittBusRoutes.ts src/components/ittbus/IttBusRouteSchedule.tsx server.ts src/components/floating/ToolRegistry.ts src/utils/moduleRegistry.ts src/services/WorkspaceSettingsService.ts src/App.tsx src/tests/ittBusRoutes.test.ts src/tests/ittBusRoutesApi.test.ts src/tests/ittBusWindows.test.ts && git commit -m "feat: add ITT bus route and schedule configuration"
```

(If `src/data/itt-bus-routes.json` is gitignored with the other data files, force-add only the seed file or place the seed at `src/data/itt-bus-routes.seed.json` and copy it on first run. Do not commit runtime data.)

---

### Task 10: Teams message options

**Files:**
- Modify: `src/utils/ittBusTeamsMessage.ts`
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (Copy Alpha Update / Copy Echo Update in selected trip panel)
- Modify: `src/components/ittbus/IttBusMovementHistoryPanel.tsx` (`Copy Shift Handover`)
- Test: `src/tests/ittBusTeamsMessage.test.ts` (extend)

**Interfaces:**
- Produces:
  - `export function buildIttRushAlert(trip: IttBusTrip, minutesRemaining: number | null): string` — header `CRITICAL ITT CONNECTION` when minutes <= critical (caller decides the level; function takes `level: 'Rush' | 'Critical' | 'Normal'` instead of minutes): signature `buildIttRushAlert(trip: IttBusTrip, level: 'Rush' | 'Critical' | 'Normal', minutesRemaining: number | null): string`; lines Inbound, Outbound, Direction, Passengers, Bus, Released, Remaining Connection (`{n} min` or `Unknown`), Status.
  - `export function buildIttShiftHandover(trips: IttBusTrip[], operatorName: string, nowIso: string): string` — text block with date/shift header, counts (`Released`, `Arrived`, `Cancelled`, `In Transit`), and one line per trip: `{tripId} | {bus} | {from -> to} | {flights} | {pax} PAX | {status}`.
  - `export function buildIttT2Update(trip: IttBusTrip): string` — header `ITT TERMINAL 2 TRANSFER UPDATE`, Inbound, Outbound (FZ), Dest/Gate, PAX with F/J/W/Y, Bus, Released, Arrived/Pending, Status.

- [ ] **Step 1: Write the failing unit tests**

Add checks: rush alert Critical header and `Remaining Connection: 12 min`; rush alert with `null` minutes prints `Unknown`; T2 update contains `ITT TERMINAL 2 TRANSFER UPDATE` and the escort-free fields; shift handover with two trips contains `Released: 2`, `Arrived: 1`, and both trip IDs; no `undefined` or `NaN` in any output for an old trip.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTeamsMessage.test.ts`
Expected: FAIL — functions missing.

- [ ] **Step 3: Implement and wire the copy buttons**

Implementation is plain template strings using the existing helpers. In the board's rush monitor rows add `Copy Rush Alert` (uses the row's level and minutes). In the board selected trip add `Copy Alpha Update` when `fromArea === 'A'`, `Copy Echo Update` when `fromArea === 'C'`, and `Copy T2 Update` when either side is `T2`; each calls the builder and the shared clipboard helper. In History add `Copy Shift Handover` (uses trips visible in the current filter, the active operator name and `new Date().toISOString()`).

- [ ] **Step 4: Run tests and typecheck, then commit**

```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTeamsMessage.test.ts && npm run lint && git add src/utils/ittBusTeamsMessage.ts src/components/ittbus/IttBusOperationsScreen.tsx src/components/ittbus/IttBusMovementHistoryPanel.tsx src/components/ittbus/IttBusRushMonitor.tsx src/tests/ittBusTeamsMessage.test.ts && git commit -m "feat: add ITT Teams message options and shift handover"
```

---

### Task 11: Supervisor view and direction filters

**Files:**
- Modify: `src/utils/ittBusTrips.ts` (`IttTripFilter` adds `'alpha-to-charlie' | 'charlie-to-alpha'`; `filterTrips` handles them; `export function isSupervisorRole(role?: string): boolean` next to the filters — same rule as the server)
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (filter labels `Alpha -> Charlie`, `Charlie -> Alpha`, `Terminal 2`)
- Modify: `src/components/ittbus/IttBusRushMonitor.tsx` (show a `Supervisor` label after a successful threshold save)
- Test: `src/tests/ittBusTrips.test.ts` (extend)

**Interfaces:**
- Consumes: `IttBusTrip`, `IttBusSettingsStore` save, `useActiveUserId`; role text from the chat user store (use the existing hook that exposes the active user's role; if only the id is exposed, add no new store — derive the badge from the settings PUT result instead). Decision: do not duplicate the role on the client. The `Supervisor` badge appears only after a successful `saveIttBusSettings` in this session; the server stays the authority.
- Produces: `filterTrips` support for the two direction filters; `isSupervisorRole` (client mirror, used only for wording, never for access).

- [ ] **Step 1: Write the failing unit test**

Add checks: trips `A->C` and `C->A` and `A->T2`; filter `'alpha-to-charlie'` returns only the `A->C` trip; `'charlie-to-alpha'` only `C->A`; `isSupervisorRole('Operations Controller') === false`, `isSupervisorRole('Supervisor') === true`, `isSupervisorRole('Manager') === true`, `isSupervisorRole('Agent') === false`, `isSupervisorRole('') === false`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTrips.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement and verify**

Implement the filters and labels. After a successful threshold or route save show `Supervisor` next to the operator name in that window. Run:

```bash
cd P3-DXB-OPS-27DEC && npx tsx src/tests/ittBusTrips.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npm run lint && git add src/utils/ittBusTrips.ts src/components/ittbus/IttBusOperationsScreen.tsx src/tests/ittBusTrips.test.ts && git commit -m "feat: add ITT direction filters and supervisor label"
```

---

### Task 12: Runtime verification and handover

**Files:**
- Test: temporary Playwright script and temp data folder under the system temp folder (not committed)
- Modify: `progress.md` (entry with results)

**Interfaces:**
- Consumes: everything above.
- Produces: runtime evidence for the spec's Mandatory Verification list, and a clean data state.

- [ ] **Step 1: Build and start an isolated server**

Run `npm run build`. Copy `src/data` to a temp folder, start a background server on `127.0.0.1:3112` with `PORT=3112`, `NODE_ENV=production`, `ITT_BUS_MOVEMENTS_FILE` and `ITT_BUS_ROUTES_FILE` pointing at the temp copies. Do not touch port 3000 or the real data files.

- [ ] **Step 2: Run the Playwright script (Edge via `playwright-core`)**

Open two browser contexts (Alpha operator, Charlie operator) with distinct names. Check and print PASS/FAIL per line:
1. Open all four ITT windows from the Workspace Hub on context A; release a bus with F/J/W/Y = 1/2/3/4 in Dispatch. Live Board and History windows on A and B show the trip with `10` PAX and the breakdown line, without reload.
2. Confirm Arrival on B with escort `KHAN` and note `PAX RUSH TO GATE BY KHAN`; A shows Arrived, escort and note in the detail panel and History within 3 seconds.
3. Confirm Handover on A; B shows `Handover: Confirmed`.
4. Record exception `BUS_DELAYED`; it shows in both contexts.
5. Dispatch draft: close and reopen Dispatch; route, flights, dest and gate remain; bus number and cabin counts are empty after the release; `Copy Teams Update` fills the clipboard or shows the manual text box.
6. Dashboard cards match the visible trips (Active Buses, Buses Released, Buses Arrived, Total Passengers, Completed Transfers).
7. T2: typing `EK 583` as outbound with `To = Terminal 2` shows `FLIGHT DETAILS REQUIRE VERIFICATION` and blocks release; typing `FZ 102` with the seven boxes checked releases if the live feed has that flight, otherwise verify via the API that the server returns `T2_FLIGHT_NOT_FZ` for EK and 400 without `t2Verified`.
8. Settings: non-supervisor PUT returns 403; supervisor PUT saves; Rush card shows `Not set` before and a count after setting limits (if a live outbound flight exists).
9. Restart the temp server; all trips, handover, exceptions, thresholds and routes are still present.
10. Contrast check on the four ITT windows in light and dark (no failures; follow the existing audit used for the ITT dialog).
Save at least one screenshot per window in the temp folder. If any check fails, fix the cause, rerun the owning task's tests, rebuild, and rerun this step.

- [ ] **Step 3: Run the full check set**

```bash
cd P3-DXB-OPS-27DEC && npm run lint && npx tsx src/tests/ittBusTrips.test.ts && npx tsx src/tests/ittBusTripApi.test.ts && npx tsx src/tests/ittBusMetrics.test.ts && npx tsx src/tests/ittBusTeamsMessage.test.ts && npx tsx src/tests/ittBusSettingsApi.test.ts && npx tsx src/tests/ittBusRoutes.test.ts && npx tsx src/tests/ittBusRoutesApi.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npm run test:workspace-hub && npm run test:theme && npm run test:compliance && npm run build
```
Expected: all pass.

- [ ] **Step 4: Clean up, update `progress.md`, commit**

Stop the temp server, delete the temp script, screenshots and temp data folder. Leave the port 3000 server running with the new build (restart it once at the end so `server.ts` changes are live). Add a `progress.md` entry with the plan/spec paths, task list, test counts, runtime results and any item not verified. Commit only code and docs (no data files):

```bash
git add progress.md
git commit -m "docs: record ITT bus control center verification"
```

## Self-Review Notes

- Spec sections covered: §1 objectives (Tasks 1–11), §2 dashboard (Task 4), §3 fields (Tasks 2, 6, 8), §4 lifecycle (existing release/arrive + Tasks 6, 3), §5 Alpha/Echo coordination (shared store, Tasks 1, 11), §6 T2 (Task 8), §7 rush (Task 5), §8 congestion (Task 7), §9 Teams (Tasks 3, 10), §10 routes (Task 9), §11 staff (Tasks 5, 9, 11), §12 integration (shared flight lookup and store; Action Plan connection links stay out of scope — `pendingTransfers` remains `—`), §13 technical (existing stack, server authority, audit events), §14 phases and mandatory verification (release gates and Task 12), §15 sections (windows and cards).
- Deliberate gaps: `pendingTransfers` has no data source yet and is shown as `—`; `delayedTransfers` waits for an approved max transfer duration; automated Teams posting and GPS are out of scope per the decision record. Add a spec note or new task before implementing any of them.
