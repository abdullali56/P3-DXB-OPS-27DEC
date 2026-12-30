# DXB ITT Bus Control Center — Design Decisions

**Date:** 2026-12-30
**Source spec:** the 15-section "DXB ITT BUS MOVEMENT MONITORING APPLICATION" proposal supplied by Manzoor in chat on 2026-12-30.
**Plan:** `docs/superpowers/plans/2026-12-30-itt-bus-control-center.md`

This file records the decisions the plan depends on. It does not repeat the spec.

## What already exists in the codebase

- `P3-DXB-OPS-27DEC/server.ts` stores trips in `src/data/itt-bus-movements.json` (`trips`, `tripCounter`, `tripsSnapshotVersion`, `movements`, `audit`).
- Trip endpoints: `GET /api/itt-bus/trips`, `POST /api/itt-bus/trips/release`, `POST /api/itt-bus/trips/:tripId/arrive`. All writes are serialised by `withIttMovementLock`, saved atomically, read back, and broadcast as `itt_bus:movement_update` with `{ trips, trip, collectionVersion }`.
- Client store: `src/utils/ittBusTripStore.ts` (`useIttBusTrips`, `releaseTrip`, `arriveTrip`). `useChatSocket.ts` applies the broadcast to `IttBusTripStore`. The store is shared by every component.
- UI: `src/components/ittbus/IttBusOperationsScreen.tsx` holds Dispatch, Live Board, Selected Trip, Movement History and the Confirm Arrival dialog in one scrolling window.
- Floating windows: `src/components/floating/ToolRegistry.ts`, `src/utils/moduleRegistry.ts`, `src/services/WorkspaceSettingsService.ts`, and the `renderToolContent` switch in `src/App.tsx`. `renderToolContent` receives `openTool`.
- Operators are signed-in chat users (`ChatUser`: `id`, `name`, `role`, `station`). There is no ITT-specific role. Arrival is allowed for any signed-in operator.
- Live flights: `useGlobalLiveFlights()` and `findIttBusFlight(flights, query, 'A' | 'D')` in `src/utils/ittBusFlightLookup.ts`. `getIttFlightDetails(flight)` returns fields such as STD/ETD/ATD, Gate, Terminal, Status.
- `IttBusConverterPanel.tsx` (MACs/Teams converter) is not mounted anywhere. Do not build on it.

## Decisions

1. **"New tab" means a separate floating window tool**, opened from the Workspace Hub or from a button in another ITT window.
   - `itt_bus` — "ITT Bus Operations" (Live Board, selected trip, Confirm Arrival). Keeps the current id so saved workspace settings and hub entries stay valid.
   - `itt_bus_dispatch` — "ITT Bus Dispatch" (new).
   - `itt_bus_history` — "ITT Bus Movement History" (new).
   - All three share `IttBusTripStore`, so one release or arrival shows in every open ITT window.
2. **PAX count is F, J, W, Y.** The operator enters four cabin counts. Total = F + J + W + Y. The server stores the four counts and sets `passengerCount = total`. If a request sends none of the four fields (old client), the server uses `passengerCount` as today. Old trips have no cabin fields and show `—` for the breakdown, not zeros.
3. **No invented thresholds.** Rush limits (`rushWarningMinutes`, `rushCriticalMinutes`) and the congestion window (`congestionWindowMinutes`) live in a `control` object in `itt-bus-movements.json`. Rush limits default to `null` (rush status shows "Not set"). Only a supervisor can change them.
4. **Supervisor** = signed-in user whose `role` contains "supervisor" or "manager" (case-insensitive). "Operations Controller" is a normal operator role in this app, so it is not a supervisor. Any signed-in operator can release, arrive and record exceptions. Supervisor only: edit thresholds, edit routes, cancel a trip.
5. **Trips stay the one shared movement record.** The older `movements` array (per-flight gate rows) is left as is. Cabin counts, handover and exceptions apply to trips.
6. **T2 is a third route area** (`'A' | 'C' | 'T2'`). A T2 trip needs `t2Verified: true` and an outbound flight that starts with `FZ`, checked on the server. Missing or unmatched flight data shows `FLIGHT DETAILS REQUIRE VERIFICATION`.
7. **Teams messages are generated, never auto-posted.** Pure functions return text; the operator copies it.
8. **Dashboard indicators show only what saved data supports.** Indicators with no data source show `—` and a short reason, not a fake zero. Pending transfers and T2 transfers are wired when their data exists.
9. **Draft memory.** The Dispatch window keeps a local draft (`localStorage` key `itt_bus_dispatch_draft_v1`). After a release it clears Bus Number and the cabin counts and keeps route, flights, destination and gate.
10. **Data stored:** no passenger names, PNRs, passports or ticket numbers.

## Out of scope

- Automated Teams posting (needs a separately approved integration).
- GPS / live bus location (no approved API).
- Changes to the non-ITT modules (Action Plan, Flight Routing, Gate Sync). They are read through existing stores only.
