# Mobile Layout Audit — Design

**Date:** 2026-12-30
**Plan:** `docs/superpowers/plans/2026-12-30-mobile-layout-audit.md`
**Scope:** All screens and floating modules in `src/` (`src/components`, `src/components/operations`, `src/components/ittbus`, `src/components/floating`, `src/components/placard`, `src/components/flight-details`). No server, API, store or data changes.

## Intent and why

The operator uses DXB OPS on a desktop browser and on a phone. Most screens already have mobile handling (card views below `sm`, full-screen floating windows on mobile, mobile bottom nav, "More filters" toggle). This audit confirms that handling works end to end on a phone-width viewport and captures the remaining polish items, so the app is usable on a phone without horizontal scrolling or cut-off content.

## Findings from the scan

- Preview viewport set to 390 x 844. Horizontal overflow check (`document.documentElement.scrollWidth` vs `window.innerWidth`) on every main tab: Arrivals, Departures, Connection Alerts, Operations Follow-Up, Action Plan, Control Settings — all measured 383 vs 390 (no overflow).
- Floating tool windows (Workspace Hub, ITT Bus Operations, Paging Placard, AirNav Radar) open full-screen on mobile via `FloatingToolWindow` (`inset: 0`, `100vw`/`100dvh`); hub and tool content fit at 390 px.
- Arrivals, Departures, Connection Alerts use `block sm:hidden` mobile card views; tables hidden on mobile.
- Operations Follow-Up Center renders cards on mobile (0 tables, ~70 cards) via `useIsPhoneLayout`.
- Action Plan board switches to cards below 640 px (`PHONE_QUERY`).
- Header has a mobile bottom nav and a mobile connection pill.
- FilterBar uses a "More filters" toggle on compact mode.
- SettingsPanel uses responsive `sm:`/`md:`/`lg:` classes.
- ChatView uses responsive classes and truncation.
- FlightDetailsModal and QuickMapModal use `max-w-*` + `w-full` and responsive padding.
- No console errors or failed network requests on mobile.

## Goals

- Confirm every screen and floating module is usable at 390 px with no horizontal scrolling and no clipped controls.
- Capture the remaining polish items as a prioritized list with owners (screen + component).
- Apply the highest-value, lowest-risk fixes first, each verified on a 390 px viewport.
- Keep all existing labels, tests, behavior and desktop layout.

## Non-goals

- No new component library or dependency.
- No change to the server, APIs, stores or data files.
- No rewrite of desktop layouts.
- No change to print/canvas output (off-screen print canvases are intentional).

## Remaining polish items (prioritized)

1. **Touch targets below 44 px.** About 111 buttons/links measure under 40 px on mobile (dense icon buttons in cards, audit tabs, hub). Bump the smallest ones to a 44 px minimum where space allows; keep dense toolbars as-is where a 44 px target would break layout.
2. **ChatView on mobile.** Verify message list, composer and pinned-message bar fit and scroll correctly; check the `max-w-[85%]` bubble width on 390 px.
3. **SettingsPanel on mobile.** The `min-h-[650px]` container forces a tall box on a phone; consider `min-h-[auto] sm:min-h-[650px]`. Tab strip at line 998 already scrolls horizontally.
4. **Paging Placard tool on mobile.** Only 6 responsive classes in 1371 lines; verify the drag-and-arrange board and the inbound details panel on 390 px and add card/stack fallbacks where a wide table is used.
5. **FlightDetailsModal on mobile.** Verify the `grid-cols-2`/`grid-cols-4` stat grids and the long action-plan tab do not overflow; check tab bar horizontal scroll.
6. **QuickMapModal on mobile.** Verify the stand/gate locator list scrolls and the search input is full width (already `w-full`).
7. **Header density.** The mobile bottom nav labels truncate ("Operations Fo…"); acceptable, but consider a tooltip or full label on tap.

## Constraints

- Theme tokens only (`var(--theme-*)`). Light and dark mode must both read correctly.
- No new animation libraries. `prefers-reduced-motion` respected.
- Keep existing `data-design-id`, `data-design-name`, `data-design-path` attributes.
- Tailwind breakpoints already in use: `sm` (640 px), `md` (768 px), `lg` (1024 px), `xl` (1280 px).
- No data files committed.

## Approaches considered

1. **Audit + targeted fixes (chosen).** Document the mobile status, then fix the highest-value items one at a time with a 390 px verification. Matches the project's task-by-task pattern.
2. **Full mobile rewrite of every screen.** Too large and risky; most screens already handle mobile.
3. **Add a new component library.** Out of scope; the project uses Tailwind + theme tokens only.

## What is left to the builder

- Implement the polish items in priority order, one per task, with a 390 px check after each.
- Run `npx tsc --noEmit` and `npm run build` after each task.
- Visual check on a phone-width viewport (about 390 px) and a desktop viewport (about 1280 px).
- No automated test changes required unless a fix changes tested text.
