# Arrivals Feed Arrival Area Filter: Two-Column Layout Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Change the Arrival Area filter on the standalone Arrivals Feed tab from one horizontal-scroll row to a two-button-per-row grid stacked top to bottom.

**Architecture:** One layout change in the `isAoccOverview === false` branch of `src/components/ArrivalsPanel.tsx`. No logic, counts, filters, badges, or theme tokens change. AOCC Overview stays as is (already a 2/4-column grid).

**Spec:** This plan. Scope: standalone Arrivals Feed tab only.

## Global Constraints

- Change only the standalone Arrivals Feed Arrival Area filter layout. AOCC Overview stays unchanged.
- Keep all 11 buttons and their order: ALL, Alpha, Golf, H1, Juliet, Charlie CC, Charlie CA, Remote, Concourse D, Concourse F, Unmapped.
- Keep the Total Visible counter. Put it as the last full-width row at the bottom.
- Keep multi-select behavior, counts, titles, `data-design-id` attributes, and existing button classes. Theme tokens only; `npm run test:compliance` must pass.
- No horizontal scroll on the Arrival Area filter.
- Do not modify `P2-DXB-OPS-23DEC`, Departures, Gate Change Monitor, Paging Placard, or any mapping file. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`.

## Current Behavior

`src/components/ArrivalsPanel.tsx` lines ~597–700 (the `isAoccOverview ? (...) : (...)` branch for Arrival Area):
- Outer wrapper: `flex flex-col sm:flex-row sm:items-center gap-2`.
- Label chip: `Arrival Area:`.
- Button row: `flex items-center gap-1.5 p-1 rounded-lg border ... overflow-x-auto scrollbar-thin max-w-full min-w-0`, holding ALL, the 10 area buttons (`ALL_SELECTABLE_ARRIVAL_AREAS`), and the Total Visible box in one line with horizontal scroll.
- Buttons use `shrink-0 whitespace-nowrap` (for the horizontal row).
- `src/tests/aoccOverviewFilters.test.ts` line ~230 asserts that the standalone branch contains `overflow-x-auto`.

## Proposed Layout (revised 2026-12-28)

User request: pairs side by side. On a wide screen two pairs sit in one row (4 buttons across). On a narrow screen one pair per row (2 buttons across).

Pairs, in order:
1. ALL + Alpha
2. Juliet + H1
3. Golf + Remote
4. Charlie CC + Charlie CA
5. Concourse D + Concourse F
6. Unmapped

Wide screen (4 columns = two pairs per row):

```
Arrival Area:
┌────────────────┬────────────────┬────────────────┬────────────────┐
│ ☑ ALL       206│ ☐ ALPHA      39│ ☐ JULIET       0│ ☐ H1           0│
├────────────────┼────────────────┼────────────────┼────────────────┤
│ ☐ GOLF        1│ ☐ REMOTE      0│ ☐ CHARLIE CC  20│ ☐ CHARLIE CA  10│
├────────────────┼────────────────┼────────────────┼────────────────┤
│ ☐ CONCOURSE D 0│ ☐ CONCOURSE F 0│ ☐ UNMAPPED     2│ (empty)        │
└────────────────┴────────────────┴────────────────┴────────────────┘
Total Visible: 206
```

Narrow screen (2 columns = one pair per row):

```
┌────────────────┬────────────────┐
│ ☑ ALL       206│ ☐ ALPHA      39│
├────────────────┼────────────────┤
│ ☐ JULIET       0│ ☐ H1           0│
├────────────────┼────────────────┤
│ ☐ GOLF        1│ ☐ REMOTE      0│
├────────────────┼────────────────┤
│ ☐ CHARLIE CC  20│ ☐ CHARLIE CA  10│
├────────────────┼────────────────┤
│ ☐ CONCOURSE D 0│ ☐ CONCOURSE F 0│
├────────────────┼────────────────┤
│ ☐ UNMAPPED     2│                │
└────────────────┴────────────────┘
Total Visible: 206
```

Decisions (my call; confirm or correct):
- Grid classes: `grid grid-cols-2 lg:grid-cols-4 gap-1.5` in the existing standalone Arrivals filter box. No horizontal scroll.
- New standalone button order: ALL, Alpha, Juliet, H1, Golf, Remote, Charlie CC, Charlie CA, Concourse D, Concourse F, Unmapped. ALL is now the first cell of the grid, next to Alpha.
- The `ALL_SELECTABLE_ARRIVAL_AREAS` array and the AOCC Overview grid order stay as they are. The standalone branch maps its own order constant, for example `STANDALONE_ARRIVAL_AREA_ORDER`, so AOCC Overview does not change.
- Total Visible stays a separate row below the grid (not a grid cell), so the pairs align cleanly.
- The "Arrival Area:" label chip stays on its own line above the grid.

## Task 1: Standalone Arrival Area grid

**Files:**
- Modify: `src/components/ArrivalsPanel.tsx` (standalone branch only, lines ~597–700)
- Modify: `src/tests/aoccOverviewFilters.test.ts` (standalone branch assertion, lines ~230–233)

**Interfaces:** none new.

- [ ] **Step 1: Update the failing test expectation**

In `src/tests/aoccOverviewFilters.test.ts`, replace:
```ts
assert(
  arrivalsStandaloneBranch.includes('overflow-x-auto'),
  'ArrivalsPanel standalone Arrival Area branch preserves original horizontal scroll layout untouched'
);
```
with:
```ts
assert(
  !arrivalsStandaloneBranch.includes('overflow-x-auto') &&
    arrivalsStandaloneBranch.includes('grid-cols-2 lg:grid-cols-4') &&
    arrivalsStandaloneBranch.includes('STANDALONE_ARRIVAL_AREA_ORDER'),
  'ArrivalsPanel standalone Arrival Area branch uses a fixed 2/4-column pair grid with zero overflow-x-auto'
);
```
Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`. Expected: FAIL.

