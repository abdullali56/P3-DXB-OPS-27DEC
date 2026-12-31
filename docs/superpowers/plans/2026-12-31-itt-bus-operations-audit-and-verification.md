# ITT Bus Operations — Read-Only Audit, Ideas and Verification Plan

> **For agentic workers:** This is a verification and reliability plan, not a feature build. Do not change product code until the human approves the tasks. Steps use `- [ ]` checkboxes.

**Goal:** Prove the existing ITT Bus Operations module is reliable for live DXB T-Desk use, close the two real gaps found in the read-only audit, and cover the Action Plan → History journey and multi-user sync with automated and browser tests.

**Architecture:** Keep the current design: Express server in `server.ts` owns the state, persists JSON files under `DXB_OPS_DATA_DIR`, and broadcasts `itt_bus:*` over WebSocket. Client stores (`ittBusTripStore.ts`, `ittBusMovementStore.ts`, `ittBusSettingsStore.ts`) apply snapshots. The board is pure logic (`ittTransferBoard.ts`) plus `IttBusOperationsScreen.tsx`.

**Tech Stack:** TypeScript, React 19, Vite, Express, ws, tsx test scripts (`src/tests/*.test.ts`).

**Spec:** this document (audit + design + plan in one file, because the user asked for no code changes during the audit).

## Audit result (evidence-based, read-only)

### Confirmed working (code + automated tests)

| Area | Evidence |
| --- | --- |
| Transfer lifecycle API: create → assign → release → arrive → handover → exception → cancel | `src/tests/ittTransferApi.test.ts` (36 checks), `src/tests/ittBusTripApi.test.ts` (56 checks) |
| Action Plan card → Pending Bus, no duplicate card after save | `src/utils/ittTransferBoard.ts` `buildActionPlanCards` (`taken` set), `src/tests/ittTransferBoard.test.ts` lines 125-152 |
| Action Plan assign creates one trip, second save blocked | `server.ts` POST `/api/itt-bus/trips` `SOURCE_EXISTS` check; `ittTransferApi.test.ts` lines 100-115 |
| Bus conflict + override | `server.ts` assign/create/release `BUS_ACTIVE`; tests in both API suites |
| Record version conflict | `VERSION_CONFLICT` in assign/release/arrive/handover/exception; covered in both API suites |
| Supervisor-only routes + validation + restart persistence | `src/tests/ittBusRoutesApi.test.ts` (24 checks) |
| Settings API supervisor + restart | `src/tests/ittBusSettingsApi.test.ts` (26 checks) |
| Trip persistence across restart | `ittBusTripApi.test.ts` lines 153-176 |
| Overdue + closed classification functions (GST midnight, closed today) | `ittTransferBoard.test.ts` lines 38-66 |
| Connecting time, cabin totals, T2 verification, Teams text, metrics, rush, congestion | `ittBusTrips.test.ts`, `ittBusMetrics.test.ts`, `ittBusTeamsMessage.test.ts`, `ittBusTripApi.test.ts` |
| Settings gear, tabs, route panel (desktop 1440x900 and narrow 493x893) | Browser check on 2026-12-31 (this chat) |
| Existing ITT test suites | 19 files, 666 checks pass (run 2026-12-31) |

### Confirmed gaps / defects

1. **Routes are not live-synced to other operators (P1, small).**
   `server.ts` PUT `/api/itt-bus/routes` broadcasts `itt_bus:routes_update`, but `src/utils/useChatSocket.ts` handles only `itt_bus:settings_update` and `itt_bus:movement_update`. `IttBusLiveCountdown.tsx` and `IttBusRouteSchedule.tsx` fetch `/api/itt-bus/routes` once on mount. A supervisor save does not update another open operator's countdown or settings panel until page reload.
2. **Overdue and Closed Today share one column (P2, presentation only).**
   `ITT_BOARD_COLUMNS` in `src/utils/ittTransferBoard.ts` has 4 columns, and `mergeBoardColumns` puts `stage === 'closed'` cards into `overdue`. The classifier already separates them (`transferStage` returns `'closed'`, `closedOnGstDate` filters today), so the split is presentation only.
3. **Trip WebSocket broadcast is not asserted by tests (P1 test gap).**
   `ittBusMovementApi.test.ts` checks both clients receive `itt_bus:movement_update` for the legacy movements API. `ittBusTripApi.test.ts` opens two WS clients but never asserts they receive trip updates. Browser two-operator sync is unverified.
