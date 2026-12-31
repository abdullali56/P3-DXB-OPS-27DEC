# T-Desk Dispatch Board (ITT Bus Operations) — Design

**Date:** 2026-12-31
**Replaces:** the ITT Bus Operations page (`IttBusOperationsScreen.tsx`) and the separate Dispatch page (`IttBusDispatchPanel.tsx`). The History and Routes pages stay.
**Earlier designs that still apply:** `2026-12-30-itt-bus-control-center-design.md` (decisions 2–10), `2026-12-30-itt-bus-one-screen-design.md` (one window, pages, kept state), `2026-12-30-itt-bus-mobile-layout-design.md` (responsive behavior, table only on wide screens).

## Intent and why

The operator gave a picture of a "T-Desk Dispatch Board": a stage board of transfers, with a pinned notebook beside it. The board groups work by stage instead of by bus trip. A transfer starts as **Pending Bus** (a connection that needs a bus), gets a bus (**Bus Assigned**), leaves (**In Transit**), and ends in **Overdue / Closed**.

Today the ITT Bus window starts at a bus trip: the operator types a bus number and releases it in one step, and the board is a table. Pending work from the Action Plan is not shown in ITT Bus. So the operator cannot see which connections still need a bus, and cannot plan the bus before release.

We chose **approach 1**: extend the existing trip record with a pre-release status and keep one shared record on the server. This keeps live sync between operators and reuses the tested release, arrival, handover and exception logic.

## Goals

- The Operations page becomes the four-column stage board: `Pending Bus`, `Bus Assigned`, `In Transit`, `Overdue / Closed`, each with a count.
- **Pending Bus** is filled automatically from Action Plan connections. No typing.
- `+ Add Transfer` creates a manual Pending card.
- `Assign Bus` on a card moves it to **Bus Assigned**.
- `Next →` on a card moves it to the next stage: assign, release, confirm arrival, or open details.
- **Overdue / Closed** holds overdue assigned/in-transit transfers and closed transfers (arrived or cancelled).
- A pinned `Notebook.text` rail sits beside the board, with `+GST Stamp`.
- The board works on desktop and on a phone, and every operator sees the same cards.
- History and Routes stay available. Existing release, arrival, handover, exception, Teams copy, T2 checks and supervisor rules keep working.

## Non-goals

- No change to the History page content, the Routes page content, the Teams text builders, the routes API, or the existing `trips` data shape for old records.
- No automatic arrival from live flights, no GPS, no automatic Teams posting.
- No new npm dependency. No new animation library.
- No removal of the unused legacy ITT code in this change (see Follow-up).
- No T2 auto-fill from the Action Plan in this change. T2 transfers are manual (`+ Add Transfer` / existing T2 checks).

## Anti-goals

- A second way to release a bus as its own window or page.
- Saving an Action Plan Pending card to the server before a bus is assigned.
- Inventing data: no made-up bus number, due time, city, or gate. An empty value shows `—`.
- Shared board state kept only in `localStorage`. Only the notebook rail and UI preferences use local storage.
- Horizontal page scroll on a 390 px screen.

## Constraints

- Theme tokens only (`var(--theme-*)`). Light and dark mode must both read correctly.
- Keep `ITT_BUS_TOOL_ID = 'itt_bus'`, `data-design-id`, `data-design-name`, `data-design-path`, and the page ids `operations`, `history`, `routes`.
- Keep the existing texts that tests and operators use (`Release Bus`, `Mark Arrived`, `Confirm Arrival`, `Copy Teams Update`, `Movement History (Completed Trips)`, `Load more`, `Confirm Handover`, `Record Exception`, route texts).
- Do not commit data files (`src/data/itt-bus-movements.json*`, `src/data/itt-bus-routes*`).
- Do not touch the dev server on port 3000 or real data in tests.
- Supervisor = role contains `supervisor` or `manager` (existing rule, unchanged).
- GST = UTC+4. Morning shift 05:00–17:00, night shift 17:00–05:00 (existing rule).

## Approaches considered

1. **Extend the trip record (chosen).** Add `Pending` and `Assigned` to the trip status, add `source`, `sourceKey`, `dueAt`, `inboundGate`. Action Plan cards stay virtual until a bus is assigned, then become a saved trip. Overdue is derived from `dueAt` and a clock. Server keeps the same JSON file, lock and `itt_bus:movement_update` broadcast.
2. **A separate `transfers` collection; trips become a child.** Cleaner long term, but two collections in sync, a migration for existing trips, and new list/broadcast channels. Too wide for this change.
3. **Browser-only board over current trips and the Action Plan.** Fastest, but Pending and Assigned would not be shared between operators. Fails a shared operations desk.

