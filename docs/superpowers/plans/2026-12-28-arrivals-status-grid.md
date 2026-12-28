# Arrivals Feed Status Filter: AOCC Grid Layout Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Use the same Status filter grid and hover style on the standalone Arrivals Feed tab as the AOCC Overview tab.

**Architecture:** Reuse the existing `AoccFilterGrid` component in the `isAoccOverview === false` Status branch of `src/components/ArrivalsPanel.tsx`, with the same props as the AOCC Overview branch. Remove the old inline flex-wrap Status row. No new component, no new state.

**Spec:** This plan. Scope: standalone Arrivals Feed tab Status filter only.

## Global Constraints

- Change only the Arrivals Feed Status filter layout. AOCC Overview stays unchanged.
- Use `AoccFilterGrid` with the same props as AOCC Overview: title "Status", `Filter` icon, `badgeTitle="Filter arrivals by flight status (multi-select supported)"`, items from `availableStatuses` with `statusCounts`, `selectedIds={selectedStatuses}`, `allCount={activeFlights.length}`, `visibleCount={filteredFlights.length}`, `onSelectAll={handleSelectAllStatuses}`, `onToggleItem={toggleStatus}`, `columnsClassName="grid-cols-2 lg:grid-cols-3"`, `accentTone="emerald"`.
- Wrap in the same `data-design-id="arrivals-status-filter"` card container (`pt-2 border-t border-[var(--theme-border)]`) as AOCC Overview so both tabs match.
- Status becomes multi-select on the standalone tab (same as AOCC Overview). ALL clears the selection.
- Keep the Arrival Area pair grid and Total Visible below it unchanged. Keep the T3 conflict controls unchanged. Departures untouched.
- Theme tokens only. `npm run test:compliance` must pass. No `overflow-x-auto`.
- Do not modify `P2-DXB-OPS-23DEC`, mappings, Gate Change Monitor, Paging Placard. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`.

## Current Behavior

`src/components/ArrivalsPanel.tsx` lines ~720–800:
- AOCC Overview branch (`isAoccOverview === true`) renders `<AoccFilterGrid title="Status" ... columnsClassName="grid-cols-2 lg:grid-cols-3" accentTone="emerald" />` inside a `div` with `data-design-id="arrivals-status-filter"`.
- `AoccFilterGrid` (`src/components/AoccFilterGrid.tsx`) renders a header badge ("Status"), an optional Total Visible pill, and a fixed grid of checkbox cards. Unselected cards have `hover:bg-[var(--theme-hover)] hover:text-[var(--theme-text)]`, `transition-colors`, focus ring. ALL is the first card.
- Standalone branch renders a label chip "Status:" and a horizontal flex-wrap row of buttons. Status is single-select (`onClick={() => setSelectedStatuses([st])}`). Early has a special emerald style. No checkboxes.
- `src/tests/aoccOverviewFilters.test.ts` line ~240 asserts the standalone Status branch has no `AoccFilterGrid` and includes `flex-wrap`. That assertion must change.

## Proposed Layout (standalone Arrivals Feed)

```
┌─ Status ────────────────────────────────┐
│ ┌──────────────┬──────────────┬─────────┐│
│ │ ☑ ALL 205    │ ☐ Early 12   │ ☐ Est.  ││
│ ├──────────────┼──────────────┼─────────┤│
│ │ ☐ Delayed 4  │ ☐ Arrived 3  │ ...     ││
│ └──────────────┴──────────────┴─────────┘│
└─────────────────────────────────────────┘
```

- Same card grid as AOCC Overview: 2 columns on small screens, 3 on wide screens.
- Hover on an unselected status card changes the background and text color (existing `AoccFilterGrid` hover classes).
- Selected cards use the emerald active style with a checked box.
- Two statuses can be selected together (Early + Delayed, for example). ALL clears both.

## Task 1: Standalone Status uses AoccFilterGrid

**Files:**
- Modify: `src/components/ArrivalsPanel.tsx` (standalone Status branch, lines ~745–800)
- Modify: `src/tests/aoccOverviewFilters.test.ts` (standalone Status assertion, lines ~238–241)

- [ ] **Step 1: Update the failing test expectation**

Replace:
```ts
assert(
  !arrivalsStatusStandalone.includes('<AoccFilterGrid') && arrivalsStatusStandalone.includes('flex-wrap'),
  'ArrivalsPanel standalone Status branch preserves original inline flex-wrap layout untouched'
);
```
with:
```ts
assert(
  arrivalsStatusStandalone.includes('<AoccFilterGrid') &&
    arrivalsStatusStandalone.includes('grid-cols-2 lg:grid-cols-3') &&
    !arrivalsStatusStandalone.includes('overflow-x-auto'),
  'ArrivalsPanel standalone Status branch uses AoccFilterGrid with grid-cols-2 lg:grid-cols-3 and zero overflow-x-auto'
);
```
Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`. Expected: FAIL.

