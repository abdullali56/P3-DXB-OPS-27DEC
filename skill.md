# Paging Placard Inbound — Monitor & Fix Skill (Live Shift Auto)

## Purpose
Monitor and fix the compact Paging Placard inbound header so it always shows the
correct `I/B <flight>/<origin>` and `ARR <gate>` for the flight that is actually
arriving in the **current operational shift window** (Live Shift Auto), not a
stale arrival from a previous date or a future flight outside the active shift.

## When to use
- User reports the Paging Placard inbound header is wrong (wrong gate, wrong origin, or wrong flight).
- A new EK/FZ inbound flight is added or a stand/gate mapping changes.
- After any change to `placardInboundResolver.ts`, `stand-gate-mappings.json`, or shift logic.
- Scheduled check at shift boundaries (05:00 and 17:00 GST) to confirm the header auto-updates.

## Key files
- `src/utils/placardInboundResolver.ts` — resolver logic (do not bypass).
- `src/utils/flightUtils.ts` — `filterByShift`, `getDxbDateKey`, `parseDxbFlightDateTime`.
- `src/data/stand-gate-mappings.json` — stand → gate mapping (authoritative for arrival gate).
- `src/tests/placardInboundAndManualDest.test.ts` — regression tests (cases 8, 8b, 8c, 8d).
- `src/components/...Paging Placard...` — UI that calls the resolver (do not edit gate logic here).

## Invariants (never break)
1. Never invent origin or arrival gate.
2. Never borrow origin from outbound routing or arrival gate from departure gate.
3. Never substitute aircraft stand / parking position for arrival gate.
4. Always resolve gate from the approved Arrivals stand-to-gate mapping when the feed omits `gateNumber`.
5. Always use the **current live shift window** first (`filterByShift(activePool, 'CURRENT', nowMs)`).
6. When no flight sits inside the current shift window, prefer **today's flights** (including a just-completed arrival from the previous shift) over future upcoming flights.
7. Keep existing texts/tests/operators the operators and tests depend on.
8. Do not touch port 3000 real data; use an isolated server + temp data dir for runtime checks.

## Monitor procedure
1. Open the app (preview or isolated server) and set SHIFT to **Live Shift (Auto)**.
2. Open the Paging Placard tool (floating tools menu).
3. Enter the inbound flight number (e.g. `583` or `EK583`).
4. Read the two-line header:
   - Line 1: `I/B <flight>/<origin>` (e.g. `I/B EK583/DAC`).
   - Line 2: `ARR <gate>` (e.g. `ARR A1`).
5. Confirm against the live Arrivals feed for the same flight: origin IATA and stand→gate mapping.
6. At shift boundaries (05:00 / 17:00 GST), re-check; the header must follow the new live shift without a manual refresh of cached data.

## Fix procedure (when header is wrong)
1. Reproduce with the isolated server (never port 3000 real data):
   - Copy `src/data/action-plans.json` (or relevant data) to a temp dir; start server on a free port (e.g. 3100) with `DXB_OPS_DATA_DIR=<tempdir>`.
2. Add a failing test case in `placardInboundAndManualDest.test.ts` that pins the expected header for the reported flight (follow the style of case 8d).
3. Run the test to confirm it fails: `npx tsx src/tests/placardInboundAndManualDest.test.ts`.
4. In `placardInboundResolver.ts`, adjust only the shift/fallback logic; keep the invariants.
5. Re-run the test until it passes.
6. Run `npx tsc --noEmit` and `npm run build`.
7. Verify live in the browser on the isolated server (input the inbound flight; confirm header).
8. Commit with a conventional message and push to main.

## Shift window logic (reference)
- `filterByShift(activePool, 'CURRENT', nowMs)` selects flights inside the current operational shift (Live Shift Auto).
- If the result is empty, fall back to today's flights by DXB date key (`getDxbDateKey` on the operational ISO), including just-completed arrivals from the previous shift.
- Only if no today flights exist, prefer upcoming (non-completed) flights.
- Tie-break by absolute time distance to `nowMs`, then by presence of a gate.

## Verification checklist
- [ ] `npx tsc --noEmit` passes.
- [ ] `placardInboundAndManualDest` passes (including 8d).
- [ ] `ek624PagingPlacardRegression` passes.
- [ ] Live header shows `I/B EK583/DAC` / `ARR A1` for inbound `583` (or the reported flight).
- [ ] No regression in existing operators/tests.

## Do not
- Do not change port 3000 real data.
- Do not remove or weaken existing tests.
- Do not replace the resolver with a different data source (GCM old arrival gate, etc.).
