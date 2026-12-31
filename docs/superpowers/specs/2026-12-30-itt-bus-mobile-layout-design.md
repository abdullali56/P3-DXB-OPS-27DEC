# ITT Bus Mobile Layout — Design

**Date:** 2026-12-30
**Plan:** `docs/superpowers/plans/2026-12-30-itt-bus-mobile-layout.md`
**Scope:** `src/components/ittbus/IttBusScreen.tsx`, `src/components/ittbus/IttBusOperationsScreen.tsx`. No server, API, store or data changes.

## Intent and why

The operator uses ITT Bus Operations on a desktop browser and on a phone. Today the live movement board is an 8-column table with a minimum width of 780 px. On a phone the operator must scroll sideways to read a trip. The header tab bar can also overflow on very small screens. The selected-trip panel is already below the board on mobile, which is acceptable.

## Goals

- On screens below the `sm` breakpoint (640 px), show each trip as a stacked card instead of the table.
- Keep the table on `sm` and above, unchanged.
- Make the header tab bar scroll horizontally on small screens instead of overflowing the window.
- Keep the selected-trip panel as a full card below the board on mobile.
- Keep all existing labels, table headers, tests and behavior.

## Non-goals

- No change to the dispatch, history or routes pages beyond the shared header.
- No new component library, no new dependency.
- No change to the server, the trip API, the Teams text builders, the routes API or the data files.
- No change to the desktop layout.

## Anti-goals

- A separate mobile-only screen or route.
- Hiding columns instead of switching to cards.
- Breaking the existing `ittBusWindows` tests or the table headers.

## Constraints

- Theme tokens only (`var(--theme-*)`). Light and dark mode must both read correctly.
- No new animation libraries. `prefers-reduced-motion` is respected.
- Keep the existing `data-design-id`, `data-design-name` and `data-design-path` attributes.
- Keep every existing text that tests and operators depend on (table headers, `No matching trips`, `Mark Arrived`, `View`, and so on).
- Tailwind breakpoints already in use: `sm` (640 px), `xl` (1280 px).

## Approaches considered

1. **Responsive board: cards below `sm`, table on `sm` and above (chosen).** Add a second render path for trips as stacked cards, shown with `sm:hidden`. Hide the table with `hidden sm:block`. Reuse the same click handling and `Mark Arrived` / `View` buttons. This matches the pattern already used in `IttBusLiveCountdown`.
2. **Hide columns on mobile.** Drop less important columns below `sm`. Simpler markup, but the operator loses information and the table still scrolls a little.
3. **Horizontal scroll with sticky first column.** Keep the table and pin Trip ID. Still requires sideways scrolling and is hard to read on a phone.

Approach 1 keeps all information visible and matches the existing responsive pattern.

## Decisions

1. **Board.** Below `sm`, render a vertical list of cards. Each card shows Trip ID, Bus, Route, Flights & Gate, PAX with cabin breakdown, Released time, Status chip, and the action button (`Mark Arrived` for In Transit, `View` otherwise). The whole card is tappable to select the trip, same as a table row. Above `sm`, render the existing table unchanged.
2. **Selection.** Keep `selectedTripId` state. Tapping a card sets it. The selected card gets the same `bg-blue-500/10` highlight as a selected row.
3. **Header tab bar.** Wrap the tab list in a container with `overflow-x-auto` and `whitespace-nowrap` on mobile, so tabs scroll horizontally instead of pushing the title or wrapping. On `sm` and above, keep the current inline layout.
4. **Metrics grid.** Keep `grid-cols-2` on mobile. No change, to avoid over-engineering. (The user did not ask for it.)
5. **Selected-trip panel.** Keep it as a full card below the board on mobile. No collapse, no bottom sheet.
6. **Live Countdown and Routes pages.** Already responsive. No change.

## What is left to the builder

- The exact card markup and class names.
- A regression check that the table headers and `No matching trips` text still render on `sm` and above.
- A visual check on a phone-width viewport (about 390 px) and a desktop viewport (about 1280 px).
- No automated test changes are required; the existing `ittBusWindows` tests check text that stays unchanged.