## Decisions

### 1. Status model

- `IttTripStatus` gains two values: `'Pending' | 'Assigned'`. The full type becomes `'Pending' | 'Assigned' | 'In Transit' | 'Arrived' | 'Cancelled'`.
- There is no separate `stage` field. The board stage is derived:
  - `Pending` → **Pending Bus**
  - `Assigned` → **Bus Assigned**
  - `In Transit` → **In Transit**, or **Overdue / Closed** when overdue (decision 8)
  - `Arrived`, `Cancelled` → **Overdue / Closed**
- A Pending or Assigned trip has an empty `releaseTimestamp` and empty `releasedBy`. Status `Pending` means no bus number yet (or an empty one); `Assigned` means a bus number is set.
- New optional fields on the trip record (server `IttBusTripRecord` and client `IttBusTrip`):
  - `source?: 'action-plan' | 'manual'` — where the transfer came from. Missing = old trip.
  - `sourceKey?: string` — the Action Plan connection identity (decision 3). Missing on manual and old trips.
  - `dueAt?: string` — UTC ISO time when the bus is due (the outbound departure date and time). Missing on old trips.
  - `inboundGate?: string` — the arrival-side gate, for example `A9`. The existing `gate` holds the departure gate(s), for example `C60/D17`.
- `IttBusTripAuditEvent.action` gains `'ASSIGNED'`.
- Old records need no migration. Old `In Transit` trips with no `dueAt` are never overdue unless the live outbound flight gives a departure time; they still show in **In Transit**. Old `Arrived` / `Cancelled` trips closed today show in **Overdue / Closed** like any closed trip.

### 2. Pending Bus from the Action Plan (automatic)

- Source: `ECCOperationsService.getActionPlans()` on the client, plus live flights from `useGlobalLiveFlights()`. The page subscribes to `ECCOperationsService.subscribe(...)` so an Action Plan change updates the board without reload.
- A connection becomes a Pending card when all of these are true:
  1. `isIttEligible` is true.
  2. The arrival area is Alpha or Charlie and the departure gate area is the other one (the same rule as `resolveSheetRoute` in `ittBusSheetRows.ts`: only `Alpha → Charlie` and `Charlie → Alpha`).
  3. It is not completed (`isCompleted` false).
  4. No saved trip exists with the same `sourceKey` in any status (Pending, Assigned, In Transit, Arrived, Cancelled).
  5. The connection is not the duplicate of an earlier connection with the same identity in this list.
- Mapping rules are the same as `ittActionPlanAdapter.buildIttActionPlanRows`:
  - `sourceKey` = compact uppercase `inboundFlight|outboundFlight|operationalDate`, using the inbound operational date (fallback: Action Plan `date`, else today GST).
  - City (`destination`) = live outbound `destination_iata`, else plan `destination`, uppercase.
  - Flights = normalized inbound and outbound flight numbers.
  - `inboundGate` = inbound gate from the existing enrichment (`effectiveGate`).
  - `gate` = outbound gate from the live outbound flight when found, else plan gate, uppercase; `TBA` when unknown.
  - `dueAt` = the outbound departure instant for the operational date, from live ETD, else live STD, else plan ETD, else plan STD. No time = no `dueAt`.
  - Cabins = plan `classF/J/W/Y`; when all four are zero and `paxCount > 0`, all passengers go to `Y` (same as the adapter).
  - `fromArea` / `toArea` = `A` / `C` from the arrival area and the departure gate area.
- Pending Action Plan cards are **not written to the server**. They exist while the Action Plan row exists. When the Action Plan is cleared or the row is removed, the card goes away. When a bus is assigned, the server saves a trip (decision 5), and from then on the saved trip is the card.
- A saved trip with the same `sourceKey` hides the Action Plan mirror in every status. A cancelled trip keeps the mirror hidden.
- The first Action Plan record for a `sourceKey` wins. Later duplicates are ignored.

### 3. Manual transfer (`+ Add Transfer`)

