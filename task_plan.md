# Task Plan — AOCC Overview Schedule column layout + Paging Placard inbound gate

## Task 2 — Paging Placard inbound arrival gate (2026-12-27)
- **Problem:** Inbound flight `236` showed `I/B EK236/ORD / ARR A11` in the live preview. The Gate Change Monitor shows the upcoming EK236 arrival changed to gate A21 (stand A02 → A09).
- **Root cause (revised):** Inbound resolution must use operational shift windows (Live Shift Auto) to find the current flight arrival from the live feed, not the Gate Change Monitor old arrival gate. Resolver now applies `filterByShift(activePool, 'CURRENT', nowMs)` first.
- **Fix:** When several arrivals match a flight number, prefer upcoming (not arrived/landed/departed) arrivals first. Fall back to the arrived pool only when every match has arrived. Within the chosen pool, keep today's DXB date preference, then nearest time, then gate present.
- **Status:** complete. Live preview shows `ARR A21`; unit test added in `placardInboundAndManualDest.test.ts` (8b, 8c).

## Goal
Fix the Schedule cell in the AOCC Overview Arrivals table so STA / ETA / ATA read clearly and the layout looks clean in light and dark themes. Keep tests passing and recheck with Playwright screenshots.

## Current Phase
### Phase 4: Verify and screenshot
**Status:** complete

## Next Step
Task complete. Await user feedback on the new Schedule line.

## Phases

### Phase 1: Inspect Schedule cell and capture screenshots
**Status:** complete

### Phase 2: Pick Schedule cell layout
**Status:** complete
- User picked option B: Departures-style compact line.

### Phase 3: Implement chosen Schedule cell layout
**Status:** complete
- Short design (approved as option B): the `table-cell` variant of `InboundArrivalTimingBlock` becomes one line: `19:10 Sched` then `→ ETA 19:03` in sky when ETA differs from STA, or `→ ATA 16:35` in emerald when the flight has landed. If ATA equals STA, show `(ATA)`. No vertical bars. Countdown chip below stays.

### Phase 4: Verify and screenshot
**Status:** complete
- All checks passed: `tsc`, `aoccOverviewFilters`, `actionPlanConnectionDetail`, `flightDetailsActionPlan`, `test:compliance` (8/8), `build`.
- Playwright screenshots (light + dark) at 1440 and 960: row height 61 px (was 64), max line width 158 px in 158 px content, 0 line overflow, 0 cell overflow, 0 inner scroll.
- No landed row with ATA was present in the live feed during the check, so the ATA branch was not seen in a screenshot.

## Decisions Made
- Scope starts with `InboundArrivalTimingBlock` `table-cell` variant. It is shared by the Overview and the standalone Arrivals tab, so both stay consistent.
- Keep `--:--` placeholders and the HH:mm format. Tests depend on them.
- Approved approach: option B (Departures-style compact line).

## Errors Encountered
| Error | Attempt | Resolution |
|-------|---------|------------|
| (none yet) | - | - |
