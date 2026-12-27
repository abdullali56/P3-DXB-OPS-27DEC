# Findings

- EK624 LHE paging placard bug: dxbScheduleFallback blueprint had EK 624 with hourOffset 17, minuteOffset 45, stand/gate C12 (showed gate C12 and departure 17:45). Corrected to hourOffset 7, minuteOffset 5, stand A09, gate A21 (real EK624 LHE departs 07:05 gate A21). Fixed in check-hover and P2-DXB-OPS-7DEC.

- Status buttons lift: AoccFilterGrid.tsx lines 99,145 have flight-feed-interactive + hover:scale-105.
- Concourse buttons in DeparturesPanel.tsx lack that class. They only change colour.
- Only A,B,C buttons exist: lines 35-36.
- Data already maps D->'D', F->'Terminal 2' in standGateMapping.ts lines 108-109.
- Type DepartureConcourse includes 'D' | 'Terminal 2' in flight.ts line 50.
- Counts already include D and Terminal 2.

## AOCC Overview Schedule cell (2026-12-27)
- Arrivals Schedule cell uses `InboundArrivalTimingBlock` variant `table-cell` (`src/components/flight-details/InboundArrivalTimingBlock.tsx` lines ~49-111). It is `grid grid-cols-3 gap-1.5 items-end`; ETA and ATA each get a `border-l-2` bar (sky/emerald when present, theme border when empty). Labels are 9 px uppercase with tracking; times 11 px bold. Countdown chip and tracker badges sit below in `ArrivalsPanel.tsx` (~line 1058).
- Departures Schedule cell is one line: `19:30 Sched → 20:05 (Est)` plus countdown chip (`DeparturesPanel.tsx` ~1525). No bars. It reads cleaner.
- The `table-cell` variant is shared with the standalone Arrivals tab. The `mobile-card` variant is separate.
- Overview at 1440: Schedule column 178 px (158 px content), row height 64 px. At 960 stacked: 236 px (216 px content).
- Playwright screenshots (dark theme) at workspace root: `aocc-overview-1440.png`, `aocc-overview-960.png`, `aocc-overview-schedule-1440.png`, `aocc-overview-schedule-960.png`.
- User light-theme crop shows: 2 px bars beside ETA/ATA and the grey bar on empty ATA look harsh; three equal mini-columns plus countdown chip make each row busy.
- Tests: `flightDetailsActionPlan.test.ts` and `actionPlanConnectionDetail.test.ts` audit `InboundArrivalTimingBlock` for theme compliance and clock output (`HH:mm`, `--:--`). No test asserts the `border-l-2` markup.
- Fix applied (option B): `table-cell` variant now renders one line `STA Sched → ETA hh:mm` (sky) or `→ ATA hh:mm` (emerald) when landed, `(ATA)` if ATA equals STA. No vertical bars. Overview row height 61 px (was 64). Verified 0 overflow at 1440 and 960 in light and dark.
- Live feed during check had no landed row with ATA, so only the ETA branch appears in screenshots. `aocc-schedule-B-landed-1440.png` was therefore not captured.
- Paging Placard inbound gate (2026-12-27): inbound `236` resolved to today's arrived EK236 (stand D04 → mapped gate A11) instead of the upcoming 2026-12-28 EK236 (stand A09 → mapped gate A21 shown by Gate Change Monitor as A4 → A21). Fixed in `resolvePlacardInboundHeaderInfo` by preferring upcoming arrivals over arrived/landed ones before applying the today/nearest tie-break. Preview now shows `ARR A21`.
- Pre-existing failures unrelated to this change: `gateAndCountdownConsistency.test.ts` and `ek624PagingPlacardRegression.test.ts` fail because `DestinationLookupService.lookupFlightDetails` date fixtures are hard-coded to 2026-12-20 and today is 2026-12-27.
