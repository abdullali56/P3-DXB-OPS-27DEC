# ITT Bus Mobile Layout — Plan

**Date:** 2026-12-30
**Design:** `docs/superpowers/specs/2026-12-30-itt-bus-mobile-layout-design.md`
**Scope:** `src/components/ittbus/IttBusScreen.tsx`, `src/components/ittbus/IttBusOperationsScreen.tsx`. No server, API, store or data changes. No new dependencies.

## Task 1 — Make the header tab bar scroll horizontally on small screens

**File:** `src/components/ittbus/IttBusScreen.tsx`

- Wrap the tab list (`role="tablist"`) in a container with `overflow-x-auto` and `-webkit-overflow-scrolling-touch`.
- Add `shrink-0` to each tab button so they do not compress.
- On `sm` and above, keep the current inline layout (the container's overflow has no visible effect there).
- Keep `aria-label`, `role`, `aria-selected`, `aria-controls` unchanged.

**Check:** `tsc --noEmit` passes. Header still shows all four tabs on desktop.

## Task 2 — Add a mobile card list for the live movement board

**File:** `src/components/ittbus/IttBusOperationsScreen.tsx`

- Wrap the existing table container in `hidden sm:block`.
- Add a new container with `sm:hidden` that renders one card per trip in `boardTrips`.
- Each card:
  - Outer `div` with `onClick={() => setSelectedTripId(t.tripId)}`, cursor pointer, and `bg-blue-500/10` when `selectedTrip?.tripId === t.tripId`, else `hover:bg-[var(--theme-hover)]`.
  - Row 1: Trip ID (bold, blue) and Status chip (`IttBusStatusChip`).
  - Row 2: Bus number and Route (`routeLabel(fromArea) → routeLabel(toArea)`).
  - Row 3: Flights & Gate (`tripFlightsLabel(t)`).
  - Row 4: PAX count plus cabin breakdown (`cabinLabel(cabins)` when `cabins` exists).
  - Row 5: Released time (`gstHmFromIso(t.releaseTimestamp)`).
  - Action button at the bottom: `Mark Arrived` (teal) for In Transit trips, `View` (border) otherwise. The button calls `stopPropagation`, sets the selected trip, and opens the arrive dialog for In Transit trips. Same logic as the table.
- Empty state: when `boardTrips.length === 0`, show `No matching trips` with the hint `Try "All shifts" or Reset Search.` (same text as the table).

**Check:** `tsc --noEmit` passes. `npm run build` passes.

## Task 3 — Verify responsive behavior

- Run `tsc --noEmit` and `npm run build`.
- Run `test:compliance` (8 tests) to confirm theme tokens are still used.
- Start an isolated dev server on `127.0.0.1:3118` with a temp data dir and open the ITT Bus screen in a browser at ~390 px and ~1280 px width.
- Confirm: cards show on the narrow viewport, the table shows on the wide viewport, the header tabs scroll on the narrow viewport, and the selected-trip panel sits below the board on both.
- Stop the isolated server and clean up the temp dir.

**No automated test changes.** The existing `ittBusWindows` tests check text that stays unchanged.

## Risks

- The card list must not duplicate the table's logic incorrectly. Reuse the same `boardTrips.map` body and the same button handlers.
- The empty state must match the table's text so existing tests still pass.
- Do not change the `min-w-[780px]` on the table; it stays for `sm` and above.