- `+ Add Transfer` opens a dialog with: destination/city, inbound flight, outbound flight, inbound gate, departure gate, due date and time (GST), From and To areas (`Alpha`, `Charlie`, `Terminal 2`), cabins F/J/W/Y, and a read-only Total PAX.
- On save, `POST /api/itt-bus/trips` stores a trip with status `Pending`, `source: 'manual'`, no `sourceKey`, no bus number. The card appears in **Pending Bus** for every operator.
- The dialog uses the same flight lookup cards (`IttFlightDetailCard`) and the same auto-fill rule as the old Dispatch page: Dest/Gate pre-fill from the matched outbound flight; manual edits win.
- The last typed form values are kept in `localStorage` under the existing key `itt_bus_dispatch_draft_v1` (same shape as today). After a successful save, bus number and cabins are cleared and route, flights and gates stay (same rule as the old release).
- `dueAt` is built from the typed date and time in GST (UTC+4). No time typed = no `dueAt`. The due date defaults to today GST.

### 4. Assign Bus

- Clicking `Assign Bus` on a Pending card, or `Next →` on it, opens a small dialog: card summary and a Bus Number input.
- Confirm calls `POST /api/itt-bus/trips/assign` for a manual Pending trip, or `POST /api/itt-bus/trips` with `busNumber` + `source: 'action-plan'` + `sourceKey` for an Action Plan card. Both return a trip with status `Assigned`.
- Bus number is required. The existing active-bus rule applies: if the same bus number has another `In Transit` or `Assigned` trip, the server answers 409 `BUS_ACTIVE` with the active trip. The dialog shows the same override text and `Confirm override release` as today (`force: true`).
- If the Action Plan card disappears while the assign dialog is open, the dialog shows `This Action Plan connection is no longer on the plan.` and saves nothing.
- Any signed-in operator can assign. Idempotency uses the existing `idempotencyKey` pattern.

### 5. Release (Bus Assigned → In Transit)

- `Next →` on an Assigned card opens the release dialog. It holds the fields the Dispatch page has today: bus number (editable), From/To, inbound/outbound flights, Dest/Gate, cabins F/J/W/Y, total, flight detail cards, and the full T2 Transfer Verification block when From or To is Terminal 2. The due time is shown read-only. `Release Bus` is the action.
- The server `POST /api/itt-bus/trips/release` accepts an optional `tripId`:
  - With `tripId`: the trip must be `Assigned`. The server checks the T2 rules as today, sets status `In Transit`, `releaseTimestamp`, `releasedBy`, the submitted fields, increments `recordVersion`, adds a `RELEASED` audit event and an arrival default. The active-bus check ignores the trip itself.
  - Without `tripId`: exactly today's behavior (creates a new `In Transit` trip). Existing callers and tests stay valid.
- A release from the board clears bus number and cabins in the draft storage (same as today) and leaves the card in **In Transit**.

### 6. Confirm arrival and closing

- `Next →` on an In Transit or Overdue card opens the existing `Confirm Bus Arrival` dialog (`escortedBy`, `arrivalNote`). It calls the existing arrive endpoint. After arrival the card goes to **Overdue / Closed**.
- A Closed card `Arrived` keeps `Confirm Handover` (existing rule), exceptions, Teams copy and flight cards in its detail dialog.
- Cancel: the existing `CANCELLED` exception code (supervisor only) is allowed on `Pending`, `Assigned` and `In Transit` trips, not only `In Transit`. A cancelled trip goes to **Overdue / Closed**. The exception endpoint and the selected-trip detail keep the same code.
- Card click (or `Next →` on a Closed card) opens a detail dialog with the content of today's selected-trip panel: ID, status, bus, route, flights, gates, released/arrived, PAX with cabins, released/received/escorted by, note, handover, exceptions, record-exception form, Teams copy buttons and flight cards. The old side panel is removed.

### 7. Board columns and cards

