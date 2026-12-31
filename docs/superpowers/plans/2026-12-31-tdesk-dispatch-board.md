# T-Desk Dispatch Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the ITT Bus Operations page into the T-Desk Dispatch Board: Action Plan connections fill a `Pending Bus` column automatically, `+ Add Transfer` adds manual ones, and cards move through `Bus Assigned` → `In Transit` → `Overdue / Closed` on the shared trip record, with a pinned Notebook.text rail.

**Architecture:** Extend the existing trip record with two pre-release statuses (`Pending`, `Assigned`) and four optional fields. Server keeps one JSON file, one lock and the `itt_bus:movement_update` broadcast. A new pure module `src/utils/ittTransferBoard.ts` derives the board columns from trips and Action Plan rows. The board UI replaces `IttBusOperationsScreen.tsx`; the Dispatch page is folded into dialogs.

**Tech Stack:** React 19 + TypeScript, Tailwind theme tokens, Express `server.ts`, tsx test scripts (`check()` style), Edge headless / preview browser for runtime checks.

**Spec:** `docs/superpowers/specs/2026-12-31-tdesk-dispatch-board-design.md`

## Global Constraints

- Theme tokens only (`var(--theme-*)`). Light and dark mode must both read correctly.
- Keep `ITT_BUS_TOOL_ID = 'itt_bus'`, `data-design-id`, `data-design-name`, `data-design-path`, and page ids `operations`, `history`, `routes`.
- Keep texts tests and operators use: `Release Bus`, `Mark Arrived`, `Confirm Arrival`, `Copy Teams Update`, `Movement History (Completed Trips)`, `Load more`, `Confirm Handover`, `Record Exception`, route texts.
- Do not commit data files (`src/data/itt-bus-movements.json*`, `src/data/itt-bus-routes*`). Commit only the files listed in the task.
- Do not touch the dev server on port 3000 or real data in tests. Server tests use a temp file via `ITT_BUS_MOVEMENTS_FILE` and their own port.
- Supervisor = role contains `supervisor` or `manager` (case-insensitive). Any signed-in operator can create, assign, release, arrive and record exceptions.
- GST = UTC+4. Morning shift 05:00–17:00, night shift 17:00–05:00.
- No new npm dependency.
- Do not invent data: empty values show `—`.
- Tests run from `P3-DXB-OPS-27DEC` with `npx tsx src/tests/<file>.test.ts`.

## Review Focus

1. Action Plan has two records with the same inbound/outbound/date: show one Pending card, not two. (Task 3 test)
2. Action Plan is cleared while cards are Pending or Assigned: a saved trip with the same `sourceKey` (any status, including Cancelled) hides the mirror; unsaved mirrors go. (Task 3 test)
3. A due time across midnight (due 23:50 GST, checked 00:05 GST next day) is overdue by 15 minutes; "closed today" uses GST date for both arrived and cancelled trips. (Task 2 test)
4. Two operators assign the same bus at the same time: second gets 409 `BUS_ACTIVE`; `force: true` creates no duplicate trip. (Task 6 test)
5. Release is pressed twice or the record changed elsewhere: second release of the same trip returns 409 `ALREADY_RELEASED`; stale `recordVersion` returns 409 `VERSION_CONFLICT`; one trip only. (Task 7 test)

---

### Task 1: Trip status model and card text helpers

**Files:**
- Modify: `src/utils/ittBusTrips.ts`
- Test: `src/tests/ittBusTrips.test.ts` (extend)

**Interfaces:**
- Produces:
  - `export type IttTripStatus = 'Pending' | 'Assigned' | 'In Transit' | 'Arrived' | 'Cancelled'`
  - `IttBusTrip` adds optional `source?: 'action-plan' | 'manual'`, `sourceKey?: string`, `dueAt?: string`, `inboundGate?: string`
  - `IttBusTripAuditEvent['action']` adds `'ASSIGNED'`
  - `export function paxShortLabel(c: IttTripCabins | null): string`

- [ ] **Step 1: Add failing checks to `src/tests/ittBusTrips.test.ts`**

```ts
import { paxShortLabel } from '../utils/ittBusTrips';
// append near the end, before the summary/exit lines:
check('paxShortLabel skips zero cabins', paxShortLabel({ firstClass: 0, businessClass: 2, premiumEconomy: 0, economyClass: 4 }) === 'J2 Y4');
check('paxShortLabel full order', paxShortLabel({ firstClass: 1, businessClass: 2, premiumEconomy: 3, economyClass: 10 }) === 'F1 J2 W3 Y10');
check('paxShortLabel all zero is dash', paxShortLabel({ firstClass: 0, businessClass: 0, premiumEconomy: 0, economyClass: 0 }) === '—');
check('paxShortLabel null is dash', paxShortLabel(null) === '—');
const pendingTrip: IttBusTrip = { ...baseTrip, status: 'Pending', source: 'manual', dueAt: '2026-12-31T11:05:00.000Z', inboundGate: 'A9' };
check('Pending trip is a valid IttBusTrip', pendingTrip.status === 'Pending' && pendingTrip.inboundGate === 'A9');
```

(`baseTrip` is the existing fixture name in this file; if the file builds trips inline, reuse the first full trip object it already defines.)

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittBusTrips.test.ts`
Expected: FAIL — `paxShortLabel` is not exported.

- [ ] **Step 3: Implement in `src/utils/ittBusTrips.ts`**

- Widen `IttTripStatus` and the audit `action` union as in Interfaces.
- Add the four optional fields to `IttBusTrip` with the doc comments from the spec.
- Add `paxShortLabel`: return `'—'` for null or when all four counts are 0; else join `${letter}${count}` for non-zero counts in order F, J, W, Y with a single space.
- Add `t.sourceKey`, `t.inboundGate`, `t.dueAt` to the `tripHaystack` parts list.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittBusTrips.test.ts && npx tsc --noEmit`
Expected: PASS, then exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/utils/ittBusTrips.ts src/tests/ittBusTrips.test.ts
git commit -m "feat(itt-bus): add Pending/Assigned trip status and pax short label"
```

---

### Task 2: Board pure helpers — stages, trip cards, merge, filter

**Files:**
- Create: `src/utils/ittTransferBoard.ts`
- Create: `src/tests/ittTransferBoard.test.ts`

**Interfaces:**
- Consumes: `IttBusTrip`, `IttTripStatus`, `tripCabinBreakdown`, `paxShortLabel`, `gstDateFromIso`, `gstHmFromIso` from `./ittBusTrips`; `DxbRawFlight`; `findIttBusFlight` from `./ittBusFlightLookup`.
- Produces:
  ```ts
  export type IttBoardStage = 'pending' | 'assigned' | 'intransit' | 'overdue' | 'closed';
  // [{ id: 'pending', label: 'Pending Bus' }, { id: 'assigned', label: 'Bus Assigned' },
  //  { id: 'intransit', label: 'In Transit' }, { id: 'overdue', label: 'Overdue / Closed' }]
  export const ITT_BOARD_COLUMNS: { id: IttBoardStage; label: string }[];
  export interface IttTransferCard {
    key: string; tripId: string; recordVersion?: number;
    source: 'action-plan' | 'manual' | 'trip'; sourceKey?: string;
    city: string; inboundFlight: string; outboundFlight: string;
    inboundGate: string; gate: string; fromArea: string; toArea: string;
    dueAt: string; dueLabel: string; paxShort: string; busNumber: string;
    stage: IttBoardStage; statusLine: string; overdueMinutes: number | null;
    cabins: { firstClass: number; businessClass: number; premiumEconomy: number; economyClass: number } | null;
    releaseTimestamp: string;
  }
  export function transferStage(status: IttTripStatus, dueAtIso: string, nowMs: number, graceMinutes: number): IttBoardStage;
  export function overdueMinutes(dueAtIso: string, nowMs: number, graceMinutes: number): number | null;
  export function resolveTripDueAt(trip: IttBusTrip, liveFlights: DxbRawFlight[]): string;
  export function closedOnGstDate(trip: IttBusTrip, todayGst: string): boolean;
  export function compactFlights(inbound: string, outbound: string): string;
  export function buildTripCards(trips: IttBusTrip[], liveFlights: DxbRawFlight[], nowMs: number, graceMinutes: number, todayGst: string): IttTransferCard[];
  export function sortCards(cards: IttTransferCard[]): IttTransferCard[];
  export function mergeBoardColumns(actionPlanCards: IttTransferCard[], tripCards: IttTransferCard[]): Record<IttBoardStage, IttTransferCard[]>;
  export function filterBoardCards(cards: IttTransferCard[], query: string): IttTransferCard[];
  ```

**Note on columns:** the four columns are Pending Bus (`pending`), Bus Assigned (`assigned`), In Transit (`intransit`), Overdue / Closed (`overdue`). `closed` is a stage value used for cards; `mergeBoardColumns` puts both `overdue` and `closed` cards in the last column and returns keys `pending`, `assigned`, `intransit`, `overdue`.

- [ ] **Step 1: Write the failing test `src/tests/ittTransferBoard.test.ts`**

Use the `check()` style. Define fixtures:

```ts
const NOW = Date.parse('2026-12-31T11:05:00.000Z'); // 15:05 GST
const TODAY = '2026-12-31';
const baseTrip: IttBusTrip = {
  internalId: 'x', tripId: 'ITT-001', busNumber: '118', fromArea: 'A', toArea: 'C', route: 'A -> C',
  operationalDate: TODAY, inboundFlight: 'EK 802', outboundFlight: 'AT 247', destination: 'cmn',
  gate: 'C60/D17', inboundGate: 'A9', passengerCount: 1, linkedConnectionIds: [], dispatchPaxSnapshot: 1,
  economyClass: 1, firstClass: 0, businessClass: 0, premiumEconomy: 0,
  dueAt: '2026-12-31T11:05:00.000Z', releaseTimestamp: '2026-12-31T10:40:00.000Z', arrivalTimestamp: '',
  releasedBy: 'ALI', receivedBy: '', status: 'Assigned', migrationReviewStatus: 'OK',
  createdAt: '2026-12-31T10:00:00.000Z', updatedAt: '2026-12-31T10:00:00.000Z', recordVersion: 2, auditEvents: [],
};
```

Assertions (all must be in the test file):

```ts
check('columns order', ITT_BOARD_COLUMNS.map((c) => c.id).join(',') === 'pending,assigned,intransit,overdue');
check('column labels', ITT_BOARD_COLUMNS.map((c) => c.label).join(',') === 'Pending Bus,Bus Assigned,In Transit,Overdue / Closed');
check('pending is never overdue', transferStage('Pending', '2026-12-31T09:00:00.000Z', NOW, 0) === 'pending');
check('assigned overdue', transferStage('Assigned', '2026-12-31T10:55:00.000Z', NOW, 0) === 'overdue');
check('assigned with grace', transferStage('Assigned', '2026-12-31T10:55:00.000Z', NOW, 10) === 'assigned');
check('in transit overdue', transferStage('In Transit', '2026-12-31T10:55:00.000Z', NOW, 0) === 'overdue');
check('in transit on time', transferStage('In Transit', '2026-12-31T11:10:00.000Z', NOW, 0) === 'intransit');
check('no due date stays in transit', transferStage('In Transit', '', NOW, 0) === 'intransit');
check('arrived is closed', transferStage('Arrived', '', NOW, 0) === 'closed');
check('cancelled is closed', transferStage('Cancelled', '', NOW, 0) === 'closed');
check('overdue minutes 10', overdueMinutes('2026-12-31T10:55:00.000Z', NOW, 0) === 10);
check('overdue minutes null on time', overdueMinutes('2026-12-31T11:10:00.000Z', NOW, 0) === null);

