# ITT Bus One Screen (Operations, Dispatch, History) — Design

**Date:** 2026-12-30
**Plan:** `docs/superpowers/plans/2026-12-30-itt-bus-one-screen.md`
**Relation to earlier design:** replaces decision 1 of `2026-12-30-itt-bus-control-center-design.md` (three separate ITT Bus windows). All other decisions in that document stay.

## Intent and why

The operator asked for ITT Bus Operations, ITT Bus Dispatch and ITT Bus Movement History in one screen, with each one as a page. Today they are three floating windows. Opening one from another stacks windows on top of each other, and the operator has to move them to see two parts of the same work at once (for example the board and the dispatch form).

## Goals

- One tool window, `itt_bus`, titled `ITT Bus Operations`, with three pages: Operations, Dispatch, History.
- One hub tile for this tool. `ITT Bus Routes & Schedule` stays a separate window.
- Page tabs sit at the top of the window. One click changes the page. The window size and position do not change.
- The three existing screens keep their content and logic. Their internal `Open Dispatch`, `Open History` and `Open Live Board` buttons switch the page in the same window.
- The Routes & Schedule window buttons open the ITT Bus screen on the matching page (Dispatch or Operations).
- Existing saved workspace settings and user preferences that mention the old `itt_bus_dispatch` and `itt_bus_history` tools stay valid and show no dead tiles.

## Non-goals

- No change to the server, the trip API, the Teams text builders, the routes API or the data files.
- No redesign of the three pages. Same fields, labels, tables and checks.
- No change to ITT Bus Routes & Schedule content, only its two open buttons.
- No change to other tools or the Workspace Hub layout.
- No new npm dependencies.

## Anti-goals

- A second way to open Dispatch or History as their own window.
- Losing what the operator typed or selected when switching pages.
- Two copies of the same window.

## Constraints

- Theme tokens only (`var(--theme-*)`). Light and dark mode must both read correctly.
- No new animation libraries. `prefers-reduced-motion` is respected.
- Do not commit data files. Do not touch the dev server on port 3000 or the real data in tests.
- Keep `ITT_BUS_TOOL_ID = 'itt_bus'` so the saved tool order, the hub shortcut `ALT+3` and user favorites still point to a valid tool.
- Keep every existing text that tests and operators depend on (`Release Bus`, table headers, `Movement History (Completed Trips)`, `Load more`, and so on).

## Approaches considered

1. **One tool window with page tabs (chosen).** A new shell component `IttBusScreen` owns the page state, draws a tab bar, and mounts the three existing components once each. Inactive pages are hidden with the `hidden` attribute. The old tool ids are removed from the tool, module and settings registries. The Routes window asks for a page through a small page-request store, then calls `openTool(ITT_BUS_TOOL_ID)`.
2. **Make each page a main app navigation tab beside Arrivals, Departures and Alerts.** The main app has its own tab bar (`Header.tsx`), and this would put ITT Bus among the flight views. It also needs changes to `ViewTab`, the header, and the hub shortcut handling. Too wide for this request, and ITT Bus is a workspace tool today.
3. **Keep the three tools and add a fourth launcher window that embeds the three screens.** This keeps two routes to Dispatch and History and two copies of each screen. It works, but it fails the anti-goal and leaves stale hub tiles.

Approach 1 fits the existing workspace tool model, keeps the blast radius inside the ITT Bus code, and gives the operator one window with three pages.

## Decisions

1. **Tool id and title.** `ITT_BUS_TOOL_ID = 'itt_bus'` stays. Title stays `ITT Bus Operations`. Description changes to `ITT Bus Operations, Dispatch and Movement History in one screen with three pages.` Size stays 1180 × 820, minimum 760 × 560.
2. **Removed tools.** `ITT_BUS_DISPATCH_TOOL_ID`, `ITT_BUS_HISTORY_TOOL_ID`, both definitions, their `ToolRegistry` entries, their `CORE_MODULES` entries in `moduleRegistry.ts`, and their entries in `WorkspaceSettingsService` are removed. `App.tsx` no longer lazy-imports `IttBusDispatchPanel` and `IttBusMovementHistoryPanel`; the shell imports them.
3. **Saved settings migration.** In `WorkspaceSettingsService.loadSettings`, after the existing merge with defaults, remove `'itt_bus_dispatch'` and `'itt_bus_history'` from `toolOrder` and from `enabledTools`. Old saved settings then carry no dead ids. `WorkspaceSettingsService` keeps the two literals only for this cleanup.
4. **Page model.** `src/utils/ittBusPageStore.ts` holds:
   - `type IttBusPage = 'operations' | 'dispatch' | 'history'`
   - `DEFAULT_ITT_BUS_PAGE = 'operations'`
   - `ITT_BUS_PAGES`: `Operations`, `Dispatch`, `History` in that order.
   - A single pending request `{ page, seq }`, with `requestIttBusPage(page)`, `peekIttBusPageRequest()`, `takeIttBusPageRequest()` and `subscribeIttBusPageRequest(listener)`.
   - `useIttBusPageRequest()` as a React `useSyncExternalStore` hook.
5. **Page state lives in the open window, not in storage.** `IttBusScreen` starts on `DEFAULT_ITT_BUS_PAGE`, or on the pending request page when one exists. It consumes the request on mount. When the window is closed and opened again from the hub, it starts on Operations. A request that arrives while the window is open switches the page in that same window.
6. **Routes window wiring.** `IttBusRouteSchedule` calls `requestIttBusPage('dispatch')` before `onOpenTool?.(ITT_BUS_TOOL_ID)` for `Open Dispatch`, and `requestIttBusPage('operations')` before `onOpenTool?.(ITT_BUS_TOOL_ID)` for `Open Live Board`. No change to the floating window manager.
7. **Pages stay mounted.** The shell renders all three pages once and uses `hidden={page !== id}` on the `role="tabpanel"` wrappers. Typed dispatch fields, the last release message, board search and selection, and history filters survive a page switch. A hidden page is removed from tab order and from the accessibility tree, so the Confirm Arrival dialog and other controls on a hidden page cannot receive focus.
8. **Panels take a page callback.** The three panels change their prop from `onOpenTool?: (toolId: string) => void` to `onOpenPage?: (page: IttBusPage) => void`. Each existing open button calls `onOpenPage?.('<page>')`. No panel imports tool ids from `ToolRegistry` any more.
9. **Tab bar.** `role="tablist"` with `aria-label="ITT Bus pages"`. Each tab is a `button` with `role="tab"`, `aria-selected`, `id="itt-bus-tab-<page>"` and `aria-controls="itt-bus-page-<page>"`. Each page wrapper is `role="tabpanel"`, `aria-labelledby="itt-bus-tab-<page>"`, `id="itt-bus-page-<page>"`. The active tab uses the same blue `bg-blue-700 text-white` selected style as the board filter chips. The shell root keeps `data-design-id="itt-bus"`, `data-design-name="ITT Bus Operations"`, and `h-full flex flex-col`.
10. **No page name in the URL.** The app has no URL router today; adding one is out of scope.

## What is left to the builder

- The exact store implementation (`useSyncExternalStore` subscribe/getSnapshot/getServerSnapshot) and the shell markup. The plan gives the signatures and the test assertions.
- Runtime verification steps (the plan's Task 4): one hub tile, three tabs, page switch keeps draft, release shows on the board, Routes buttons open the right page, no page errors.
- The test updates in `src/tests/ittBusWindows.test.ts` (rewrite) and the new `src/tests/ittBusPageStore.test.ts`.