- Column order and titles: `Pending Bus`, `Bus Assigned`, `In Transit`, `Overdue / Closed`.
- Each column header shows the title and a count pill: amber for Pending, blue for Assigned, green for In Transit, red for Overdue / Closed.
- A card shows, top to bottom:
  1. City code (uppercase `destination`, large bold; `—` if empty) and the bus chip: `Assign Bus` (button) when Pending; `Bus <busNumber>` otherwise.
  2. Flights line: `INBOUND+OUTBOUND` with spaces removed (for example `EK0802+AT0247`); outbound only when inbound is empty.
  3. Gate line: `<inboundGate> → <gate>` (for example `A9 → C60/D17`); gate only when `inboundGate` is empty; `—` when both empty. Due time `HH:mm` GST on the right; `—` when no `dueAt`.
  4. PAX line: short cabin text (only non-zero cabins, in F J W Y order, for example `J2 Y4`; `Y1`; `—` when none) then ` · ` then a stage line:
     - Pending: `Awaiting bus`
     - Assigned: `Staged at <inboundGate>` when `inboundGate` exists, else `Bus assigned`
     - In Transit: `Released <HH:mm> GST`
     - Overdue: `+<N>m overdue`
     - Closed: `Arrived <HH:mm> GST` or `Cancelled`
     Then `Next →` on the right.
- `Next →` action by stage: Pending → Assign Bus dialog; Assigned → Release dialog; In Transit / Overdue → Confirm Arrival dialog; Closed → detail dialog.
- Card border uses the theme border; overdue cards show the overdue text in rose. No card animation other than the existing `animate-in` used in dialogs.
- Column order inside each column: earliest `dueAt` first, cards with no `dueAt` last, tie by `tripId`.
- Limits: Pending shows all Action Plan matches. Assigned and In Transit show all open trips. Closed shows only trips closed today (GST): `arrivalTimestamp` today for Arrived, or for Cancelled the `at` of the last `CANCELLED` exception (fallback `updatedAt`) today. History keeps the full record.
- Empty column text: `No transfers`.

### 8. Overdue rule

- A trip is overdue when its status is `Assigned` or `In Transit`, it has `dueAt`, and `nowMs > Date.parse(dueAt) + overdueGraceMinutes * 60000`.
- Pending cards are never overdue.
- `overdueGraceMinutes` is a new field in the settings `control` object (`itt-bus-movements.json`) and in `IttBusThresholds`. Whole number 0–240, default `0` (no invented grace). Only a supervisor can change it. The server validates and normalizes it; old files without the field load as `0`.
- The board clock ticks every 30 seconds (existing `nowMs` pattern), so overdue moves without reload.
- Overdue minutes shown = whole minutes past `dueAt + grace` (`+8m overdue`).

### 9. Sorting out the old Operations page parts

- The 9 metric cards become one compact summary strip under the board header: `Active <n> · Released <n> · Arrived <n> · PAX <n> · Rush <n or —> · T2 <n or —>` (labels unchanged in title text). Values still come from `computeIttBusMetrics`.
- The live countdown, rush monitor (including the supervisor form for rush warning, critical, congestion window and the new overdue grace) and congestion monitor move into a collapsible `Live tools` section under the summary strip. It is closed by default; the open state is saved in `localStorage` key `itt_bus_live_tools_open`. Their behavior and tests stay.
- The dispatch page is removed from `ITT_BUS_PAGES`. Pages become `Board` (`operations`), `History`, `Routes`. `requestIttBusPage('dispatch')` maps to `'operations'`, so old callers still work. The Routes page button `Open Dispatch` becomes `Open Board` and opens the board.
- `IttBusDispatchPanel.tsx` is deleted after its fields, draft memory and T2 checks move into the assign/release dialogs. `IttBusOperationsScreen.tsx` is rewritten as the board page (same file, same `data-design-id="itt-bus"`).

### 10. Header and layout

- Header on the board page: purple square bus icon, title `T-Desk Dispatch Board`, badge `ITT BUS FLOW`, subtitle `Stage-based transfer board + Pinned Notebook.text sticky rail`. Right side: search field with placeholder `Filter city, flight, bus...`, GST clock `HH:mm:ss GST` (ticks every second), and the blue `+ Add Transfer` button.
- The page tabs (`Board`, `History`, `Routes`) stay as a small segmented control beside the title (existing tablist roles and classes). History and Routes pages keep their own existing headers and content.
- Below `xl` the notebook rail moves under the board and is collapsed by default. Below `md` the four columns stack vertically in stage order with their headers. No horizontal page scroll at 390 px.
- Columns use the full remaining height and scroll inside themselves on desktop (the window does not scroll the board).

### 11. Pinned Notebook.text rail