// midnight case (Review Focus 3)
const dueLate = '2026-12-31T19:50:00.000Z'; // 23:50 GST 2026-12-31
const justAfterMidnight = Date.parse('2026-12-31T20:05:00.000Z'); // 00:05 GST 2027-01-01
check('midnight overdue 15', overdueMinutes(dueLate, justAfterMidnight, 0) === 15 && transferStage('In Transit', dueLate, justAfterMidnight, 0) === 'overdue');

// closed today in GST
const arrivedToday = { ...baseTrip, tripId: 'ITT-005', status: 'Arrived' as const, arrivalTimestamp: '2026-12-31T10:50:00.000Z' };
const arrivedOld = { ...baseTrip, tripId: 'ITT-006', status: 'Arrived' as const, arrivalTimestamp: '2026-12-30T10:50:00.000Z' };
check('arrived today closed today', closedOnGstDate(arrivedToday, TODAY) === true);
check('old arrived not closed today', closedOnGstDate(arrivedOld, TODAY) === false);
const cancelledToday = { ...baseTrip, tripId: 'ITT-007', status: 'Cancelled' as const, releaseTimestamp: '', updatedAt: '2026-12-31T09:00:00.000Z', exceptions: [{ code: 'CANCELLED' as const, note: '', operator: 'SUP', at: '2026-12-31T09:00:00.000Z' }] };
const cancelledOld = { ...cancelledToday, tripId: 'ITT-008', updatedAt: '2026-12-30T09:00:00.000Z', exceptions: [{ code: 'CANCELLED' as const, note: '', operator: 'SUP', at: '2026-12-30T09:00:00.000Z' }] };
check('cancelled today closed today', closedOnGstDate(cancelledToday, TODAY) === true);
check('cancelled yesterday not closed today', closedOnGstDate(cancelledOld, TODAY) === false);
const pendingManual = { ...baseTrip, tripId: 'ITT-009', status: 'Pending' as const, busNumber: '', releaseTimestamp: '' };
const assignedNoGate = { ...baseTrip, tripId: 'ITT-012', status: 'Assigned' as const, inboundGate: undefined };
const inTransitNow = { ...baseTrip, tripId: 'ITT-013', status: 'In Transit' as const, dueAt: '2026-12-31T11:10:00.000Z' };
const assignedOnTime = { ...baseTrip, tripId: 'ITT-015', status: 'Assigned' as const, dueAt: '2026-12-31T11:10:00.000Z' };
```

Also assert:

```ts
check('compactFlights removes spaces', compactFlights('EK 802', 'AT 0247') === 'EK802+AT0247');
check('compactFlights outbound only', compactFlights('', 'EK 802') === 'EK802');
const allTrips = [baseTrip, arrivedToday, arrivedOld, pendingManual, cancelledToday, cancelledOld, assignedNoGate, inTransitNow, assignedOnTime];
const cards = buildTripCards(allTrips, [], NOW, 0, TODAY);
const assignedCard = cards.find((c) => c.tripId === 'ITT-001')!;
check('card key prefix', assignedCard.key === 'trip:ITT-001');
check('card city upper', assignedCard.city === 'CMN');
check('card flights', compactFlights(assignedCard.inboundFlight, assignedCard.outboundFlight) === 'EK802+AT247');
check('card gates', assignedCard.inboundGate === 'A9' && assignedCard.gate === 'C60/D17');
check('card due label', assignedCard.dueLabel === '15:05');
check('card pax short', assignedCard.paxShort === 'Y1');
check('overdue status line', assignedCard.stage === 'overdue' && assignedCard.statusLine === '+10m overdue' && assignedCard.overdueMinutes === 10);
check('old closed trips excluded from board', !cards.some((c) => c.tripId === 'ITT-006' || c.tripId === 'ITT-008'));
const byId = (id: string) => cards.find((c) => c.tripId === id)!;
check('arrived today kept in closed column', byId('ITT-005').stage === 'closed' && byId('ITT-005').statusLine === 'Arrived 14:50 GST');
check('cancelled today kept in closed column', byId('ITT-007').stage === 'closed' && byId('ITT-007').statusLine === 'Cancelled');
check('pending manual card', byId('ITT-009').stage === 'pending' && byId('ITT-009').statusLine === 'Awaiting bus');
check('assigned without inbound gate', byId('ITT-012').statusLine === 'Bus assigned');
check('in transit status line', byId('ITT-013').stage === 'intransit' && byId('ITT-013').statusLine === 'Released 14:40 GST');
const noDueCard = buildTripCards([{ ...baseTrip, tripId: 'ITT-014', dueAt: undefined }], [], NOW, 0, TODAY)[0];
check('missing due shows dash', noDueCard.dueLabel === '—' && noDueCard.dueAt === '');

Legacy due fallback:

```ts
const legacy = { ...baseTrip, status: 'In Transit' as const, dueAt: undefined };
const liveFlight = { flightNumber: 'AT247', arrivalDepartureFlag: 'D', scheduledoffblockTime: '2026-12-31T11:10:00.000Z' } as any;
check('legacy due from live flight', resolveTripDueAt(legacy, [liveFlight]) === '2026-12-31T11:10:00.000Z');
check('legacy no flight no due', resolveTripDueAt(legacy, []) === '');
```

Sorting, merge and filter:

```ts
const late = { ...baseTrip, tripId: 'ITT-010', dueAt: '2026-12-31T11:30:00.000Z' };
const noDue = { ...baseTrip, tripId: 'ITT-011', dueAt: undefined };
check('sort by due, no due last', sortCards([noDue, late, baseTrip]).map((c) => c.tripId).join(',') === 'ITT-001,ITT-010,ITT-011');
const merged = mergeBoardColumns([apCard], buildTripCards(allTrips, [], NOW, 0, TODAY));
check('merge puts cards in their columns', merged.pending.length === 2 && merged.assigned.length === 1 && merged.intransit.length === 1);
check('merge puts overdue and closed in the last column', merged.overdue.length === 4 && merged.overdue.some((c) => c.stage === 'closed') && merged.overdue.some((c) => c.stage === 'overdue'));
check('filter by city', filterBoardCards(all, 'cmn').length === 1);
check('filter by compact flight', filterBoardCards(all, 'ek0802').length === 1);
check('filter by bus number', filterBoardCards(all, '118').some((c) => c.tripId === 'ITT-001'));
check('empty query keeps all', filterBoardCards(all, '   ').length === all.length);
check('no match empty', filterBoardCards(all, 'zzz').length === 0);
```

(`apCard` is a hand-built `IttTransferCard` with `stage: 'pending'`, `key: 'ap:EK1|EK2|2026-12-31'`.)

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittTransferBoard.test.ts`
Expected: FAIL — module `../utils/ittTransferBoard` not found.

- [ ] **Step 3: Implement `src/utils/ittTransferBoard.ts` (this task's part only)**

Rules:
- `overdueMinutes`: parse `dueAtIso`; return `null` for empty/invalid due. `over = nowMs - (due + Math.max(0, graceMinutes) * 60000)`. Return `Math.floor(over / 60000)` when `over > 0`, else `null`.
- `transferStage`: `Pending` → `'pending'`; `Assigned` → overdue or `'assigned'`; `In Transit` → overdue or `'intransit'`; `Arrived` / `Cancelled` → `'closed'`. Overdue uses `overdueMinutes(...) !== null`.
- `resolveTripDueAt`: `trip.dueAt` if non-empty; else look up `findIttBusFlight(liveFlights, trip.outboundFlight, 'D')`; when not `mismatch` and a flight exists, use `flight.estimatedOffBlockTime || flight.scheduledoffblockTime || ''`; else `''`.
- `closedOnGstDate`: `Arrived` → `gstDateFromIso(trip.arrivalTimestamp) === todayGst`; `Cancelled` → date of the last exception with `code === 'CANCELLED'` (`at`), fallback `trip.updatedAt`; any other status → `false`.
- `compactFlights`: uppercase after removing whitespace from both; join with `+` when both non-empty, else the one that exists.
- `buildTripCards`: map every trip to a card. Skip trips whose `stage === 'closed'` and `!closedOnGstDate(trip, todayGst)` (closed column = today only). Card values: `key: 'trip:' + tripId`, `source: trip.source ?? 'trip'`, `city: (destination || '—').toUpperCase()`, `dueAt` = `resolveTripDueAt`, `dueLabel` = `gstHmFromIso(dueAt) || '—'`, `paxShort` = `paxShortLabel(tripCabinBreakdown(trip))`, `cabins` = `tripCabinBreakdown(trip)`, `busNumber: trip.busNumber || ''`, `overdueMinutes` = `overdueMinutes(dueAt, nowMs, graceMinutes)`. `statusLine`:
  - pending: `'Awaiting bus'`
  - assigned: `inboundGate ? 'Staged at ' + inboundGate : 'Bus assigned'`
  - overdue: `'+' + overdueMinutes + 'm overdue'`
  - intransit: `` `Released ${gstHmFromIso(trip.releaseTimestamp)} GST` ``
  - closed: `status === 'Cancelled' ? 'Cancelled' : \`Arrived ${gstHmFromIso(trip.arrivalTimestamp)} GST\``
- `sortCards`: by parsed `dueAt` ascending, cards with no/invalid `dueAt` last, then `tripId` ascending (compare `localeCompare`).
- `mergeBoardColumns`: copy both lists, put `stage === 'pending'` in `pending`, `'assigned'` in `assigned`, `'intransit'` in `intransit`, `'overdue'` and `'closed'` in `overdue`; `sortCards` each list.
- `filterBoardCards`: lowercase query trimmed; empty returns all. Match when the query (spaces removed) or the raw query appears in a lowercase haystack built from `city`, `inboundFlight`, `outboundFlight`, compact flights, `inboundGate`, `gate`, `busNumber`, `tripId`, `fromArea`, `toArea`. Compare compact query against compact haystack (whitespace removed) so `ek0802` matches `EK 802`.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittTransferBoard.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/utils/ittTransferBoard.ts src/tests/ittTransferBoard.test.ts
git commit -m "feat(itt-bus): add transfer board stage and trip card helpers"
```

---

### Task 3: Action Plan pending cards

**Files:**
- Modify: `src/utils/ittTransferBoard.ts`
- Test: `src/tests/ittTransferBoard.test.ts` (extend)

**Interfaces:**
- Consumes: `buildIttActionPlanRows` from `./ittActionPlanAdapter`; `resolveSheetRoute` from `./ittBusSheetRows`; `resolveActionPlanLegDate` from `./flightActionPlanSelector`; `ActionPlanRecord` from `../types/eccOperations`.
- Produces:
  - `export function actionPlanSourceKey(inboundFlight: string, outboundFlight: string, operationalDate: string): string` — compact uppercase parts joined with `|` (spaces removed).
  - `export function buildActionPlanCards(actionPlans: ActionPlanRecord[], liveFlights: DxbRawFlight[], existingTrips: IttBusTrip[], nowMs: number, graceMinutes: number): IttTransferCard[]`

- [ ] **Step 1: Add failing checks to `src/tests/ittTransferBoard.test.ts`**

```ts
import { actionPlanSourceKey, buildActionPlanCards } from '../utils/ittTransferBoard';
const plan = (over: Record<string, unknown> = {}) => ({
  id: 'p1', date: '2026-12-31', inboundFlight: 'EK 802', outboundFlight: 'EK 817',
  inboundGate: 'A9', inboundBayGate: 'A09/A9', outboundGate: 'C18', outboundBayGate: 'C18/C18',
  destination: 'LHR', classF: 0, classJ: 0, classW: 0, classY: 3, paxCount: 3,
  std: '15:05/31', etdCtd: '15:05/31', outboundEtd: '15:05', connTime: '01:05',
  isIttEligible: true, status: 'VALID', ...over,
} as any);
check('sourceKey compact', actionPlanSourceKey('ek 802', 'EK817', '2026-12-31') === 'EK802|EK817|2026-12-31');
const planCards = buildActionPlanCards([plan()] as any, [], [], NOW, 0);
check('one pending card from plan', planCards.length === 1 && planCards[0].stage === 'pending' && planCards[0].source === 'action-plan');
check('plan card key', planCards[0].key === 'ap:EK802|EK817|2026-12-31');
check('plan card city', planCards[0].city === 'LHR');
check('plan card route A to C', planCards[0].fromArea === 'A' && planCards[0].toArea === 'C');
check('plan card pax short', planCards[0].paxShort === 'Y3');
check('plan card status line', planCards[0].statusLine === 'Awaiting bus' && planCards[0].busNumber === '');
check('plan card dueAt GST', planCards[0].dueAt === '2026-12-31T11:05:00.000Z', planCards[0].dueAt);
// duplicate record: one card
check('duplicate plan records give one card', buildActionPlanCards([plan(), plan({ id: 'p2' })] as any, [], [], NOW, 0).length === 1);
// existing saved trip hides the mirror in any status, including Cancelled (Review Focus 2)
const savedPending = { ...baseTrip, tripId: 'ITT-050', source: 'action-plan' as const, sourceKey: 'EK802|EK817|2026-12-31' };
check('saved trip hides mirror', buildActionPlanCards([plan()] as any, [], [savedPending], NOW, 0).length === 0);
check('cancelled saved trip still hides mirror', buildActionPlanCards([plan()] as any, [], [{ ...savedPending, status: 'Cancelled' as const }], NOW, 0).length === 0);
// filters
check('not ITT eligible excluded', buildActionPlanCards([plan({ isIttEligible: false })] as any, [], [], NOW, 0).length === 0);
check('completed plan excluded', buildActionPlanCards([plan({ lifecycleStatus: 'COMPLETED' })] as any, [], [], NOW, 0).length === 0);
check('Charlie to Alpha included', (() => { const c = buildActionPlanCards([plan({ arrivalBayGate: 'C18/C18', inboundBayGate: 'C18/C18', inboundGate: 'C18', outboundGate: 'A9', outboundBayGate: 'A9/A9' })] as any, [], [], NOW, 0); return c.length === 1 && c[0].fromArea === 'C' && c[0].toArea === 'A'; })());
check('B gate excluded from auto-fill', buildActionPlanCards([plan({ outboundGate: 'B14', outboundBayGate: 'B14/B14' })] as any, [], [], NOW, 0).length === 0);
check('missing departure time means no dueAt', buildActionPlanCards([plan({ std: '', etdCtd: '', outboundEtd: '' })] as any, [], [], NOW, 0)[0]?.dueAt === '');
```

If the enrichment needs specific fields to resolve the arrival area (Alpha from `A09/A9`), adjust the fixture until the route assertions pass; do not weaken the assertions.

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittTransferBoard.test.ts`
Expected: FAIL — `buildActionPlanCards` is not exported.