4. **No automated test for the full Action Plan → History journey** (UI-level or API-level sequence with a real Action Plan record shape). API pieces exist separately; the end-to-end chain is unproven.
5. **Action Plan `SOURCE_EXISTS` message is misleading.** `IttDeskAssignBusDialog.tsx` shows "This Action Plan connection is no longer on the plan." when the server returns `SOURCE_EXISTS`. The connection is still on the plan; it already has a transfer.

### Unverified (needs browser / two users)

- Supervisor save in the Settings panel in a browser (API tested; UI save not clicked).
- Countdown refresh after a route save (blocked by gap 1).
- Two operators: A assigns/releases/arrives while B watches the board; B sees updates without reload, no stale status, no lost handover note.
- Server restart with browser reconnects.
- Overnight operations across GST midnight on the live board and History shift filter.

### Notes

- `AUDIT LAYOUT` and the RB103 Editable Excel are not in this repository. Use them as terminology/timing reference only, not as code or live truth.
- `npm test` runs only `eccOperationsTests.ts`. ITT suites are run file by file with `npx tsx src/tests/<name>.test.ts`.

## Ideas (ranked)

1. **Split "Overdue" and "Closed Today" columns.** Small, presentation only, no change to `transferStage`, `overdueMinutes` or `closedOnGstDate`. Big clarity gain for dispatchers.
2. **Add route sync store + `itt_bus:routes_update` handler.** One small store, two subscribers. Fixes countdown and settings panel for all users at once.
3. **Add a trip broadcast assertion test and an Action Plan lifecycle test.** Low cost, closes the biggest proof gap in P1.
4. **Run a two-browser runbook on an isolated temp server.** No real data touched; proves the P1 multi-user scenario.
5. **Optional follow-up:** show existing trip ID on `SOURCE_EXISTS` and refresh the board; add a per-trip audit timeline in the detail dialog (auditEvents already exist on the server record).
6. **Optional follow-up:** History shift filter is based on release hour (05:00–17:00 morning). Confirm with T-Desk that this matches the operational shift definition.

## Approaches considered

- **Column split:** (A) add a fifth `closed` key to `ITT_BOARD_COLUMNS` and `mergeBoardColumns` — picked; (B) keep 4 columns and badge closed cards inside Overdue — rejected, does not fix the confusion. Grid changes from `xl:grid-cols-4` to `xl:grid-cols-5`.
- **Route sync:** (A) add a small `ittBusRoutesStore.ts` with `applySnapshot` and subscribe from Countdown + RouteSchedule — picked, matches the trip/settings store pattern; (B) dispatch a `window` event and let each component re-fetch — rejected, duplicates fetching and state.
- **Testing:** all API tests spawn the server with `ITT_BUS_MOVEMENTS_FILE`/`DXB_OPS_DATA_DIR` temp paths; browser checks use a second server on a spare port with a temp data folder so port 3000 real data is never modified.

## Global Constraints

- Do not change the overdue calculation (`overdueMinutes`) or any trip status values (`Pending`, `Assigned`, `In Transit`, `Arrived`, `Cancelled`).
- Do not change `IttBusOperationsScreen.tsx` board title, header buttons, dialogs, or the Notebook rail.
- Do not touch real data on port 3000 during checks. Use `DXB_OPS_DATA_DIR` in a temp folder and a spare port.
- Run `npm run build` after UI changes; port 3000 serves `dist`.
- All UI text in simple English; theme tokens only (`var(--theme-*)`), no `bg-white`/`text-slate`.

## Review Focus

- A trip arriving at 00:05 GST on the next day: it must move to Closed Today for the new GST date, not stay Overdue.
- Two Action Plan operators assigning the same connection at the same moment: exactly one trip, other gets `SOURCE_EXISTS`.
- A second operator keeps a stale page open while a route is saved: countdown must re-render without reload.
- Supervisor save with invalid time (25:00) must not change what other users see (server rejects, no broadcast).
- A closed trip's card must not be counted in the Overdue badge.

---

### Task 1: Separate Overdue and Closed Today columns