- [ ] **Step 2: Change the standalone branch layout**

In `src/components/ArrivalsPanel.tsx` (inside the `) : (` branch for Arrival Area):
1. Export a new constant `STANDALONE_ARRIVAL_AREA_ORDER: SelectableArrivalArea[] = ['Alpha','Juliet','H1','Golf','Remote','Charlie CC','Charlie CA','Concourse D','Concourse F','Unmapped']` next to `ALL_SELECTABLE_ARRIVAL_AREAS` (keep the old array unchanged for tests and other callers).
2. Change the outer wrapper to `flex flex-col gap-2` (label on top, grid below).
3. Change the button container from `flex items-center gap-1.5 p-1 ... overflow-x-auto scrollbar-thin max-w-full min-w-0` to `grid grid-cols-2 lg:grid-cols-4 gap-1.5 p-1 rounded-lg border shadow-sm bg-[var(--theme-toolbar)] border-[var(--theme-border)] w-full`.
4. Move the ALL button inside the grid as the first cell, then map `STANDALONE_ARRIVAL_AREA_ORDER` for the area buttons.
5. In the ALL button and area buttons, remove `shrink-0` and `whitespace-nowrap`; add `min-w-0` and `truncate` on the label so long labels fit the cell. Keep all color, border, hover, and selected classes unchanged.
6. Move the Total Visible box below the grid container as its own `mt-1 w-fit` row. Keep its existing classes.
7. Update the code comment above the area buttons.
8. Do not touch the `isAoccOverview === true` branch or any other part of the panel.

- [ ] **Step 3: Run checks**

Run:
- `npx tsx src/tests/aoccOverviewFilters.test.ts` → PASS
- `npx tsx src/tests/charlieSubArea.test.ts` → PASS
- `npx tsx src/tests/multiAreaFilter.test.ts` → PASS
- `npm run test:compliance` → 8 passed, 0 failed
- `npx tsc --noEmit` → exit 0
- `npm run build` → exit 0

- [ ] **Step 4: Runtime check (Playwright, dev server on 127.0.0.1:3000)**

1. Open the Arrivals Feed tab.
2. At 1440 px width: confirm 4 buttons per row (two pairs): ALL+Alpha / Juliet+H1, then Golf+Remote / Charlie CC+Charlie CA, then Concourse D+Concourse F / Unmapped. Total Visible sits below the grid.
3. At 390 px width: confirm 2 buttons per row (one pair per row) in the same order.
4. Confirm no horizontal scroll: container `scrollWidth <= clientWidth`.
5. Confirm buttons still toggle (ALL, CHARLIE CC, CHARLIE CA, CHARLIE CC + CA) and counts stay correct.
6. Check light and dark theme.
7. Confirm the AOCC Overview tab Arrival Area filter is unchanged.

- [ ] **Step 5: Update `progress.md`, commit (do not commit live-feed data files)**

## Review Focus

- A selected area button in the grid must show its selected style at full cell width (no clipped check icon or count pill).
- Long labels (CHARLIE CC, CHARLIE CA, CONCOURSE D, CONCOURSE F) must not push the count pill out of the cell.
- The Total Visible box must sit below all area buttons, not share a half-width cell.
- The standalone Status filter and T3 conflict buffer below must stay unchanged.
- No new raw colors; pass the theme compliance test.