- [ ] **Step 3: Implement in `src/utils/ittTransferBoard.ts`**

- `buildActionPlanCards`:
  1. `rows = buildIttActionPlanRows(actionPlans, liveFlights, nowMs)`.
  2. For each row: skip when `!row.isIttEligible`, `row.isCompleted`, or `resolveSheetRoute(row.arrivalArea, row.gateArea)` is `''`.
  3. `key = actionPlanSourceKey(row.inboundFlight, row.outboundFlight, row.operationalDateIso)`; skip when `seen.has(key)`; add to `seen`. Skip when `existingTrips.some((t) => t.sourceKey === key)`.
  4. `outboundDate = resolveActionPlanLegDate(row.plan.std || row.plan.etdCtd || row.plan.outboundEtd, row.plan.outboundDateDay, row.plan.date, row.operationalDateIso).isoDate`. When `row.departureTime` matches `/^\d{2}:\d{2}$/` and the date is valid, `dueAt = new Date(\`${outboundDate}T${row.departureTime}:00+04:00\`).toISOString()`; else `''`.
  5. Build the card: `key: 'ap:' + key`, `tripId: ''`, `source: 'action-plan'`, `sourceKey: key`, `city: (row.destination || '—').toUpperCase()`, `inboundGate: row.inboundGate || ''`, `gate: row.outboundGate || ''`, `fromArea`/`toArea` from `resolveSheetRoute` (`'Alpha → Charlie'` → `A`/`C`, else `C`/`A`), `cabins: { firstClass: row.classF, businessClass: row.classJ, premiumEconomy: row.classW, economyClass: row.classY }`, `paxShort: paxShortLabel(cabins)`, `dueAt`, `dueLabel: gstHmFromIso(dueAt) || '—'`, `busNumber: ''`, `stage: 'pending'`, `statusLine: 'Awaiting bus'`, `overdueMinutes: null`, `releaseTimestamp: ''`.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittTransferBoard.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/utils/ittTransferBoard.ts src/tests/ittTransferBoard.test.ts
git commit -m "feat(itt-bus): build Pending Bus cards from Action Plan connections"
```

---

### Task 4: Metrics and client settings gain overdue grace

**Files:**
- Modify: `src/utils/ittBusMetrics.ts`, `src/utils/ittBusSettingsStore.ts`
- Test: `src/tests/ittBusMetrics.test.ts` (extend)

**Interfaces:**
- Produces: `IttBusThresholds` adds `overdueGraceMinutes: number`; `DEFAULT_ITT_BUS_THRESHOLDS.overdueGraceMinutes = 0`; `computeIttBusMetrics` excludes Pending/Assigned trips from all released/arrived/pax/T2 counters.

- [ ] **Step 1: Add failing checks to `src/tests/ittBusMetrics.test.ts`**

```ts
check('default grace 0', DEFAULT_ITT_BUS_THRESHOLDS.overdueGraceMinutes === 0);
const pendingToday: IttBusTrip = { ...inTransit, tripId: 'ITT-040', status: 'Pending', busNumber: '', releaseTimestamp: '' };
const assignedToday: IttBusTrip = { ...inTransit, tripId: 'ITT-041', status: 'Assigned', releaseTimestamp: '', firstClass: 1, businessClass: 0, premiumEconomy: 0, economyClass: 0, passengerCount: 1 };
const mp = computeIttBusMetrics([inTransit, pendingToday, assignedToday], NOW, DEFAULT_ITT_BUS_THRESHOLDS);
check('pending/assigned not active', mp.activeBuses === 1, String(mp.activeBuses));
check('pending/assigned not released today', mp.busesReleasedToday === 1, String(mp.busesReleasedToday));
check('pending/assigned not in pax total', mp.totalPassengersToday === 8, String(mp.totalPassengersToday));
const t2Assigned: IttBusTrip = { ...assignedToday, tripId: 'ITT-042', fromArea: 'C', toArea: 'T2' };
check('assigned T2 not counted', computeIttBusMetrics([t2Assigned], NOW, DEFAULT_ITT_BUS_THRESHOLDS).t2TransfersToday === 0);
```

Also update any existing `IttBusThresholds` literals in this test file that now miss `overdueGraceMinutes` by spreading `DEFAULT_ITT_BUS_THRESHOLDS`.

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittBusMetrics.test.ts`
Expected: FAIL — grace property missing / pending counted as released.

- [ ] **Step 3: Implement**

- `ittBusMetrics.ts`: add `overdueGraceMinutes: number` to `IttBusThresholds` and `0` to `DEFAULT_ITT_BUS_THRESHOLDS`. In `computeIttBusMetrics`, `todayTrips` keeps only statuses `In Transit`, `Arrived`, `Cancelled` whose release date is today (`t.status !== 'Pending' && t.status !== 'Assigned' && t.status !== 'Cancelled'`).
- `ittBusSettingsStore.ts`: in `normalize`, read `overdueGraceMinutes` as an integer 0–240, default `0`; the existing `saveIttBusSettings` body already sends the whole object.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittBusMetrics.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/utils/ittBusMetrics.ts src/utils/ittBusSettingsStore.ts src/tests/ittBusMetrics.test.ts
git commit -m "feat(itt-bus): add overdue grace threshold and keep pre-release trips out of metrics"
```

---

### Task 5: Server settings accept overdue grace

**Files:**
- Modify: `server.ts` (`IttBusControlSettings`, `DEFAULT_ITT_BUS_CONTROL_SETTINGS`, `normalizeIttBusControlSettings`, `PUT /api/itt-bus/settings`)
- Test: `src/tests/ittBusSettingsApi.test.ts` (extend)

**Interfaces:**
- Consumes: existing settings handlers.
- Produces: `control.overdueGraceMinutes` (integer 0–240, default 0), returned by `GET /api/itt-bus/settings`, saved by `PUT`.

- [ ] **Step 1: Add failing checks to `src/tests/ittBusSettingsApi.test.ts`**

```ts
check('default grace 0', gPayload?.settings?.overdueGraceMinutes === 0, JSON.stringify(gPayload));
// after the supervisor PUT with body (60/30/15) without the grace field:
check('missing grace keeps 0', sup.payload?.settings?.overdueGraceMinutes === 0);
const graceOk = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 12 }, 'opSup');
check('supervisor sets grace 12', graceOk.status === 200 && graceOk.payload?.settings?.overdueGraceMinutes === 12, JSON.stringify(graceOk));
const graceHigh = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 241 }, 'opSup');
check('grace 241 400', graceHigh.status === 400 && graceHigh.payload?.code === 'INVALID_THRESHOLD');
const graceBad = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 'x' }, 'opSup');
check('grace text 400', graceBad.status === 400);
const graceZero = await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 0 }, 'opSup');
check('grace 0 allowed', graceZero.status === 200 && graceZero.payload?.settings?.overdueGraceMinutes === 0);
await put(base, { rushWarningMinutes: 60, rushCriticalMinutes: 30, congestionWindowMinutes: 15, overdueGraceMinutes: 12 }, 'opSup');
```

Add to the existing restart check: `persisted?.settings?.overdueGraceMinutes === 12`.

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittBusSettingsApi.test.ts`
Expected: FAIL — grace field missing.

- [ ] **Step 3: Implement in `server.ts`**