**Files:**
- Modify: `src/utils/ittTransferBoard.ts` (`IttBoardStage`, `ITT_BOARD_COLUMNS`, `mergeBoardColumns`)
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (grid `xl:grid-cols-4` → `xl:grid-cols-5`, `COLUMN_COLORS.closed`)
- Test: `src/tests/ittTransferBoard.test.ts`, `src/tests/ittDeskBoardUi.test.ts`

**Interfaces:**
- `ITT_BOARD_COLUMNS: { id: Exclude<IttBoardStage, never>; label: string }[]` with ids `pending,assigned,intransit,overdue,closed` and labels `Pending Bus,Bus Assigned,In Transit,Overdue,Closed Today`.
- `mergeBoardColumns(actionPlanCards, tripCards): Record<'pending'|'assigned'|'intransit'|'overdue'|'closed', IttTransferCard[]>`; `stage === 'closed'` goes to `closed`, all sorting rules unchanged.

- [ ] **Step 1: Update tests first**
  In `ittTransferBoard.test.ts`: column ids/labels include `closed`; `byId('ITT-005').stage === 'closed'` appears under `columns.closed` and not in `columns.overdue`; add a card that is `In Transit` + overdue and assert it is in `overdue` only.
  In `ittDeskBoardUi.test.ts`: board source includes `xl:grid-cols-5` and `Column "Closed Today"` label comes from `ITT_BOARD_COLUMNS`.

- [ ] **Step 2: Run tests to see them fail**
  Run: `npx tsx src/tests/ittTransferBoard.test.ts` and `npx tsx src/tests/ittDeskBoardUi.test.ts`. Expected: FAIL on column counts and grid class.

- [ ] **Step 3: Implement**
  Add `'closed'` to the `mergeBoardColumns` return type and group; update `ITT_BOARD_COLUMNS`; add `closed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'` to `COLUMN_COLORS`; change the board grid to `xl:grid-cols-5`. Keep `buildTripCards` and `transferStage` untouched.

- [ ] **Step 4: Re-run tests + build**
  Run: `npx tsx src/tests/ittTransferBoard.test.ts && npx tsx src/tests/ittDeskBoardUi.test.ts && npm run build`. Expected: PASS and build OK.

- [ ] **Step 5: Browser check (desktop + narrow)**
  On a temp server, confirm 5 columns, Overdue count excludes arrived cards, Closed Today shows today's arrived/cancelled only.

- [ ] **Step 6: Commit**
  `git add src/utils/ittTransferBoard.ts src/components/ittbus/IttBusOperationsScreen.tsx src/tests/ittTransferBoard.test.ts src/tests/ittDeskBoardUi.test.ts && git commit -m "feat(itt-bus): split Overdue and Closed Today board columns"`

---

### Task 2: Live route sync for other operators

**Files:**
- Create: `src/utils/ittBusRoutesStore.ts`
- Modify: `src/utils/useChatSocket.ts` (add `case 'itt_bus:routes_update'`)
- Modify: `src/components/ittbus/IttBusLiveCountdown.tsx` and `IttBusRouteSchedule.tsx` (read from store)
- Test: `src/tests/ittBusRoutesApi.test.ts`, new `src/tests/ittBusRoutesStore.test.ts`

**Interfaces:**
- `IttBusRoutesStore`: `getSnapshot(): { routes: IttBusRouteConfig[]; lastSavedBy: IttBusRoutesSavedBy | null; loaded: boolean }`, `applySnapshot(payload)`, `refreshFromServer(): Promise<void>`, `subscribe(listener): () => void`; `useIttBusRoutes()` hook via `useSyncExternalStore`.
- `IttBusRouteSchedule.saveRoutes` updates the store from the PUT response; `useChatSocket` calls `IttBusRoutesStore.applySnapshot(payload)` on `itt_bus:routes_update`.

- [ ] **Step 1: Test first**
  `ittBusRoutesApi.test.ts`: open two WS clients, supervisor PUT, assert both clients receive `itt_bus:routes_update` with the saved route; rejected PUT must not broadcast. `ittBusRoutesStore.test.ts`: applySnapshot replaces routes; unchanged data still notifies.
- [ ] **Step 2: Run and see fail**
  `npx tsx src/tests/ittBusRoutesApi.test.ts` → FAIL on broadcast assertion.
- [ ] **Step 3: Implement store, WS handler, and subscribers**
  Remove the one-time fetch from both components; fetch on mount only if store not loaded; subscribe to the store.
