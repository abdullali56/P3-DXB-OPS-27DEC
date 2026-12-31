# Arrivals & Departures Feed — Collapsible Filter Toggle

**Date:** 2026-12-30

## Goal

The AOCC Overview already lets the user collapse the Arrival Area and Status filters behind a "Change filters / Hide filters" toggle. The Arrivals Feed and Departures Feed pages always show these filters. Add the same collapsible toggle to both feed pages so the filter grid can be hidden to save space.

## Current behavior

- `ArrivalsPanel` and `DeparturesPanel` accept `isAoccOverview`.
- On overview (`true`): a toggle button renders; the filter grid renders only when `overviewFiltersOpen` is true.
- On feed (`false`): no toggle button; the filter grid always renders.

## Desired behavior

- Render the toggle button on both overview and feed pages.
- Make the filter grid collapsible on both pages.
- Default: overview collapsed (current); feed expanded (preserve current feed behavior; user can collapse).
- Keep each page's own persisted state (separate localStorage keys per page).

## Non-goals

- Do not change the filter grid layout, counts, or selection logic.
- Do not change the overview behavior.
- No new dependencies.

## Approach

Keep the existing `overviewFiltersOpen` state and `toggleOverviewFilters` function. Make the localStorage key depend on `isAoccOverview` so overview and feed do not share state. Change the default to expanded on feed pages. Render the toggle button unconditionally. Keep the `(!isAoccOverview || overviewFiltersOpen)` gate so the grid collapses when toggled off.

## Decision (open)

Default state on feed pages: expanded. Flagged so it can be flipped to collapsed if preferred.