- Add `overdueGraceMinutes: 0` to `DEFAULT_ITT_BUS_CONTROL_SETTINGS`; in `normalizeIttBusControlSettings` read it (integer 0–240, else 0) and return it.
- In the `PUT` handler: read `body.overdueGraceMinutes` only when `!== undefined`; when present it must be an integer 0–240 or answer 400 `INVALID_THRESHOLD` with message `'Overdue grace must be 0 to 240 minutes.'`; when absent use the current value. Include it in the saved object.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittBusSettingsApi.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add server.ts src/tests/ittBusSettingsApi.test.ts
git commit -m "feat(itt-bus): add supervisor-set overdue grace to settings"
```

---

### Task 6: Server create and assign endpoints

**Files:**
- Modify: `server.ts` (trip block near `IttBusTripRecord`; add handlers before `POST /api/itt-bus/trips/release`)
- Create: `src/tests/ittTransferApi.test.ts`

**Interfaces:**
- Consumes: `withIttMovementLock`, `savePersistentIttBusMovements`, `getIttBusTripsSnapshot`, `broadcast`, `getFlightNotesOperator`.
- Produces:
  - `POST /api/itt-bus/trips` body `{ source: 'manual' | 'action-plan', sourceKey?, busNumber?, fromArea, toArea, inboundFlight?, outboundFlight?, destination?, gate?, inboundGate?, firstClass?, businessClass?, premiumEconomy?, economyClass?, dueAt?, force?, idempotencyKey }` → 200 `{ success, trip, trips, collectionVersion }`; 400 codes `INVALID_ROUTE`, `SOURCE_KEY_REQUIRED`, `BUS_REQUIRED`; 401; 409 `SOURCE_EXISTS` (`{ existingTrip }`), `BUS_ACTIVE` (`{ activeTrip }`), `IDEMPOTENCY_CONFLICT`.
  - `POST /api/itt-bus/trips/:tripId/assign` body `{ busNumber, force?, recordVersion? }` → 200 `{ success, trip, trips, collectionVersion }`; 400 `BUS_REQUIRED`; 404 `TRIP_NOT_FOUND`; 409 `NOT_PENDING`, `VERSION_CONFLICT`, `BUS_ACTIVE`.
  - `IttBusTripRecord` adds `source?`, `sourceKey?`, `dueAt?`, `inboundGate?`.

- [ ] **Step 1: Write the failing test `src/tests/ittTransferApi.test.ts`**

Copy the helper block (`check`, `sleep`, `startServer`, `stopServer`, `openClient`, `post`) from `src/tests/ittBusTripApi.test.ts`. Use port `3131` and a temp folder `itt-transfer-`. Open `opAlpha` (`AlphaOp`, `Operations Controller`), `opCharlie` (`CharlieOp`, `Operations Controller`) and `opSup` (`SupOp`, `Supervisor`). Checks:

```ts
// manual pending
const c1 = await post(base, '/api/itt-bus/trips', {
  source: 'manual', fromArea: 'A', toArea: 'C', inboundFlight: 'EK 802', outboundFlight: 'AT 247',
  destination: 'CMN', gate: 'C60/D17', inboundGate: 'A9', firstClass: 0, businessClass: 0, premiumEconomy: 0, economyClass: 1,
  dueAt: '2026-12-31T11:05:00.000Z', idempotencyKey: 'c1',
}, 'opAlpha');
check('manual pending 200', c1.status === 200, JSON.stringify(c1.payload));
check('manual pending status', c1.payload?.trip?.status === 'Pending' && c1.payload?.trip?.tripId === 'ITT-001');
check('manual pending source', c1.payload?.trip?.source === 'manual' && c1.payload?.trip?.busNumber === '' && c1.payload?.trip?.releaseTimestamp === '');
check('manual pending fields', c1.payload?.trip?.inboundGate === 'A9' && c1.payload?.trip?.dueAt === '2026-12-31T11:05:00.000Z' && c1.payload?.trip?.passengerCount === 1);
check('no operator 401', (await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'A', toArea: 'C', idempotencyKey: 'c0' })).status === 401);
// assign
const a1 = await post(base, '/api/itt-bus/trips/ITT-001/assign', { busNumber: '118', recordVersion: 1 }, 'opCharlie');
check('assign 200', a1.status === 200 && a1.payload?.trip?.status === 'Assigned' && a1.payload?.trip?.busNumber === '118', JSON.stringify(a1.payload));
check('assign bumps version', a1.payload?.trip?.recordVersion === 2);
check('assign audit', a1.payload?.trip?.auditEvents?.[0]?.action === 'ASSIGNED');
const a1again = await post(base, '/api/itt-bus/trips/ITT-001/assign', { busNumber: '119', recordVersion: 2 }, 'opCharlie');
check('assign non-pending 409', a1again.status === 409 && a1again.payload?.code === 'NOT_PENDING');
check('assign stale version 409', (await post(base, '/api/itt-bus/trips/ITT-001/assign', { busNumber: '119', recordVersion: 1 }, 'opCharlie')).status === 409);
// active bus conflict (Review Focus 4)
const c2 = await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'C', toArea: 'A', inboundFlight: 'EK 1', outboundFlight: 'EK 2', idempotencyKey: 'c2' }, 'opAlpha');
const conflict = await post(base, '/api/itt-bus/trips/ITT-002/assign', { busNumber: '118', recordVersion: 1 }, 'opAlpha');
check('assign active bus 409', conflict.status === 409 && conflict.payload?.code === 'BUS_ACTIVE' && conflict.payload?.activeTrip?.tripId === 'ITT-001', JSON.stringify(conflict.payload));
const forced = await post(base, '/api/itt-bus/trips/ITT-002/assign', { busNumber: '118', recordVersion: 1, force: true }, 'opAlpha');
check('force assign 200', forced.status === 200 && forced.payload?.trip?.status === 'Assigned');
const list1 = (await (await fetch(base + '/api/itt-bus/trips')).json()).trips;
check('force assign made no duplicate', list1.filter((t: any) => t.tripId === 'ITT-002').length === 1);
// action plan assigned directly
const ap = await post(base, '/api/itt-bus/trips', {
  source: 'action-plan', sourceKey: 'EK802|EK817|2026-12-31', busNumber: '200',
  fromArea: 'A', toArea: 'C', inboundFlight: 'EK 802', outboundFlight: 'EK 817', destination: 'LHR', gate: 'C18', inboundGate: 'A9',
  economyClass: 3, dueAt: '2026-12-31T11:05:00.000Z', idempotencyKey: 'ap1',
}, 'opAlpha');
check('action-plan assigned 200', ap.status === 200 && ap.payload?.trip?.status === 'Assigned' && ap.payload?.trip?.source === 'action-plan' && ap.payload?.trip?.sourceKey === 'EK802|EK817|2026-12-31', JSON.stringify(ap.payload));
const apDup = await post(base, '/api/itt-bus/trips', { source: 'action-plan', sourceKey: 'EK802|EK817|2026-12-31', busNumber: '201', fromArea: 'A', toArea: 'C', idempotencyKey: 'ap2' }, 'opAlpha');
check('duplicate sourceKey 409', apDup.status === 409 && apDup.payload?.code === 'SOURCE_EXISTS' && apDup.payload?.existingTrip?.tripId === ap.payload?.trip?.tripId);
check('action-plan needs sourceKey', (await post(base, '/api/itt-bus/trips', { source: 'action-plan', busNumber: '202', fromArea: 'A', toArea: 'C', idempotencyKey: 'ap3' }, 'opAlpha')).status === 400);
check('action-plan needs bus', (await post(base, '/api/itt-bus/trips', { source: 'action-plan', sourceKey: 'K|K2|2026-12-31', fromArea: 'A', toArea: 'C', idempotencyKey: 'ap4' }, 'opAlpha')).status === 400);
check('bad route 400', (await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'A', toArea: 'A', idempotencyKey: 'c9' }, 'opAlpha')).status === 400);
// cancellation of a pending trip (supervisor only)
const c3 = await post(base, '/api/itt-bus/trips', { source: 'manual', fromArea: 'A', toArea: 'C', idempotencyKey: 'c3' }, 'opAlpha');
const cancelOp = await post(base, '/api/itt-bus/trips/' + c3.payload.trip.tripId + '/exception', { code: 'CANCELLED', note: 'No bus needed', recordVersion: 1 }, 'opAlpha');
check('non-supervisor cancel pending 403', cancelOp.status === 403 && cancelOp.payload?.code === 'SUPERVISOR_REQUIRED');
const cancelSup = await post(base, '/api/itt-bus/trips/' + c3.payload.trip.tripId + '/exception', { code: 'CANCELLED', note: 'No bus needed', recordVersion: 1 }, 'opSup');
check('supervisor cancel pending 200', cancelSup.status === 200 && cancelSup.payload?.trip?.status === 'Cancelled', JSON.stringify(cancelSup.payload));
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittTransferApi.test.ts`
Expected: FAIL — 404 on `/api/itt-bus/trips`.

- [ ] **Step 3: Implement in `server.ts`**

1. Extend `IttBusTripRecord`: widen `status` to `'Pending' | 'Assigned' | 'In Transit' | 'Arrived' | 'Cancelled'` and add `source?: 'action-plan' | 'manual'`, `sourceKey?: string`, `dueAt?: string`, `inboundGate?: string`.
2. Add `POST /api/itt-bus/trips` (inside `withIttMovementLock`):
   - operator check; `idempotencyKey` required (400 `{ error: 'Idempotency key is required.' }`).
   - `source` = `'action-plan'` or `'manual'` (default `'manual'`). `source === 'action-plan'`: require non-empty `sourceKey` (400 `SOURCE_KEY_REQUIRED`, `'Action Plan transfers need a source key.'`) and non-empty `busNumber` (400 `BUS_REQUIRED`, `'Bus number is required.'`). Manual: ignore any `sourceKey`.
   - Areas: `['A','C','T2']`, different (400 `INVALID_ROUTE`, same message as release).
   - Normalize fields the same way the release handler does (trim/upper/slice limits; cabin values 0–999; `hasCabins`; `passengerCount` = cabin sum when cabins present). `dueAt`: keep the string when `Number.isFinite(Date.parse(v))`, else `''`. `inboundGate`: upper, slice 20.
   - `status = busNumber ? 'Assigned' : 'Pending'`; `releaseTimestamp: ''`, `releasedBy: ''`, `arrivalTimestamp: ''`, `receivedBy: ''`.
   - Duplicate `sourceKey`: any existing trip with the same `sourceKey` → 409 `{ success: false, code: 'SOURCE_EXISTS', error: 'This Action Plan connection already has a transfer.', existingTrip }`.
   - Active bus: when `busNumber`, any trip with same bus number (case-insensitive) and status `'Assigned'` or `'In Transit'` → 409 `BUS_ACTIVE` with `activeTrip` unless `force`.
   - Idempotency by `idempotencyKey`: same fingerprint → return the existing trip; different fingerprint → 409 `IDEMPOTENCY_CONFLICT`.
   - Create trip with zero-padded `ITT-###` id (same counter code as release), `recordVersion: 1`, `auditEvents`: `[]` for Pending, `[{ id, action: 'ASSIGNED', operator: operator.name, at, fromVersion: 0, toVersion: 1 }]` for Assigned. Use the same save + read-back + broadcast shape as release (broadcast after successful save/read-back; 202 with `unconfirmed: true` when read-back fails).
3. Add `POST /api/itt-bus/trips/:tripId/assign`:
   - operator; `busNumber` trimmed required (400 `BUS_REQUIRED`); trip missing → 404 `TRIP_NOT_FOUND`; status `!== 'Pending'` → 409 `NOT_PENDING`; finite `recordVersion` mismatch → 409 `VERSION_CONFLICT`; active-bus rule excluding this trip (409 `BUS_ACTIVE`); update `busNumber`, `status: 'Assigned'`, `updatedAt`, `recordVersion + 1`, prepend `ASSIGNED` audit event; save, read-back, broadcast, return.