- [ ] **Step 2: Replace the standalone Status branch**

In `src/components/ArrivalsPanel.tsx`, replace the whole `) : (` Status block (from `<div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t ...">` through its closing `</div>`) with the same card structure as the AOCC Overview branch:
```tsx
) : (
  <div
    data-design-id="arrivals-status-filter"
    data-design-name="Status Filter Card"
    data-design-type="Card"
    data-design-path="DXB OPS → Arrivals Module → Arrivals Live Feed → Status Filter Card"
    className="pt-2 border-t border-[var(--theme-border)]"
  >
    <AoccFilterGrid
      title="Status"
      icon={<Filter className="w-3.5 h-3.5 text-emerald-500" />}
      badgeTitle="Filter arrivals by flight status (multi-select supported)"
      items={availableStatuses.map((st) => ({
        id: st,
        label: st,
        count: statusCounts[st] || 0,
        title: `Toggle Status: ${st} (${statusCounts[st] || 0} flights)`,
      }))}
      selectedIds={selectedStatuses}
      allCount={activeFlights.length}
      visibleCount={filteredFlights.length}
      onSelectAll={handleSelectAllStatuses}
      onToggleItem={toggleStatus}
      columnsClassName="grid-cols-2 lg:grid-cols-3"
      accentTone="emerald"
    />
  </div>
)
```
Update the comment above the Status filter. Keep the `toggleStatus` multi-select handler. Check that `setSelectedStatuses` is still used elsewhere (or only needed by all-clear); remove the dead standalone click path only.

- [ ] **Step 3: Run checks**

Run:
- `npx tsx src/tests/aoccOverviewFilters.test.ts` → PASS
- `npx tsx src/tests/multiAreaFilter.test.ts` → PASS
- `npm run test:compliance` → 8 passed, 0 failed
- `npx tsc --noEmit` → exit 0
- `npm run build` → exit 0

- [ ] **Step 4: Runtime check (Playwright, dev server on 127.0.0.1:3000)**

1. Open the Arrivals Feed tab. Confirm the Status filter shows the card grid (ALL + statuses) with checkboxes, same card style as AOCC Overview.
2. Hover an unselected status card: background/text color changes.
3. Select one status, then a second status: both stay selected and rows match both.
4. Click ALL: selection clears and all rows return.
5. At 1440 px: 3 columns. At 390 px: 2 columns. No horizontal scroll (`scrollWidth <= clientWidth`).
6. Confirm the Arrival Area pair grid and T3 conflict controls are unchanged.
7. Confirm AOCC Overview Status filter is unchanged.

- [ ] **Step 5: Update `progress.md`, commit (do not commit live-feed data files)**

## Review Focus

- Previously single-select on the standalone tab; now multi-select. Early + Delayed together must show both groups.
- The ALL count must use `activeFlights.length` and the visible pill `filteredFlights.length`, same as AOCC Overview.
- Status cards with long names must not clip the count pill.
- No theme-token violations and no horizontal scroll at 390 px.
