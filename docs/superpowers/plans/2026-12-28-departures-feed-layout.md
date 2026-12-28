# Departures Feed Filter Grid and Compact Table Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the standalone Departures Feed match the Arrivals Feed filter style and shrink the table rows. Replace the inline single-select pill bars with the shared fixed filter grid. Remove the hover scale jump on filter buttons. Make the Auto Placard column compact.

**Architecture:** `AoccFilterGrid` (already used on Arrivals and on AOCC Overview Departures) gets a calmer hover and becomes the only Concourse and Status control on standalone Departures. Both already multi-select in state; `toggleConcourse`, `toggleStatus`, `handleSelectAllConcourses` and `handleSelectAllStatuses` stay as they are. The Auto Placard slot buttons in the shared table cell switch from a wrapping row of 8 wide buttons to a fixed 4×2 grid of short buttons. AOCC Overview branches, flights logic, mappings, and other modules do not change.

**Tech Stack:** React 19, TypeScript, Tailwind theme tokens, `tsx` test scripts, Playwright (`playwright-core` + Edge).

**Implementation note (final):** Task 3 shipped as a single-row 8-slot grid (`grid-cols-8 gap-1 w-[188px]`, buttons `h-5`, labels `1`–`8`), not the 4×2 grid. Measured row height is 61 px, the same as before. The Status cell (badge + LIVE TRACK) now sets the height, not Auto Placard. Auto Placard column width dropped from 380 px to 190 px.

**Spec:** This plan. Scope: standalone Departures Feed (`isAoccOverview === false`) in `src/components/DeparturesPanel.tsx`, the shared `AoccFilterGrid`, and their tests.

## Global Constraints

- Change only `DeparturesPanel.tsx`, `AoccFilterGrid.tsx`, and their tests. Do not touch flights data, mappings, filters logic in `resolveDepartureMapping`, AOCC Overview branches, Arrivals, or other modules.
- Theme tokens and existing Tailwind color utilities only. No new CSS colors. `npm run test:compliance` must stay 8/8, and the theme scan in `aoccOverviewFilters.test.ts` / `workspaceHub.test.ts` must stay at 0 violations.
- Standalone Concourse "by Gate" stays gate-only (never stand). Labels stay `Concourse A`, `Concourse B`, `Concourse C`, `Concourse D`, `Concourse F` (`Terminal 2`). Keep the ⭐ Loaded filter and its amber look.
- Multi-select Concourse: selecting two or more concourses shows the union. ALL clears concourse selection and Loaded. Toggling a concourse clears Loaded.
- Multi-select Status: selecting two statuses shows the union (for example Early + Delayed). ALL clears status selection.
- Table has no page horizontal scroll at 1440 px or 390 px. At 390 px the card view stays and the table stays hidden.
- Do not modify `P2-DXB-OPS-23DEC`. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`.

## Review Focus

- Hover a filter chip with a mouse: it changes background/border only. It must not grow, overlap the next chip, or shift the row.
- Select Concourse A, then Concourse F: both stay selected and the table shows A + F flights. Toggle A off: F flights remain.
- Select Status Early, then Delayed: both stay selected and the table shows both statuses. Cancel with ALL.
- Click ⭐ Loaded while a status is selected: only loaded flights show; concourse selection clears; ALL clears Loaded and status.
- Table row with 8 Auto Placard slot buttons and a long gate-conflict badge keeps one compact height and no clipped buttons at 1280 px width.

## Current Findings (measured on 2026-12-28)

- Standalone Concourse filter is an inline wrap bar with 7 pills and single-select `setSelectedConcourses([conc])`. It wraps to 2 lines at 390 px.
- Standalone Status filter is an inline wrap bar with 8 pills and single-select `setSelectedStatuses([st])`. AOCC Overview and Arrivals already use `AoccFilterGrid`.
- Filter pills use `flight-feed-interactive`, whose CSS (`index.css` line 800) adds `transform: scale(1.05)` on hover. Inside a tight grid this causes overlap and row-height jump. `AoccFilterGrid` chips also carry that class.
- Table rows are 61 px tall at 1440 px. Cause: the Auto Placard column (`min-w-[380px]`) holds 8 `Load Flt n` buttons that wrap onto 2 lines.
- Table is 1390 px wide inside a 1390 px wrapper (no horizontal scroll) with 100 visible rows and 142 total flights. Mobile 390 px shows the card list and body width is 390 px.
- `aoccOverviewFilters.test.ts` lines 257–269 currently assert that standalone Departures keeps the old inline bars. Those checks must change with this work.

## Task 1: Shared filter chip hover and multi-select tests

**Files:**
- Modify: `src/components/AoccFilterGrid.tsx`
- Modify: `src/tests/aoccOverviewFilters.test.ts`

**Interfaces:**
- `AoccFilterGrid` props do not change.

- [ ] **Step 1: Update the failing source checks in `aoccOverviewFilters.test.ts`**

Replace the two standalone Departures assertions (lines ~257–269) with:
```ts
assert(
  departuresStandaloneBranch.includes('<AoccFilterGrid') &&
    departuresStandaloneBranch.includes('grid-cols-2 lg:grid-cols-3') &&
    !departuresStandaloneBranch.includes('overflow-x-auto') &&
    departuresStandaloneBranch.includes('⭐ Loaded'),
  'DeparturesPanel standalone Concourse branch uses AoccFilterGrid with grid-cols-2 lg:grid-cols-3, zero overflow-x-auto, and keeps the Loaded toggle'
);
assert(
  departuresStatusStandalone.includes('<AoccFilterGrid') &&
    departuresStatusStandalone.includes('grid-cols-2 lg:grid-cols-3') &&
    !departuresStatusStandalone.includes('overflow-x-auto'),
  'DeparturesPanel standalone Status branch uses AoccFilterGrid with grid-cols-2 lg:grid-cols-3 and zero overflow-x-auto'
);
assert(
  !gridComponentSrc.includes('flight-feed-interactive'),
  'AoccFilterGrid filter chips do not use the scale-on-hover interactive class'
);
```
Add near the multi-select semantics section:
```ts
assert(
  filterDepartures(mockDepartures, ['A', 'Terminal 2']).length === 2,
  'Departures multi-select [Concourse A + Concourse F] returns the union'
);
```
Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`. Expected: FAIL (standalone branches still inline; AoccFilterGrid still has the class).