4. In the exception handler change the cancel guard from `trip.status !== 'In Transit'` to `!['Pending', 'Assigned', 'In Transit'].includes(trip.status)` and the message to `'Only a Pending, Assigned or In Transit trip can be cancelled.'`.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittTransferApi.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add server.ts src/tests/ittTransferApi.test.ts
git commit -m "feat(itt-bus): add create and assign endpoints for staged transfers"
```

---

### Task 7: Release an assigned trip by id

**Files:**
- Modify: `server.ts` (`POST /api/itt-bus/trips/release`)
- Test: `src/tests/ittTransferApi.test.ts` (extend)

**Interfaces:**
- Consumes: Task 6 endpoints.
- Produces: `POST /api/itt-bus/trips/release` accepts optional `tripId` and `recordVersion`; errors `TRIP_NOT_FOUND` (404), `NOT_ASSIGNED` (409), `VERSION_CONFLICT` (409), `ALREADY_RELEASED` (409, payload `{ trip }`).

- [ ] **Step 1: Add failing checks to `src/tests/ittTransferApi.test.ts`**

```ts
// release ITT-001 (Assigned, version 2) with its id
const rel = await post(base, '/api/itt-bus/trips/release', {
  tripId: 'ITT-001', recordVersion: 2, busNumber: '118', fromArea: 'A', toArea: 'C',
  inboundFlight: 'EK 802', outboundFlight: 'AT 247', destination: 'CMN', gate: 'C60/D17', inboundGate: 'A9',
  economyClass: 1, idempotencyKey: 'rel1',
}, 'opAlpha');
check('release by id 200', rel.status === 200 && rel.payload?.trip?.tripId === 'ITT-001' && rel.payload?.trip?.status === 'In Transit', JSON.stringify(rel.payload));
check('release keeps count', rel.payload?.trip?.recordVersion === 3 && rel.payload?.trip?.releasedBy === 'AlphaOp' && rel.payload?.trip?.releaseTimestamp !== '');
check('release by id keeps source fields', rel.payload?.trip?.source === 'manual' && rel.payload?.trip?.dueAt === '2026-12-31T11:05:00.000Z' && rel.payload?.trip?.inboundGate === 'A9');
// double release (Review Focus 5)
const relAgain = await post(base, '/api/itt-bus/trips/release', { tripId: 'ITT-001', recordVersion: 3, busNumber: '118', fromArea: 'A', toArea: 'C', idempotencyKey: 'rel2' }, 'opAlpha');
check('second release 409 ALREADY_RELEASED', relAgain.status === 409 && relAgain.payload?.code === 'ALREADY_RELEASED');
check('second release did not add a trip', ((await (await fetch(base + '/api/itt-bus/trips')).json()).trips as any[]).filter((t) => t.tripId === 'ITT-001').length === 1);
// stale version on another assigned trip
const relStale = await post(base, '/api/itt-bus/trips/release', { tripId: 'ITT-002', recordVersion: 1, busNumber: '118', fromArea: 'C', toArea: 'A', idempotencyKey: 'rel3' }, 'opAlpha');
check('release stale version 409', relStale.status === 409 && relStale.payload?.code === 'VERSION_CONFLICT');
check('release unknown trip 404', (await post(base, '/api/itt-bus/trips/release', { tripId: 'ITT-999', recordVersion: 1, busNumber: '9', fromArea: 'A', toArea: 'C', idempotencyKey: 'rel4' }, 'opAlpha')).status === 404);
check('release pending trip 409', (await post(base, '/api/itt-bus/trips/release', { tripId: c3.payload.trip.tripId, recordVersion: 2, busNumber: '9', fromArea: 'A', toArea: 'C', idempotencyKey: 'rel5' }, 'opAlpha')).payload?.code === 'NOT_ASSIGNED');
// release without tripId still creates a new In Transit trip (old behavior)
const direct = await post(base, '/api/itt-bus/trips/release', { busNumber: '300', fromArea: 'A', toArea: 'C', idempotencyKey: 'direct1' }, 'opAlpha');
check('direct release still works', direct.status === 200 && direct.payload?.trip?.status === 'In Transit' && !direct.payload?.trip?.source);
```

(`c3` is the cancelled trip from Task 6's test; its status is Cancelled, so use a fresh pending trip for the `NOT_ASSIGNED` check: create `/api/itt-bus/trips` manual with `idempotencyKey: 'c4'` and release that id.)

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittTransferApi.test.ts`
Expected: FAIL — `tripId` is ignored and release creates a new trip or 409 `BUS_ACTIVE`.

- [ ] **Step 3: Implement in `server.ts` release handler**

- After the idempotency-key check and before creating a trip, when `body.tripId` is non-empty:
  - find the trip (404 `TRIP_NOT_FOUND`); status `'In Transit'` → 409 `ALREADY_RELEASED` `{ trip }`; `'Arrived'`/`'Cancelled'`/`'Pending'` → 409 `NOT_ASSIGNED` `'Release needs an Assigned trip.'`; finite `recordVersion` mismatch → 409 `VERSION_CONFLICT` `{ trip }`.
  - run the same field validation (bus/areas/T2, idempotencyKey required) as the create path.
  - active-bus check: exclude the trip being released from the match.
  - build `updated = { ...trip, ...submittedFields, status: 'In Transit' as const, releaseTimestamp: now, releasedBy: operator.name, updatedAt: now, recordVersion: (trip.recordVersion || 0) + 1, idempotencyKey, idempotencyFingerprint: fingerprint, auditEvents: [RELEASED event, ...(trip.auditEvents || [])] }`.
  - save with rollback, read-back, broadcast, return (same response shape as today).
- Without `tripId`, the handler keeps its current code path.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx tsx src/tests/ittTransferApi.test.ts && npx tsx src/tests/ittBusTripApi.test.ts && npx tsc --noEmit`
Expected: both PASS and exit 0 (old direct release tests stay green).

- [ ] **Step 5: Commit**

```bash
git add server.ts src/tests/ittTransferApi.test.ts
git commit -m "feat(itt-bus): release an assigned transfer by trip id"
```

---

### Task 8: Client store for create, assign and release-by-id

**Files:**
- Modify: `src/utils/ittBusTripStore.ts`
- Create: `src/tests/ittBusTripStore.test.ts`

**Interfaces:**
- Consumes: `IttBusTrip` from `./ittBusTrips`.
- Produces:
  ```ts
  export interface CreateTripInput {
    source: 'manual' | 'action-plan'; sourceKey?: string; busNumber?: string;
    fromArea: string; toArea: string; inboundFlight?: string; outboundFlight?: string;
    destination?: string; gate?: string; inboundGate?: string;
    firstClass?: number; businessClass?: number; premiumEconomy?: number; economyClass?: number;
    dueAt?: string; force?: boolean; idempotencyKey: string;
  }
  export async function createTrip(operatorId: string, input: CreateTripInput): Promise<ReleaseTripResult>;
  export async function assignTrip(operatorId: string, tripId: string, busNumber: string, recordVersion?: number, force?: boolean): Promise<ReleaseTripResult>;
  ```
  - `ReleaseTripInput` adds `tripId?: string; recordVersion?: number`.
  - `ReleaseTripResult` adds `alreadyReleased?: boolean; notAssigned?: boolean; notPending?: boolean; sourceExists?: boolean; existingTrip?: IttBusTrip`.

- [ ] **Step 1: Write the failing test `src/tests/ittBusTripStore.test.ts`**

Mock `globalThis.fetch` and record calls; reset store by calling `IttBusTripStore.applySnapshot([], 0)` (or use unique tripIds). Checks:

```ts
import { createTrip, assignTrip, releaseTrip, IttBusTripStore } from '../utils/ittBusTripStore';
const calls: { url: string; method: string; body: any }[] = [];
let nextStatus = 200; let nextBody: any = {};
(globalThis as any).fetch = async (url: string, init?: any) => {
  calls.push({ url: String(url), method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : null });
  return { ok: nextStatus >= 200 && nextStatus < 300, status: nextStatus, json: async () => nextBody } as any;
};
// createTrip posts to /api/itt-bus/trips with operator header and applies the returned trip
nextStatus = 200; nextBody = { success: true, trip: { tripId: 'ITT-900', status: 'Pending', recordVersion: 1 }, trips: [{ tripId: 'ITT-900', status: 'Pending', recordVersion: 1 }], collectionVersion: 5 };
const cr = await createTrip('op1', { source: 'manual', fromArea: 'A', toArea: 'C', idempotencyKey: 'k1', busNumber: '', dueAt: '2026-12-31T11:05:00.000Z' });
check('createTrip url/method', calls[0].url === '/api/itt-bus/trips' && calls[0].method === 'POST');
check('createTrip body', calls[0].body.source === 'manual' && calls[0].body.idempotencyKey === 'k1');
check('createTrip result', cr.ok && cr.trip?.tripId === 'ITT-900');
check('createTrip applied snapshot', IttBusTripStore.getSnapshot().some((t) => t.tripId === 'ITT-900'));
// source exists
nextStatus = 409; nextBody = { success: false, code: 'SOURCE_EXISTS', error: 'This Action Plan connection already has a transfer.', existingTrip: { tripId: 'ITT-900' } };
const dup = await createTrip('op1', { source: 'action-plan', sourceKey: 'K', busNumber: '5', fromArea: 'A', toArea: 'C', idempotencyKey: 'k2' });
check('source exists mapped', !dup.ok && dup.sourceExists === true && dup.existingTrip?.tripId === 'ITT-900');
// assignTrip
nextStatus = 200; nextBody = { success: true, trip: { tripId: 'ITT-900', status: 'Assigned', recordVersion: 2 }, collectionVersion: 6 };
const as = await assignTrip('op1', 'ITT-900', '118', 1, false);
check('assignTrip url', calls[calls.length - 1].url === '/api/itt-bus/trips/ITT-900/assign' && calls[calls.length - 1].method === 'POST');
check('assignTrip body', calls[calls.length - 1].body.busNumber === '118' && calls[calls.length - 1].body.recordVersion === 1);
check('assignTrip result', as.ok && as.trip?.status === 'Assigned');
// releaseTrip with tripId
nextStatus = 200; nextBody = { success: true, trip: { tripId: 'ITT-900', status: 'In Transit', recordVersion: 3 }, collectionVersion: 7 };
const rl = await releaseTrip('op1', { busNumber: '118', fromArea: 'A', toArea: 'C', idempotencyKey: 'k3', tripId: 'ITT-900', recordVersion: 2 });
check('release body has tripId', calls[calls.length - 1].url === '/api/itt-bus/trips/release' && calls[calls.length - 1].body.tripId === 'ITT-900' && calls[calls.length - 1].body.recordVersion === 2);
check('release result', rl.ok && rl.trip?.status === 'In Transit');
// already released / not pending
nextStatus = 409; nextBody = { success: false, code: 'ALREADY_RELEASED', error: 'Trip is already released.' };
const again = await releaseTrip('op1', { busNumber: '118', fromArea: 'A', toArea: 'C', idempotencyKey: 'k4', tripId: 'ITT-900' });
check('already released mapped', !again.ok && again.alreadyReleased === true && !again.conflict);
nextStatus = 409; nextBody = { success: false, code: 'NOT_PENDING', error: 'Trip is not Pending.' };
const np = await assignTrip('op1', 'ITT-900', '119');
check('not pending mapped', !np.ok && np.notPending === true);
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittBusTripStore.test.ts`
Expected: FAIL — `createTrip` is not exported.

- [ ] **Step 3: Implement in `src/utils/ittBusTripStore.ts`**

- Extend the interfaces as above.
- `releaseTrip`: include `tripId` and `recordVersion` in the body only when defined; map 409 codes before the generic conflict branch: `BUS_ACTIVE` → `busActive`, `ALREADY_RELEASED` → `{ ok:false, alreadyReleased:true, trip: payload.trip, error }`, `NOT_ASSIGNED` → `{ ok:false, notAssigned:true, error }`, `VERSION_CONFLICT` → existing conflict path (`refreshFromServer` + `conflict: true`).
- `createTrip`: POST `/api/itt-bus/trips` with `x-operator-id` and `Content-Type`; 409 `BUS_ACTIVE` → busActive/activeTrip; 409 `SOURCE_EXISTS` → sourceExists/existingTrip; 409 `IDEMPOTENCY_CONFLICT` → conflict; 202 → ok + unconfirmed + applyUpdate; non-ok → error; ok → applySnapshot/applyUpdate and return.
- `assignTrip`: POST `/api/itt-bus/trips/${encodeURIComponent(tripId)}/assign` with `{ busNumber, recordVersion, force }`; same 409 mapping (`BUS_ACTIVE`, `NOT_PENDING`, `VERSION_CONFLICT` conflict with refresh); 200 applies the snapshot and returns.
- Network errors return `ok:false` with a plain message (same style as today).

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittBusTripStore.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/utils/ittBusTripStore.ts src/tests/ittBusTripStore.test.ts
git commit -m "feat(itt-bus): client store calls for create, assign and staged release"
```

---

### Task 9: Page store — Board, History, Routes

**Files:**
- Modify: `src/utils/ittBusPageStore.ts`
- Test: `src/tests/ittBusPageStore.test.ts`

**Interfaces:**
- Produces: `export type IttBusPage = 'operations' | 'history' | 'routes'`; `ITT_BUS_PAGES` labels `Board`, `History`, `Routes`; `requestIttBusPage(page: IttBusPage | 'dispatch')` maps `'dispatch'` to `'operations'`.