- A narrow right column (`xl` and wider), width about 280 px, shows the notebook note in a yellow sticky style (amber card, existing theme text colors that pass contrast in dark and light).
- It shows the selected notebook note's text in a plain textarea, edits save to the same storage as the Notebook tool (`notebookTextService`: `loadNotebookStorage` / `saveNotebookStorage`, key `dxb_notebook_text_state_v1`), so text is shared with the Notebook window in the same browser. Notes stay local to the browser, as today.
- Footer: `+GST Stamp` button inserts `[HH:mm GST] ` at the caret using `getCurrentGstStamp()`; right side shows `UTF-8 · Auto-ready` and the note names (`/note-1.txt` style is the note title shown as `/note-<name>.txt`). A small note selector lists the notebook notes.
- If the notebook has no note, the rail shows `No notes` with a button to open the Notebook tool. No new notebook storage format.

### 12. Server summary (new and changed)

- `POST /api/itt-bus/trips` — create a Pending trip or an Assigned trip. A non-empty `busNumber` makes it `Assigned`; an empty one makes it `Pending`. `source: 'action-plan'` requires `sourceKey` and `busNumber`; `source: 'manual'` never sends `sourceKey`. Requires a signed-in operator. Validates fields as release does. Honours `source`, `sourceKey`, `dueAt`, `inboundGate`, cabins. Active-bus rule for Assigned. `sourceKey` duplicate returns 409 `SOURCE_EXISTS` with the existing trip. Uses `withIttMovementLock`, atomic save, read-back, then `broadcast('itt_bus:movement_update', ...)` with `{ trips, trip, collectionVersion }`.
- `POST /api/itt-bus/trips/:tripId/assign` — Pending → Assigned with a bus number. Same active-bus rule. 409 on a stale `recordVersion`.
- `POST /api/itt-bus/trips/release` — optional `tripId` (decision 5).
- `POST /api/itt-bus/trips/:tripId/exception` — `CANCELLED` allowed on Pending and Assigned (supervisor only).
- Settings `GET/PUT /api/itt-bus/settings` — add `overdueGraceMinutes` (0–240 integer).
- No new file, no new broadcast channel. Existing trip endpoints and the movement endpoints stay.

### 13. Client summary

- `src/utils/ittBusTrips.ts`: status type, new fields, `filterTrips`/`tripHaystack` include the new fields, `paxShortLabel(cabins)` helper (`J2 Y4`), `transferHaystack`.
- New pure module `src/utils/ittTransferBoard.ts`:
  - `export type IttBoardStage = 'pending' | 'assigned' | 'intransit' | 'overdue' | 'closed'`
  - `export const ITT_BOARD_COLUMNS: { id: IttBoardStage; label: string }[]`
  - `export interface IttTransferCard { key: string; tripId: string; recordVersion?: number; source: 'action-plan' | 'manual' | 'trip'; sourceKey?: string; city: string; inboundFlight: string; outboundFlight: string; inboundGate: string; gate: string; fromArea: string; toArea: string; dueAt: string; dueLabel: string; paxShort: string; busNumber: string; stage: IttBoardStage; statusLine: string; overdueMinutes: number | null }`
  - `export function transferStage(trip, nowMs, graceMinutes): IttBoardStage`
  - `export function buildActionPlanCards(actionPlans, liveFlights, existingTrips, nowMs, graceMinutes): IttTransferCard[]`
  - `export function buildTripCards(trips, liveFlights, nowMs, graceMinutes, todayGst): IttTransferCard[]`
  - `export function mergeBoardColumns(actionPlanCards, tripCards): Record<IttBoardStage, IttTransferCard[]>`
  - `export function filterBoardCards(cards, query): IttTransferCard[]`
- `src/utils/ittBusTripStore.ts`: add `createTrip` and `assignTrip`; `releaseTrip` accepts optional `tripId`.
- `src/utils/ittBusMetrics.ts`: `IttBusThresholds` gains `overdueGraceMinutes`; `busesReleasedToday` counts only trips that have a `releaseTimestamp` today and are not Pending/Assigned.
- `src/utils/ittBusSettingsStore.ts`: normalize and save the new field.
- UI in `src/components/ittbus/`: rewrite `IttBusOperationsScreen.tsx` as the board; new `IttDeskTransferCard.tsx`, `IttDeskAssignBusDialog.tsx`, `IttDeskTransferDialog.tsx` (add + release), `IttDeskTripDetailDialog.tsx`, `IttDeskNotebookRail.tsx`; update `IttBusScreen.tsx`, `IttBusStatusChip.tsx` (Pending, Assigned styles), `IttBusRushMonitor.tsx` (overdue grace field), `IttBusMovementHistoryPanel.tsx` (status text only), `IttBusRouteSchedule.tsx` (`Open Board`). Delete `IttBusDispatchPanel.tsx`.
- `src/utils/useChatSocket.ts` unchanged (the same `itt_bus:movement_update` applies trips).
- `src/App.tsx` unchanged (still renders `IttBusScreen` for `itt_bus`).