- [ ] **Step 2: Remove the scale hover from `AoccFilterGrid`**

In `AoccFilterGrid.tsx`, replace `flight-feed-interactive px-2 py-1 ...` on the ALL button and on each option button with `px-2 py-1 ...`. Keep `transition-colors`, `cursor-pointer`, and the existing `focus-visible:ring-2 focus-visible:ring-amber-500` classes. Hover stays `hover:bg-[var(--theme-hover)]` / active `hover:bg-blue-500` or `hover:bg-emerald-500`. This also calms hover on AOCC Overview and Arrivals filter chips with no layout change there.

- [ ] **Step 3: Run the test**

Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`. Expected: the `AoccFilterGrid` check passes; standalone Departures checks still FAIL until Task 2.

## Task 2: Standalone Departures uses `AoccFilterGrid` for Concourse and Status

**Files:**
- Modify: `src/components/DeparturesPanel.tsx` (standalone Concourse branch ~line 975–1040; standalone Status branch ~line 1072–1135)

**Interfaces:**
- Consumes: `AoccFilterGrid`, `concourseCounts`, `concourseLabel`, `concourseTerminalHelp`, `DEPARTURE_CONCOURSES`, `toggleConcourse`, `handleSelectAllConcourses`, `loadedConcourseCounts`, `showLoadedOnly`, `setShowLoadedOnly`, `setSelectedConcourses`, `statusCounts`, `availableStatuses`, `toggleStatus`, `handleSelectAllStatuses`, `activeFlights`, `filteredFlights`.
- Produces: no new exports.

- [ ] **Step 1: Replace the standalone Concourse branch**

Inside the `) : (` branch of the Concourse filter, render:
1. `<AoccFilterGrid title="Concourse (by Gate):" icon={<Building2 ... />} badgeTitle="Filtered strictly by Departure Gate (never by stand) — multi-select enabled" items={DEPARTURE_CONCOURSES.map((conc) => ({ id: conc, label: concourseLabel(conc), count: concourseCounts[conc] || 0, title: `${concourseLabel(conc)}${concourseTerminalHelp(conc)} (${concourseCounts[conc] || 0} departing flights)` }))} selectedIds={selectedConcourses} allCount={activeFlights.length} visibleCount={filteredFlights.length} onSelectAll={handleSelectAllConcourses} onToggleItem={(id) => toggleConcourse(id as DepartureConcourse)} columnsClassName="grid-cols-2 lg:grid-cols-3" accentTone="blue" />`. The grid header is the single `Concourse (by Gate):` badge.
2. Directly under the grid, one right-aligned row with the ⭐ Loaded toggle: `<div className="flex justify-end"><button ... className="transition-colors ..." ...>...</button></div>`. Keep the amber active style, the count pill, and the titles. Replace `flight-feed-interactive ... hover:scale-105 transition-all` on this button with `transition-colors` and no scale.
3. Do not render the old inline ALL/Concourse buttons or the separate `Concourse (by Gate):` badge. Grep the branch after editing: no `setSelectedConcourses([conc])` and no duplicate `Concourse (by Gate):` `<span>` remain.

- [ ] **Step 2: Replace the standalone Status branch**

Inside the `) : (` branch of the Status filter, render:
```tsx
<AoccFilterGrid
  title="Status:"
  icon={<Filter className="w-3.5 h-3.5 text-blue-500" />}
  badgeTitle="Filter departures by flight status (multi-select supported)"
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
  accentTone="blue"
/>
```
Keep the outer wrapper spacing (`pt-1 border-t border-[var(--theme-border)]`). Do not render the old inline Status pills (the single-select `onClick={() => setSelectedStatuses([st])}` call stays only in the AOCC branch if present; grep to confirm no occurrence remains in the standalone branch).

- [ ] **Step 3: Run the test**

Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`. Expected: PASS.

## Task 3: Compact Auto Placard column and row height

**Files:**
- Modify: `src/components/DeparturesPanel.tsx` (table header ~line 1282 and slot cell ~line 1732)

**Interfaces:**
- No logic change: `handleApplyFlightToSlot(flight, slotIdx)`, `getAddedSlotIndices(flight)`, `slotBtnStyles`, and all titles stay.

- [ ] **Step 1: Change the header**

Replace `<th ... min-w-[380px]>Auto Placard (Load Flt 1-8)</th>` with `<th className="py-2 px-2 text-center font-mono font-bold text-amber-500 min-w-[190px]">Auto Placard (1–8)</th>`.

- [ ] **Step 2: Make the slot cell a fixed 4×2 grid**

Replace the cell wrapper and button row:
- `<td className="py-2 px-2 whitespace-nowrap">` keeps padding.
- Inner wrapper becomes `<div className="grid grid-cols-4 gap-1 w-[176px] mx-auto">`.
- Button text becomes `{isLoadedInThisSlot ? `✓${slotNum}` : `${slotNum}`}` with `aria-label` equal to the current `title` text (`Loaded in Slot ${slotNum} (click to unload)` / `Load flight into Slot ${slotNum}`). Keep the `title` attribute too.
- Button classes: replace `px-1.5 py-0.5 ... text-[10px]` with `h-6 px-1 ... text-[10px] font-mono font-bold transition-colors cursor-pointer border text-center` and keep the loaded/active styles and `slotBtnStyles` colors. Remove `transition-all` and `shadow-md`/`ring-1` only if they cause row height change; keep `ring-1 ring-amber-400` for loaded state.
- This applies to both standalone and AOCC Overview tables. AOCC Overview hides the column by default (`showAutoPlacardInAocc` false), so its default behavior is unchanged.

- [ ] **Step 3: Check row height and overflow**

In the browser at 1440 px, open Departures Feed and measure `tbody tr` height. Target ≤ 52 px (was 61 px). Confirm the Auto Placard cell shows 4 buttons per row, 2 rows, and each button is clickable. Confirm no page horizontal scroll.

## Task 4: Verification and commit

**Files:**
- Modify: `progress.md`

- [ ] **Step 1: Run checks**

Run:
- `npx tsx src/tests/aoccOverviewFilters.test.ts` → PASS
- `npx tsx src/tests/gateChangeIndicators.test.ts` → PASS
- `npx tsx src/tests/shiftAndGlobalSearch.test.ts` → PASS
- `npx tsx src/tests/spreadsheetAndNotebook.test.ts` → PASS
- `npm run test:compliance` → 8 passed, 0 failed
- `npx tsc --noEmit` → exit 0
- `npm run build` → exit 0

- [ ] **Step 2: Runtime check (Playwright, dev server 127.0.0.1:3000, Departures Feed tab)**

1. At 1440 px: Concourse filter is a fixed 3-column grid with ALL + 5 concourses and counts. Status filter is a fixed 3-column grid with ALL + 7 statuses and counts. No `overflow-x-auto` in either. Page has no horizontal scroll.
2. Hover a filter chip: bounding box before and after hover is the same (no scale); background changes.
3. Multi-select: click Concourse A and Concourse F. Both show checked; table rows show only A or F; count updates. Click ALL: all rows return.
4. Click ⭐ Loaded: only loaded flights show; concourse clears; click ⭐ Loaded again then ALL.
5. Multi-select Status Early + Delayed: table shows both statuses; ALL clears.
6. Hover a table row: background changes to `--theme-hover`; click opens flight details modal.
7. Auto Placard: row height ≤ 52 px; 4×2 slot grid; click a slot button loads the flight into that slot (and click again unloads).
8. At 390 px: filter grids are 2 columns, no horizontal overflow; card list still shows; table hidden.
9. AOCC Overview tab: Departures panel still uses its 2-column concourse grid and 3-column status grid, with no horizontal scroll. Arrivals Feed tab filters unchanged.
10. Existing pre-existing failures (`gateAndCountdownConsistency.test.ts`, `ek624PagingPlacardRegression.test.ts`) are date-hardcoded and unrelated; note them if they appear.

- [ ] **Step 3: Update `progress.md` (Session 9) and commit**

```bash
git add src/components/AoccFilterGrid.tsx src/components/DeparturesPanel.tsx src/tests/aoccOverviewFilters.test.ts progress.md docs/superpowers/plans/2026-12-28-departures-feed-layout.md
git commit -m "feat: unify Departures Feed filters and compact table rows"
```
Do not stage `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`. Do not push.

## Self-Review

- Spec coverage: filter layout (Task 2), hover style (Tasks 1–2), table density (Task 3), tests (Tasks 1, 4), runtime checks (Task 4).
- Interfaces: `AoccFilterGrid` unchanged; Departures state handlers unchanged; no new exports.
- Review Focus items each map to Task 4 steps 2–7.
- Constraint check: AOCC Overview concourse branch unchanged; its Status uses shared `AoccFilterGrid` whose only change is hover scale removal (no layout change).