- [ ] **Step 1: Update `src/tests/ittBusPageStore.test.ts` first**

Replace the page-order checks with:

```ts
check('page order is operations, history, routes', ITT_BUS_PAGES.map((p) => p.id).join(',') === 'operations,history,routes');
check('page labels are Board, History, Routes', ITT_BUS_PAGES.map((p) => p.label).join(',') === 'Board,History,Routes');
requestIttBusPage('dispatch');
check('dispatch request maps to board', peekIttBusPageRequest()?.page === 'operations');
takeIttBusPageRequest();
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittBusPageStore.test.ts`
Expected: FAIL — old page list.

- [ ] **Step 3: Implement in `src/utils/ittBusPageStore.ts`**

- Change the type, remove the `dispatch` entry, rename `operations` label to `Board`, keep ids `operations`, `history`, `routes`.
- Widen `requestIttBusPage(page: IttBusPage | 'dispatch')` and set `pending = { page: page === 'dispatch' ? 'operations' : page, seq: ++seq }`.
- Keep `peek`, `take`, `subscribe`, `useIttBusPageRequest` unchanged.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittBusPageStore.test.ts && npx tsc --noEmit`
Expected: PASS (some callers that pass `'dispatch'` still type-check because the parameter accepts it).

- [ ] **Step 5: Commit**

```bash
git add src/utils/ittBusPageStore.ts src/tests/ittBusPageStore.test.ts
git commit -m "feat(itt-bus): board, history and routes pages"
```

---

### Task 10: Notebook rail

**Files:**
- Create: `src/components/ittbus/IttDeskNotebookRail.tsx`
- Create: `src/tests/ittDeskBoardUi.test.ts`

**Interfaces:**
- Consumes: `loadNotebookStorage`, `saveNotebookStorage`, `getCurrentGstStamp`, `insertTextAtRange`, `NotebookTextStorage` from `../../services/notebookTextService`.
- Produces: default export `IttDeskNotebookRail()` (no props) used by the board.

- [ ] **Step 1: Write the failing source test `src/tests/ittDeskBoardUi.test.ts`**

```ts
import fs from 'node:fs';
import path from 'node:path';
let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail = '') { if (ok) { passed++; console.log('  PASS  ' + name); } else { failed++; console.error('  FAIL  ' + name + (detail ? ' -> ' + detail : '')); } }
const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8');
const rail = read('src/components/ittbus/IttDeskNotebookRail.tsx');
check('rail reads notebook storage', rail.includes('loadNotebookStorage') && rail.includes('saveNotebookStorage'));
check('rail has GST stamp button', rail.includes('+GST Stamp') && rail.includes('getCurrentGstStamp') && rail.includes('insertTextAtRange'));
check('rail footer text', rail.includes('UTF-8 · Auto-ready'));
check('rail empty state', rail.includes('No notes'));
check('rail uses theme tokens only', !/(bg-white|text-slate|bg-slate|border-slate|bg-yellow-)/.test(rail));
check('rail is styled as amber sticky', rail.includes('amber'));
console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittDeskBoardUi.test.ts`
Expected: FAIL — file not found.

- [ ] **Step 3: Implement `src/components/ittbus/IttDeskNotebookRail.tsx`**

- Load state once with `loadNotebookStorage()`; keep `storage` in state. Selected note = `storage.activeNoteId` note, else first note.
- Header row: `Notebook.text` + `/note-<filename>.txt` (strip `.txt` from filename, prefix `/note-`), a small `<select>` with the note filenames to switch notes (sets `activeNoteId` and saves).
- Textarea (no `select-none`, text stays selectable) with the active note content; `onChange` updates that note's `content` + `updatedAt` and calls `saveNotebookStorage` (auto-save).
- Keep a ref to the textarea; `+GST Stamp` calls `insertTextAtRange(content, selectionStart, selectionEnd, getCurrentGstStamp() + ' ')`, saves, and sets the caret to the returned cursor.
- Footer: left `+GST Stamp` button, right `UTF-8 · Auto-ready`.
- Empty state (no notes): text `No notes` and a button `Open Notebook` that calls `openTool?` — the rail has no props, so render a plain `<button type="button">Open Notebook</button>` that dispatches `window.dispatchEvent(new CustomEvent('dxb:open-notebook'))`; no other window logic.
- Style: outer `flex flex-col h-full min-h-0 rounded-lg border border-amber-500/40 bg-amber-500/10`, header text `text-[var(--theme-text)]`, secondary text `text-[var(--theme-text-secondary)]`; never hard-coded light/dark slate colors.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittDeskBoardUi.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/components/ittbus/IttDeskNotebookRail.tsx src/tests/ittDeskBoardUi.test.ts
git commit -m "feat(itt-bus): pinned Notebook.text rail"
```

---

### Task 11: Assign Bus and Add/Release Transfer dialogs

**Files:**
- Create: `src/components/ittbus/IttDeskAssignBusDialog.tsx`, `src/components/ittbus/IttDeskTransferDialog.tsx`
- Test: `src/tests/ittDeskBoardUi.test.ts` (extend)

**Interfaces:**
- Consumes: `IttTransferCard` from `../../utils/ittTransferBoard`; `createTrip`, `assignTrip`, `releaseTrip` from `../../utils/ittBusTripStore`; `IttFlightDetailCard`; `useGlobalLiveFlights`; `formatFlightNumber`; `findIttBusFlight`, `ittFlightDestination`, `ittFlightGate`, `isFlydubaiFlight` from `../../utils/ittBusFlightLookup`; `activeTripsForBus` from `../../utils/ittBusTrips`; `useIttBusTrips`; `useActiveUserId`.
- Produces:
  - `IttDeskAssignBusDialog({ card, onClose, onDone })`: props `card: IttTransferCard`, `onClose: () => void`, `onDone: (message: string) => void`.
  - `IttDeskTransferDialog({ mode, initial, onClose, onDone })`: `mode: 'add' | 'release'`, `initial?: IttBusTrip` (required for release), same callbacks. Field labels stay: `Bus Number`, `From`, `To`, `Inbound (Arrival)`, `Outbound (Departure)`, `Dest / Gate`, `F`, `J`, `W`, `Y`, `Total PAX`, `Release Bus`; add mode button text `Add Transfer`.

- [ ] **Step 1: Add failing checks to `src/tests/ittDeskBoardUi.test.ts`**

```ts
const assign = read('src/components/ittbus/IttDeskAssignBusDialog.tsx');
check('assign dialog labels', assign.includes('Assign Bus') && assign.includes('Bus Number'));
check('assign dialog uses store', assign.includes('assignTrip') && assign.includes('createTrip'));
check('assign dialog handles active bus', assign.includes('Confirm override release') && assign.includes('Bus already has an active movement'));
check('assign dialog gap message', assign.includes('This Action Plan connection is no longer on the plan.'));
check('assign dialog theme only', !/(bg-white|bg-slate|text-slate)/.test(assign));
const transfer = read('src/components/ittbus/IttDeskTransferDialog.tsx');
check('transfer dialog keeps dispatch fields', ['Bus Number', 'Inbound (Arrival)', 'Outbound (Departure)', 'Dest / Gate', 'Total PAX', 'Release Bus', 'Add Transfer'].every((s) => transfer.includes(s)));
check('transfer dialog keeps draft key', transfer.includes('itt_bus_dispatch_draft_v1'));
check('transfer dialog keeps T2 flow', transfer.includes('T2 Transfer Verification') && transfer.includes('FLIGHT DETAILS REQUIRE VERIFICATION') && transfer.includes('T2_CHECKS'));
check('transfer dialog uses release with tripId', transfer.includes('releaseTrip') && transfer.includes('tripId'));
check('transfer dialog uses createTrip', transfer.includes('createTrip'));
check('transfer dialog has no dispatch title', !transfer.includes('ITT BUS OPERATIONS — DISPATCH'));
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx tsx src/tests/ittDeskBoardUi.test.ts`
Expected: FAIL — files not found.

- [ ] **Step 3: Implement**

`IttDeskAssignBusDialog.tsx`:
- Fixed overlay dialog (`fixed inset-0 bg-black/40 … z-[1000]`), card panel with `bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg p-4 w-full max-w-[440px]`.
- Shows the card summary: city, `inbound+outbound` compact, gates line, due label, PAX.
- Bus Number input (autofocus), error line, buttons `Assign Bus` and `Cancel`.
- On confirm: `busNumber` trimmed empty → `Bus number is required.`; `activeTripsForBus(trips, busNumber)[0]` → show the active trip text and `Confirm override release` (calls again with `force: true`).
- Action Plan card (`card.source === 'action-plan'`): `createTrip(operatorId, { source: 'action-plan', sourceKey: card.sourceKey, busNumber, fromArea: card.fromArea, toArea: card.toArea, inboundFlight: card.inboundFlight, outboundFlight: card.outboundFlight, destination: card.city === '—' ? '' : card.city, gate: card.gate, inboundGate: card.inboundGate, firstClass: card.cabins?.firstClass ?? 0, businessClass: card.cabins?.businessClass ?? 0, premiumEconomy: card.cabins?.premiumEconomy ?? 0, economyClass: card.cabins?.economyClass ?? 0, dueAt: card.dueAt, force, idempotencyKey })`. On `sourceExists` show `This Action Plan connection is no longer on the plan.` and save nothing. On `busActive` show the override prompt with `res.activeTrip`.
- Manual Pending card: `assignTrip(operatorId, card.tripId, busNumber, card.recordVersion, force)` with the same conflict handling.
- `genKey` same pattern as today (`rk-${Date.now()}-${random}`). On success call `onDone('Released …')`-style message: `Bus ${busNumber} assigned to ${city}.` and close.

`IttDeskTransferDialog.tsx`:
- Holds the old Dispatch page fields, draft memory (`loadDispatchDraft` / `DISPATCH_DRAFT_KEY` same JSON shape), flight option datalists, auto dest/gate fill refs, `cabinNum`, T2 checks (`T2_CHECKS`, `EMPTY_T2_CHECKS`) and T2 guard logic — move these from `IttBusDispatchPanel.tsx` unchanged.
- `mode === 'add'`: title `Add Transfer`; button `Add Transfer`. On click: validate bus number not required; route areas differ; `createTrip(operatorId, { source: 'manual', fromArea, toArea, inboundFlight, outboundFlight, destination, gate, inboundGate, firstClass…, dueAt: buildDueAt(dueDateGst, dueTimeGst), idempotencyKey })`. `dueDateGst` defaults to today GST (`new Date(Date.now() + 4*3600*1000).toISOString().slice(0,10)`); `buildDueAt(date, 'HH:mm')` returns `new Date(\`${date}T${time}:00+04:00\`).toISOString()`, or `''` when the time is empty/invalid. After success clear bus number and cabins, keep route/flights/destination/gate, show `Transfer added as ${tripId}.`.
- `mode === 'release'`: prefilled from `initial` (bus number, areas, flights, destination, gate, cabins); `dueAt` shown read-only (`Due ${gstHmFromIso(dueAt)} GST`); T2 block and guard as in the old Dispatch page; on click `releaseTrip(operatorId, { tripId: initial.tripId, recordVersion: initial.recordVersion, busNumber, fromArea, toArea, inboundFlight, outboundFlight, destination, gate, firstClass…, passengerCount: totalPax, t2Verified: isT2Route ? true : undefined, idempotencyKey })` (only include `t2Verified` when T2, same as today). Errors shown inline: `busActive` → override prompt; `alreadyReleased` → `This transfer was already released.`; `notAssigned` → `This transfer is not ready for release.`; conflict → `Trip changed. Reload and try again.`
- No `data-design-id` attributes on dialogs. Theme tokens only.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx tsx src/tests/ittDeskBoardUi.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0 (the new files compile; nothing imports them yet).

- [ ] **Step 5: Commit**