### 14. Page sketch

```
┌─ Header: [bus] T-Desk Dispatch Board  ITT BUS FLOW        [Filter city, flight, bus...]  15:02:18 GST  [+ Add Transfer]
│  Stage-based transfer board + Pinned Notebook.text sticky rail       [Board | History | Routes]
├─ Summary: Active 1 · Released 3 · Arrived 2 · PAX 10 · Rush — · T2 1            [Live tools ⌄]
├─ Pending Bus 2 ───────┬─ Bus Assigned 1 ─────┬─ In Transit 1 ─────┬─ Overdue / Closed 2 ─┬─ Notebook.text  /note-1.txt ─┐
│ ┌────────────────────┐│ ┌────────────────────┐│ ┌────────────────┐│ ┌────────────────────┐│ [14:55 GST] Alpha → Charlie   │
│ │ CMN      [Assign Bus]│ │ LED    [Bus 118]  │ │ NBO  [Bus 121] ││ │ ZRH  [Bus 123]     ││ - LED cluster (3 flights)      │
│ │ EK0802+AT0247      ││ │ EK0345+EK0175      ││ │ EK0315+EK0721  ││ │ EK0087+EK0088      ││   → Dep C18                    │
│ │ A9 → C60/D17  15:05││ │ A11 → C18    15:10 ││ │ A22 → C12 15:20││ │ B14 → A12    15:55 ││ - ZRH Gate B14 (+8m)           │
│ │ Y1 · Awaiting bus  ││ │ Y1 · Staged at A11 ││ │ Y3 · Released  ││ │ J2 Y4 · +8m overdue││ [15:01 GST] Overdue Watch      │
│ │             Next → ││ │             Next → ││ │      Next →    ││ │        Next →      ││ [+GST Stamp]  UTF-8 · Auto-ready│
│ └────────────────────┘│ └────────────────────┘│ └────────────────┘│ └────────────────────┘│                                │
└───────────────────────┴───────────────────────┴──────────────────┴───────────────────────┴────────────────────────────────┘
```

## What is left to the builder

- The exact store, server handler and JSX bodies. The plan gives signatures, endpoint shapes and test assertions.
- Which existing Action Plan enrichment helpers to call for `buildActionPlanCards` (reuse `enrichActionPlanRecords` / `findLiveFlightForOperationalLeg` / `parseBayGate` / `cleanGateOrStand` as in `ittActionPlanAdapter.ts`); the helper must stay pure and testable without a browser.
- Exact card spacing, colors inside the theme tokens, and responsive column widths.
- Runtime verification: Playwright at desktop (about 1440 px) and phone (390 px), two browser sessions for live sync, isolated server and temp data.

## Review Focus (inputs that can break a user's day)

1. Action Plan has two records with the same inbound/outbound/date: show one Pending card, not two.
2. Action Plan is cleared at 04:00–05:00 or 16:00–17:00 GST while cards are Pending or Assigned: saved Assigned/In Transit cards stay; unsaved Pending mirrors go; an arrived trip keeps its card in Closed.
3. `dueAt` is across midnight (for example 23:50 due, checked at 00:05 GST): it is still overdue by the right minutes, and "today" for Closed is GST date.
4. Two operators assign the same bus number at the same time: second one gets the active-bus prompt, and the override creates no duplicate trip.
5. Release is pressed twice or the record changed on another machine: 409/stale handling keeps one trip and the card moves once.

## Follow-up (not this change)

- Remove the unused legacy ITT stack after this board is live: `IttBusConverterPanel.tsx`, `ittMacsParser.ts`, `ittConnectionCalculationService.ts`, `ittActionPlanAdapter.ts` (after its helpers move), `ittBusSheetRows.ts`, `ittClearedConnections.ts`, `ittBusMovementStore.ts`, the `/api/itt-bus/movements` endpoints, and the dormant ITT sheet path in `GoogleExcelTool.tsx`. Separate plan.