- [ ] **Step 4: Re-run**
  `npx tsx src/tests/ittBusRoutesApi.test.ts && npx tsx src/tests/ittBusRoutesStore.test.ts && npx tsc --noEmit && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit**
  `git add src/utils/ittBusRoutesStore.ts src/utils/useChatSocket.ts src/components/ittbus/IttBusLiveCountdown.tsx src/components/ittbus/IttBusRouteSchedule.tsx src/tests/ittBusRoutesApi.test.ts src/tests/ittBusRoutesStore.test.ts && git commit -m "fix(itt-bus): sync saved routes to every open board"`

---

### Task 3: Lock Action Plan lifecycle and duplicate prevention with tests

**Files:**
- Test: `src/tests/ittBusTripApi.test.ts`, `src/tests/ittTransferApi.test.ts`
- Modify only if a test exposes a real defect: `server.ts`

**Interfaces:** existing POST endpoints only.

- [ ] **Step 1: Add failing assertions first**
  - Two WS clients joined; Operator A creates action-plan trip (`source: 'action-plan'`, `sourceKey: 'EK0802|EK0817|2026-12-31'`), releases, Operator B arrives; assert both WS clients received an `itt_bus:movement_update` carrying `trips`.
  - `Promise.all` of two creates with the same `sourceKey` and different `idempotencyKey`: exactly one 200, one 409 `SOURCE_EXISTS`; total trips for that sourceKey is 1.
  - Same `idempotencyKey` retry returns the same trip, no new trip.
  - Full chain on one trip: create action-plan (Assigned) → release (In Transit) → arrive (Arrived) → handover (Confirmed); GET `/api/itt-bus/trips` shows one record with release, arrival, handover fields; record is `Arrived` so History filter includes it.
- [ ] **Step 2: Run and record result**
  `npx tsx src/tests/ittBusTripApi.test.ts`. If all pass, keep the assertions as permanent coverage; if any fail, fix the smallest server cause.
- [ ] **Step 3: Re-run + commit**
  `git add src/tests/ittBusTripApi.test.ts && git commit -m "test(itt-bus): cover Action Plan lifecycle, duplicates and trip broadcasts"`

---

### Task 4: Browser verification runbook (two operators, no code change)

**Files:** none (report only)

- [ ] Start an isolated server on a spare port with a temp `DXB_OPS_DATA_DIR`; keep port 3000 data untouched.
- [ ] Operator A (normal tab) joins; Operator B (incognito or second profile, separate `dxb_aocc_client_id`) joins.
- [ ] A: Add Transfer / assign an Action Plan Pending card with Bus 25. Check in B: Pending card gone, bus card in Bus Assigned, no duplicate, badge counts correct.
- [ ] A: Release Bus 25. Check in B: card in In Transit without refresh; In Transit count +1.
- [ ] A: Confirm Arrival with escort and note. Check in B: card in Closed Today; open History → row shows arrival time, duration, escort, note.
- [ ] B: Confirm Handover. Check in A: handover shows Confirmed with operator and time.
- [ ] Add a second trip for Bus 25 while first is active: expect conflict dialog, override only after confirmation.
- [ ] Restart the temp server; reload both tabs; every record, handover, escort and note is still present.
- [ ] Save a route as supervisor in Settings; check the second tab's countdown updates without reload (after Task 2).
- [ ] Repeat the settings panel open/close and Board/History tabs at desktop and narrow width.

---

### Task 5 (optional, after 1–4): Clearer `SOURCE_EXISTS` handling

**Files:** `src/components/ittbus/IttDeskAssignBusDialog.tsx`, `src/tests/ittDeskBoardUi.test.ts`

- [ ] Show "This transfer already exists as <tripId>. Open it from the board." and call `IttBusTripStore.refreshFromServer()` so the mirror card disappears. Test asserts the new text and the refresh call. Commit separately.

---

### Self-review

- Every audit gap has a task: gap 1 → Task 2, gap 2 → Task 1, gap 3/4 → Task 3 + Task 4, gap 5 → Task 5.
- Column split does not change overdue math or statuses.
- Type names: `closed` added once in `IttBoardStage` and reused in `mergeBoardColumns` and `COLUMN_COLORS`.
- Review Focus items map to Task 1 (overnight closed, overdue badge), Task 3 (concurrent Action Plan, duplicate trip), Task 2 (stale countdown, rejected save).