```bash
git add src/components/ittbus/IttDeskAssignBusDialog.tsx src/components/ittbus/IttDeskTransferDialog.tsx src/tests/ittDeskBoardUi.test.ts
git commit -m "feat(itt-bus): assign bus and add/release transfer dialogs"
```

---

### Task 12: Trip detail dialog, status chip, and removing the Dispatch page

**Files:**
- Create: `src/components/ittbus/IttDeskTripDetailDialog.tsx`
- Modify: `src/components/ittbus/IttBusStatusChip.tsx`, `src/components/ittbus/IttBusScreen.tsx`, `src/components/ittbus/IttBusMovementHistoryPanel.tsx`, `src/components/ittbus/IttBusRouteSchedule.tsx`
- Delete: `src/components/ittbus/IttBusDispatchPanel.tsx`
- Test: `src/tests/ittDeskBoardUi.test.ts`, `src/tests/ittBusWindows.test.ts` (update the dispatch and tab checks now)

**Interfaces:**
- Produces: `IttDeskTripDetailDialog({ trip, onClose, onArrive, onRefresh })`; `IttBusScreen` mounts three pages (operations board, history, routes) and no Dispatch panel.

- [ ] **Step 1: Extend failing checks**

In `src/tests/ittDeskBoardUi.test.ts`:

```ts
const detail = read('src/components/ittbus/IttDeskTripDetailDialog.tsx');
check('detail keeps actions', ['Confirm Handover', 'Record Exception', 'Copy Teams Update', 'Copy Alpha Update', 'Copy Echo Update', 'Copy T2 Update', 'Confirm Arrival for Selected Trip'].every((s) => detail.includes(s)));
check('detail keeps exceptions list', detail.includes('EXCEPTION_OPTIONS') && detail.includes('Exception recorded.'));
check('detail shows flight cards', detail.includes('IttFlightDetailCard'));
const chip = read('src/components/ittbus/IttBusStatusChip.tsx');
check('chip has Pending and Assigned', chip.includes("'Pending'") && chip.includes("'Assigned'"));
check('dispatch panel is gone', !fs.existsSync(path.resolve(process.cwd(), 'src/components/ittbus/IttBusDispatchPanel.tsx')));
const screen = read('src/components/ittbus/IttBusScreen.tsx');
check('screen has no dispatch panel', !screen.includes('IttBusDispatchPanel'));
check('screen has three tabpanels', (screen.match(/role="tabpanel"/g) || []).length === 3);
check('routes page opens board', read('src/components/ittbus/IttBusRouteSchedule.tsx').includes('Open Board'));
check('history page opens board', read('src/components/ittbus/IttBusMovementHistoryPanel.tsx').includes('Open Board'));
```

In `src/tests/ittBusWindows.test.ts`: delete `const dispatch = read(...)`, every `dispatch` check, and the `shell renders the dispatch page` check; change `shell has four tabpanels` to three; change the tabs check to `Board`, `History`, `Routes`; change the route/history `Open Dispatch` checks to `Open Board`. Keep the rest.

- [ ] **Step 2: Run both tests to see them fail**

Run: `npx tsx src/tests/ittDeskBoardUi.test.ts; npx tsx src/tests/ittBusWindows.test.ts`
Expected: FAIL on the new checks and on the old dispatch/tab checks.

- [ ] **Step 3: Implement**

- `IttDeskTripDetailDialog.tsx`: move the selected-trip panel markup and logic out of `IttBusOperationsScreen.tsx` (currently lines with `selectedTrip` details): header (tripId + `IttBusStatusChip`), `Bus … · route`, Inbound/Outbound, Dest/Gate, Released, Arrival, Passengers with cabins, Released By, Received/Escorted/Note for arrived, Handover line and `Confirm Handover` button, exceptions list, `Record Exception` form (`EXCEPTION_OPTIONS` unchanged), error/message lines, `Confirm Arrival for Selected Trip` button when `status === 'In Transit'` (also allow when `'Assigned'`? No — release first), Teams copy buttons and copy-failed textarea, flight detail cards (`IttFlightDetailCard` compact). It receives `trip` and calls `confirmHandover`, `addTripException` (existing calls, same messages) and `onArrive(trip)` to ask the board to open the arrival dialog. It does not close itself on success.
- `IttBusStatusChip.tsx`: `Pending` → neutral theme tokens; `Assigned` → blue (`bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30`); `In Transit` → existing amber; `Arrived` / `Cancelled` unchanged.
- `IttBusScreen.tsx`: remove the dispatch tabpanel and the `IttBusDispatchPanel` import; keep operations/history/routes panels with the same ids and `hidden` logic.
- `IttBusRouteSchedule.tsx`: replace the `Open Dispatch` button with `Open Board` (`requestIttBusPage('operations'); onOpenPage?.('operations')`) and keep `Open Live Board` unchanged (or drop the duplicate); `IttBusMovementHistoryPanel.tsx`: replace the `Open Dispatch` button with `Open Board` → `onOpenPage?.('operations')`; keep `Open Live Board` and `Copy Shift Handover`.
- Delete `src/components/ittbus/IttBusDispatchPanel.tsx`.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx tsx src/tests/ittDeskBoardUi.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npx tsc --noEmit`
Expected: both PASS and exit 0. (`IttBusOperationsScreen.tsx` still renders the old page and still compiles; its checks in `ittBusWindows.test.ts` are updated in Task 13.)

- [ ] **Step 5: Commit**

```bash
git add src/components/ittbus/IttDeskTripDetailDialog.tsx src/components/ittbus/IttBusStatusChip.tsx src/components/ittbus/IttBusScreen.tsx src/components/ittbus/IttBusMovementHistoryPanel.tsx src/components/ittbus/IttBusRouteSchedule.tsx src/tests/ittDeskBoardUi.test.ts src/tests/ittBusWindows.test.ts
git rm src/components/ittbus/IttBusDispatchPanel.tsx
git commit -m "feat(itt-bus): trip detail dialog, new status chips, remove dispatch page"
```

---

### Task 13: Board page, shell header and live-tools strip

**Files:**
- Create: `src/components/ittbus/IttDeskTransferCard.tsx`
- Rewrite: `src/components/ittbus/IttBusOperationsScreen.tsx`
- Modify: `src/components/ittbus/IttBusScreen.tsx`, `src/components/ittbus/IttBusRushMonitor.tsx`, `src/utils/ittBusMetrics.ts` (only if a test below needs a type change)
- Test: `src/tests/ittDeskBoardUi.test.ts`, `src/tests/ittBusWindows.test.ts`, `src/tests/ittBusMetrics.test.ts`

**Interfaces:**
- Consumes: `ITT_BOARD_COLUMNS`, `buildActionPlanCards`, `buildTripCards`, `mergeBoardColumns`, `filterBoardCards` from `../../utils/ittTransferBoard`; `ECCOperationsService` (subscribe + getActionPlans); `useGlobalLiveFlights`; `useIttBusTrips`; `useIttBusSettings`; `computeIttBusMetrics`; `IttDeskTransferCard`; dialogs from Tasks 10–12; `IttBusLiveCountdown`, `IttBusRushMonitor`, `IttBusCongestionMonitor`.
- Produces: `IttDeskTransferCard({ card, onAction })`; `IttBusOperationsScreen({ onOpenPage })` renders the board.

- [ ] **Step 1: Add failing checks**

In `src/tests/ittDeskBoardUi.test.ts`:

```ts
const board = read('src/components/ittbus/IttBusOperationsScreen.tsx');
const card = read('src/components/ittbus/IttDeskTransferCard.tsx');
check('board uses pure module', ['ITT_BOARD_COLUMNS', 'buildActionPlanCards', 'buildTripCards', 'mergeBoardColumns', 'filterBoardCards'].every((s) => board.includes(s)));
check('board subscribes to Action Plan', board.includes('ECCOperationsService.subscribe'));
check('board title block', board.includes('T-Desk Dispatch Board') && board.includes('ITT BUS FLOW') && board.includes('Stage-based transfer board + Pinned Notebook.text sticky rail'));
check('board header controls', board.includes('Filter city, flight, bus...') && board.includes('+ Add Transfer'));
check('board has GST clock', board.includes('GST'));
check('board uses dialogs', ['IttDeskAssignBusDialog', 'IttDeskTransferDialog', 'IttDeskTripDetailDialog', 'IttDeskNotebookRail'].every((s) => board.includes(s)));
check('board keeps arrival dialog texts', board.includes('Confirm Bus Arrival') && board.includes('Confirm Arrival') && board.includes('Arrived'));
check('board has live strip', board.includes('itt_bus_live_tools_open') && board.includes('Live tools') && board.includes('IttBusRushMonitor') && board.includes('IttBusCongestionMonitor') && board.includes('IttBusLiveCountdown'));
check('board no longer has old title', !board.includes('ITT BUS OPERATIONS — LIVE BOARD'));
check('board uses theme tokens only', !/(bg-white|bg-slate|text-slate|border-slate)/.test(board) && !/(bg-white|bg-slate|text-slate|border-slate)/.test(card));
check('card shows the mockup texts', card.includes('Assign Bus') && card.includes('Next →') && card.includes('Bus '));
check('card has no select-none', !card.includes('select-none'));
check('card clickable + action stopPropagation', card.includes('stopPropagation'));
const rushM = read('src/components/ittbus/IttBusRushMonitor.tsx');
check('rush monitor edits overdue grace', rushM.includes('Overdue grace') && rushM.includes('overdueGraceMinutes'));
```

In `src/tests/ittBusWindows.test.ts`: replace the old board checks (`board keeps the board title`, `operations opens dispatch`, `operations keeps Open Dispatch button`) with checks that the board keeps `Open History`, has `data-design-id="itt-bus"`, and does not contain `onOpenPage?.('dispatch')`.

Add to `src/tests/ittBusMetrics.test.ts`:

```ts
const withGrace = { ...DEFAULT_ITT_BUS_THRESHOLDS, overdueGraceMinutes: 12 };
check('grace field is part of thresholds', withGrace.overdueGraceMinutes === 12);
check('thresholds stay pure data', computeIttBusMetrics([], NOW, withGrace).activeBuses === 0);
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx tsx src/tests/ittDeskBoardUi.test.ts; npx tsx src/tests/ittBusWindows.test.ts`
Expected: FAIL on the new board/card/rush checks.

- [ ] **Step 3: Implement**

`IttDeskTransferCard.tsx`:
- Props `{ card: IttTransferCard; onOpen: (card) => void; onNext: (card) => void; onAssign: (card) => void }`.
- Outer `div role="button" tabIndex={0}` or a `<button type="button">`-free div with `onClick={() => onOpen(card)}` and `onKeyDown` Enter/Space; classes `border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-2.5 cursor-pointer` plus `border-rose-500/40` when `card.stage === 'overdue'`; selected/hover use `hover:bg-[var(--theme-hover)]`.
- Row 1: city `text-base font-bold`; chip: Pending → `<button type="button" onClick={(e) => { e.stopPropagation(); onAssign(card); }} className="... bg-blue-500/15 text-blue-700 dark:text-blue-300 ...">Assign Bus</button>`; else `<span …>Bus {card.busNumber}</span>`.
- Row 2: `compactFlights(card.inboundFlight, card.outboundFlight)` in `text-[11px] font-medium tabular-nums`.
- Row 3: `{card.inboundGate ? card.inboundGate + ' → ' : ''}{card.gate || '—'}` left, `card.dueLabel` right (`whitespace-nowrap`).
- Row 4: `{card.paxShort} · {card.statusLine}` left (`text-[11px] text-[var(--theme-text-secondary)]`, overdue part in `text-rose-700 dark:text-rose-300`), and `<button type="button" onClick={(e) => { e.stopPropagation(); onNext(card); }}>Next →</button>` right.
- Use `text-[var(--theme-text)]` and tokens everywhere; long values `break-words min-w-0`.

`IttBusOperationsScreen.tsx` (board page, `onOpenPage` prop kept):
- `data-design-id="itt-bus"` root as today, `h-full flex flex-col gap-2 p-2 text-xs overflow-hidden xl:overflow-hidden`; below `xl` allow vertical page scroll (`overflow-y-auto xl:overflow-hidden`).
- State: `query`, `actionPlans` (from `ECCOperationsService.getActionPlans()` refreshed with `ECCOperationsService.subscribe` in `useEffect`), `nowMs` tick every 1s (header clock and overdue), `selectedTripId`, `detailTripId`, `assignCard`, `addOpen`, `releaseTrip`, `arriveTarget` + arrival fields, `draft` message banner.
- Derived per render: `trips = useIttBusTrips()`, `settings` from `useIttBusSettings()`, `todayGst = new Date(nowMs + 4*3600*1000).toISOString().slice(0,10)`, `actionPlanCards = buildActionPlanCards(actionPlans, liveFlights, trips, nowMs, settings.overdueGraceMinutes)`, `tripCards = buildTripCards(trips, liveFlights, nowMs, settings.overdueGraceMinutes, todayGst)`, `columns = mergeBoardColumns(actionPlanCards, tripCards)`, `visible = filterBoardCards(allCards, query)` then regroup visible cards per column (keep column order; use `mergeBoardColumns(filterBoardCards(actionPlanCards, query), filterBoardCards(tripCards, query))`).
- Header: purple square icon (`bg-violet-600` or similar with white glyph, theme-safe), title `T-Desk Dispatch Board`, badge `ITT BUS FLOW`, subtitle; right side (wrap on small): search input `aria-label="Filter city, flight, bus"` placeholder `Filter city, flight, bus...`, GST clock chip `HH:mm:ss GST` (from `nowMs`), `+ Add Transfer` blue button.
- Summary strip (`computeIttBusMetrics(trips, new Date(nowMs).toISOString(), settings, rushCount)`): one line `Active <n> · Released <n> · Arrived <n> · PAX <n> · Rush <n or —> · T2 <n or —>` (labels in `title` attributes with the old note texts), plus a `Live tools` toggle button (`aria-expanded`) that shows/hides a `<section>` with `IttBusLiveCountdown`, `IttBusRushMonitor` (passes same props as today, and `onSaveSettings` extended), `IttBusCongestionMonitor`. Open state saved in `localStorage` key `itt_bus_live_tools_open` (`'1'` / `'0'`, default closed).
- Board area: `grid grid-cols-1 gap-2 xl:grid-cols-[minmax(0,1fr)_280px] min-h-0 flex-1`.
  - Columns container: `grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2 min-h-0`; each column is a `<section aria-label={label}>` with header (label + count pill with the color classes), a `flex-1 min-h-0 overflow-y-auto flex flex-col gap-2` list of `IttDeskTransferCard`s, and `No transfers` when empty. Counts use the visible filtered cards.
  - Notebook rail column: `<div className="hidden xl:flex min-h-0"><IttDeskNotebookRail /></div>`, and below `xl` a collapsible `<details>`-like block with the rail (default closed; state key `itt_bus_notebook_open`).
- Dialogs:
  - `assignCard` → `IttDeskAssignBusDialog`.
  - `addOpen` → `IttDeskTransferDialog mode="add"`.
  - `releaseTrip` → `IttDeskTransferDialog mode="release" initial={releaseTrip}`.
  - `detailTripId` → `IttDeskTripDetailDialog trip={trip}` with `onArrive` opening the arrival dialog for that trip.
  - `Next →` mapping: Pending → `setAssignCard(card)`; Assigned → find the trip (manual or action-plan card: the Action Plan Pending card becomes a trip only after assign, so an Assigned card always has `tripId` and exists in `trips`; if not found ignore) → `setReleaseTrip(trip)`; In Transit / Overdue → `openArriveDialog(trip)`; Closed → `setDetailTripId(card.tripId)`.
  - Card click → `setDetailTripId(card.tripId)` for trip cards; for Pending Action Plan cards, click opens the Assign dialog (there is no trip yet).
  - Arrival dialog: move the existing `Confirm Bus Arrival` dialog JSX from the old file (same labels, `openArriveDialog`, `confirmArrive`, arrival defaults key `itt_bus_arrival_defaults_v1`, errors, `Confirm Arrival` button, `Saving…`, `Cancel`).
  - Top message banner for `onDone` messages (e.g. `Transfer added as ITT-005.`, `Bus 118 assigned to CMN.`, `Released ITT-001.`), emerald style; auto-hide after 4 seconds.
- Remove the old table, mobile cards, selected-trip side panel, metric cards, and dispatch buttons. Keep `Open History` button in the header area (`onOpenPage?.('history')`).
- `IttBusRushMonitor.tsx`: add a fourth input `Overdue grace (min)` (`aria-label="Overdue grace minutes"`, `min={0} max={240} step={1}`, local `graceStr` state synced from `thresholds.overdueGraceMinutes`), validate integer 0–240 with error `'Overdue grace must be a whole number from 0 to 240 minutes.'`, include `overdueGraceMinutes` in the `next` object passed to `saveIttBusSettings`.

- [ ] **Step 4: Run checks**

Run: `npx tsx src/tests/ittDeskBoardUi.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npx tsx src/tests/ittBusMetrics.test.ts && npx tsc --noEmit && npm run build`
Expected: all PASS, tsc exit 0, build exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/components/ittbus/IttDeskTransferCard.tsx src/components/ittbus/IttBusOperationsScreen.tsx src/components/ittbus/IttBusRushMonitor.tsx src/tests/ittDeskBoardUi.test.ts src/tests/ittBusWindows.test.ts src/tests/ittBusMetrics.test.ts
git commit -m "feat(itt-bus): T-Desk Dispatch Board page"
```

---

### Task 14: Full test pass, theme check, runtime verification

**Files:**
- No product files unless a check fails.
- Test: run existing suites; runtime script kept out of the repo (temp folder).

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Run all ITT tests and the theme check**

```bash
cd P3-DXB-OPS-27DEC
npx tsx src/tests/ittBusTrips.test.ts && npx tsx src/tests/ittTransferBoard.test.ts && npx tsx src/tests/ittBusMetrics.test.ts && npx tsx src/tests/ittBusTripStore.test.ts && npx tsx src/tests/ittBusPageStore.test.ts && npx tsx src/tests/ittDeskBoardUi.test.ts && npx tsx src/tests/ittBusWindows.test.ts && npx tsx src/tests/ittBusTripApi.test.ts && npx tsx src/tests/ittTransferApi.test.ts && npx tsx src/tests/ittBusSettingsApi.test.ts && npx tsx src/tests/ittBusRoutes.test.ts && npx tsx src/tests/ittBusRoutesApi.test.ts && npx tsx src/tests/ittBusTeamsMessage.test.ts && npx tsx src/tests/ittBusExcelBridge.test.ts && npx tsx src/tests/ittBusSheetRows.test.ts && npx tsx src/tests/ittBusMovementApi.test.ts && npx tsx src/tests/ittConverter.test.ts
npm run test:compliance
npx tsc --noEmit && npm run build
```

Expected: every script exits 0; `test:compliance` 8/8. Fix any failure before going on.

- [ ] **Step 2: Runtime verification on an isolated server**

Use a temp data folder and a free port (for example `3140`), never port 3000 and never the real `src/data` files:

```bash
TMPD=$(mktemp -d)
mkdir -p "$TMPD/data"
cp src/data/itt-bus-routes.seed.json "$TMPD/data/itt-bus-routes.seed.json"
printf '%s' '{"trips":[],"tripCounter":0,"movements":[],"audit":[],"tripsSnapshotVersion":0,"snapshotVersion":0,"control":{"rushWarningMinutes":null,"rushCriticalMinutes":null,"congestionWindowMinutes":20,"overdueGraceMinutes":0}}' > "$TMPD/data/itt-bus-movements.json"
PORT=3140 DXB_OPS_DATA_DIR="$TMPD/data" npx tsx server.ts   # background
```

Then open `http://127.0.0.1:3140/` in the Preview browser (or Edge headless with the same URL). Checks to do and record:

1. Open the ITT Bus tool from the Workspace Hub. Desktop viewport 1440×900: title `T-Desk Dispatch Board`, badge `ITT BUS FLOW`, search, GST clock ticking, `+ Add Transfer`, four columns in order with counts, notebook rail visible on the right. No page errors in the console.
2. `+ Add Transfer` with a city, flights, gates, due time (today), cabins → card appears in `Pending Bus`, status text `Awaiting bus`. With an existing Action Plan file in the temp data (copy `src/data/action-plans.json` if it has eligible rows; otherwise skip this part and say so), eligible Alpha→Charlie rows appear as Pending cards without typing; a row already saved with the same `sourceKey` does not duplicate.
3. Assign a bus from a Pending card → card moves to `Bus Assigned` with `Bus <n>` chip; assign the same bus to a second card → override prompt appears, `Confirm override release` moves it.
4. `Next →` on the Assigned card → release dialog with the old fields and T2 block when T2 is chosen; `Release Bus` moves the card to `In Transit` with `Released HH:mm GST`.
5. Open the same URL in a second browser context: both sessions show the same cards and stage changes within a few seconds; an arrival with escort and note from session B appears in session A.
6. Overdue: set the temp `control.overdueGraceMinutes` to `0` via supervisor settings (or create a transfer with a past due time) → card shows in `Overdue / Closed` with `+Nm overdue` in rose. Cancel a Pending card as a supervisor (`CANCELLED` exception) → it shows `Cancelled` in `Overdue / Closed`; as a normal operator the cancel is refused.
7. Notebook rail: type text, reload → text stays; `+GST Stamp` inserts `[.. GST]` at the caret; the Notebook tool shows the same note.
8. History and Routes pages still open from the page tabs; History shows arrived trips and `Load more`; Routes saves a route change as supervisor only.
9. Phone viewport 390×844: header wraps without horizontal page scroll (`document.documentElement.scrollWidth <= 390`), columns stack in stage order, rail is collapsed under the board, dialogs fit the viewport, text stays selectable.

- [ ] **Step 3: Clean up**

Stop the temp server (find the listener with `netstat -ano | grep ':3140' | grep LISTENING` and kill that PID), delete `$TMPD`, and confirm `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/` still returns 200. Do not commit any data file.

- [ ] **Step 4: Report**

Write what you ran, what passed, what failed, and what you could not check (for example no eligible Action Plan rows in the temp data). Update `progress.md` with a short entry for this change.

---

## Self-Review Notes

- Spec coverage: status model (Task 1), pure board module (Tasks 2–3), overdue grace in metrics/settings/server (Tasks 4–5), create/assign/cancel/release-by-id server (Tasks 6–7), client store (Task 8), pages (Task 9), notebook rail (Task 10), dialogs (Tasks 11–12), board + header + live strip + rush grace UI (Task 13), runtime checks and cleanup (Task 14). History, Routes, chat sync, Team text builders and existing endpoints are not modified except the texts listed.
- Review Focus items 1–5 are each pinned by a named test in Tasks 2, 3 and 6–7.
- Type names stay consistent: `IttBoardStage`, `IttTransferCard`, `transferStage`, `overdueMinutes`, `buildTripCards`, `buildActionPlanCards`, `mergeBoardColumns`, `filterBoardCards`, `createTrip`, `assignTrip`, `IttDeskNotebookRail`, `IttDeskAssignBusDialog`, `IttDeskTransferDialog`, `IttDeskTripDetailDialog`, `IttDeskTransferCard`.
- Shell header: the spec puts the title, search, clock and `+ Add Transfer` on the Board page header. `IttBusScreen` keeps the small page tablist; the board page renders its own mockup header. This is the builder's layout call; the page tabs remain reachable on every page.
