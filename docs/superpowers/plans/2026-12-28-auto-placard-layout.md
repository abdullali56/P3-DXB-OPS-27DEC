# Auto Placard Compact Layout Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Auto Placard widget on the Departures Feed shorter and tidier. Each slot card shows the same data in less height. Empty slots stop taking the same tall space. The user can collapse and expand the slot row, and the choice stays after a reload.

**Architecture:** All work is inside the Auto Placard block of `src/components/DeparturesPanel.tsx` (between `{/* AUTO PLACARD MODULE WIDGET` and `{/* Departure Filters`). Slot data, `handleApplyFlightToSlot`, `handleRemoveSlot`, `handleClearAllSlots`, `handleSetSlotFontSize`, the font size setting, the inbound flight field, the destination placard link and the counters do not change. One new UI state `autoPlacardCollapsed` is saved in localStorage key `dxb_auto_placard_collapsed`. The 8-slot grid and the compact row level slot buttons in the table stay as they are.

**Tech Stack:** React 19, TypeScript, Tailwind theme tokens, `tsx` test scripts, Playwright (`playwright-core` + Edge).

**Implementation note (final):** Expanded height measured 136 px at 1440 px (target ≤ 150 px, was 194 px), 8 tiles in one row at 73 px each. Collapsed height 54 px. The localStorage key check lives in the test against the whole `DeparturesPanel.tsx` source because the state is declared near `showAutoPlacardWidget`, not inside the JSX block.

**Spec:** This plan. Scope: Auto Placard widget in the standalone Departures Feed. AOCC Overview keeps hiding the widget by default (`showAutoPlacardInAocc`).

## Global Constraints

- Change only the Auto Placard block in `DeparturesPanel.tsx` and its tests. Do not change the table, filters, mapping logic, flights data, `handleApplyFlightToSlot`, `handleRemoveSlot`, `handleClearAllSlots`, or `handleSetSlotFontSize`.
- Theme tokens and existing Tailwind color utilities only. Keep the existing yellow inbound input as is. `npm run test:compliance` must stay 8/8. `ThemeComplianceScanner` in `workspaceHub.test.ts` and `spreadsheetAndNotebook.test.ts` must stay at 0 violations.
- Widget stays hidden below `sm` (`hidden sm:block`) and stays hidden on AOCC Overview unless the setting is on.
- Slot font size control (`A-`, `A`, `A+`) still changes flight/destination/gate text sizes in the cards.
- The collapsed state hides only the slot cards row. Header, inbound input, Clear Slots, Edit in Destination Placard and Added To Placard stay visible. Default is expanded.
- No horizontal overflow at 1280 px, 1440 px or 390 px. No page scroll changes.
- Do not modify `P2-DXB-OPS-23DEC`. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`.

## Review Focus

- Collapse, reload: stays collapsed (`dxb_auto_placard_collapsed = '1'`). Header controls still work while collapsed.
- Load a flight into slot 1 while collapsed: Added To Placard and Clear Slots update. Expand: the flight shows in slot 1.
- Click `X` on a loaded slot while other slots hold data: only that slot clears. Clicking the tile does nothing.
- `A+` then `A-`: flight, destination, and gate text change size, and the card does not overflow or change to a second line.
- A slot whose source concourse is hidden by the active filter still shows the amber warning badge and pulse in the compact layout.
- Open the page at 1280 px: header controls wrap cleanly, cards stay inside the panel, no sideways scroll.

## Current Findings (measured on 2026-12-28)

- Auto Placard widget at 1440 px: 1342 px wide × 194 px tall, one header row plus a row of 8 slot cards.
- Loaded cards use 4 stacked rows (flight, destination, gate, `[C]` badge) plus a header, and stretch to the grid row height. Empty cards have the same tall height with one `Empty` word. There is large blank space in every card.
- Cards use `flight-feed-interactive hover:scale-105`, which makes tiles grow and overlap neighbors on hover, and the outer widget uses `hover:shadow-xl`.
- At the user's screenshot width, the header wraps to two rows: title + font size on row 1; inbound flight, Clear Slots, Edit, Added To Placard on row 2.
- 390 px: widget is hidden (`hidden sm:block`), page width equals viewport.

## Proposed Result

Expanded, compact (desktop):

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ✨ AUTO PLACARD [A- A A+]      INBOUND FLT (I/B): [EK0184] [Clear] [Edit →] [✓ Added: 5] [Slots ⌃] │
├──────────────────────────────────────────────────────────────────────────────┤
│ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────┐ ... │
│ │FLT1   [C] X│ │FLT2   [B] X│ │FLT3   [C] X│ │FLT4   [C] X│ │FLT5   [C] X│ │FLT6 Empty│
│ │FZ1749 BEG │ │FZ1405 BUD │ │FZ1795 OTP │ │FZ1015 TLV │ │FZ1303 NQZ │ │      │
│ │C22       │ │B04       │ │C15A      │ │C12A      │ │C17       │ │      │
│ └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────┘ ... │
└──────────────────────────────────────────────────────────────────────────────┘
```

Each tile has 3 lines instead of 5:
1. `FLTn`, source concourse badge `[C]`, remove `X` (or `Empty` badge).
2. Flight number bold + destination code on one line (for example `EK302  PVG`).
3. Gate, muted (`C13`).

Collapsed:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ✨ AUTO PLACARD [A- A A+]      INBOUND FLT (I/B): [EK0184] [Clear] [Edit →] [✓ Added: 5] [Slots ⌄] │
└──────────────────────────────────────────────────────────────────────────────┘
```

Decisions (my call; confirm or correct):
- Keep all 8 tiles visible in expanded mode. Empty tiles keep the same height so the row stays aligned. They show `FLTn`, `Empty` badge, and a muted `—`.
- Collapsed hides the tile row only. The header stays and holds the `Slots ⌄/⌃` toggle. Default expanded.
- Remove the scale hover on tiles and the shadow jump on the widget. Hover only changes the remove `X` color.
- Keep the yellow inbound input and all colors as they are.

## Task 1: Tests for compact layout and collapse

**Files:**
- Modify: `src/tests/aoccOverviewFilters.test.ts`

- [ ] **Step 1: Add the checks**

Extract the Auto Placard block:
```ts
const autoPlacardBlock = (departuresSrc.split('{/* AUTO PLACARD MODULE WIDGET')[1] || '').split('{/* Departure Filters')[0];
assert(autoPlacardBlock.includes('dxb_auto_placard_collapsed'), 'Auto Placard collapse state persists in localStorage');
assert(autoPlacardBlock.includes('autoPlacardCollapsed'), 'Auto Placard has a collapse toggle');
assert(!autoPlacardBlock.includes('hover:scale-105'), 'Auto Placard tiles do not scale on hover');
assert(!autoPlacardBlock.includes('hover:shadow-xl'), 'Auto Placard widget does not jump shadow on hover');
assert(autoPlacardBlock.includes('flightNumber') && autoPlacardBlock.includes('destinationCode'), 'Auto Placard still shows flight and destination');
```
Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`. Expected: FAIL until Tasks 2 and 3.

## Task 2: Compact header and slots

**Files:**
- Modify: `src/components/DeparturesPanel.tsx` (Auto Placard block)

- [ ] **Step 1: Compact the widget shell**

Root div: replace `rounded-xl p-3 sm:p-4 ... shadow-lg hover:shadow-xl transition-all duration-200 ease-in-out flex flex-col gap-3 my-1` with `rounded-xl p-2.5 sm:p-3 border shadow-lg flex flex-col gap-2 my-1` (keep `flight-card-container hidden sm:block` and theme bg/border classes). Keep the header row `flex items-center justify-between flex-wrap gap-2`.

- [ ] **Step 2: Compact each slot tile**

- Grid wrapper: `grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5 pt-2 border-t border-[var(--theme-border)]`.
- Tile classes: remove `flight-card-container flight-feed-interactive p-2 ... shadow-lg hover:scale-105 ... transition-all duration-200 ease-in-out`. Use `rounded-lg border p-1.5 flex flex-col gap-1 min-w-0 transition-colors`. Keep the `hasData` branch (`slotStyles.border slotStyles.bg`) and the empty branch (`bg-[var(--theme-card)] border-[var(--theme-border)]`).
- Top row: `flex items-center justify-between gap-1 text-[10px] font-mono`. Left side: `FLT{n}` plus, when `hasData`, the source concourse badge (`[C]`) moved up here. Right side: remove `X` button (loaded) or `Empty` badge (empty).
- Loaded body:
  - Line 2: `flex items-baseline gap-1 min-w-0 font-mono` with flight number (`slotFontConfig.flight`, truncated) and destination (`slotFontConfig.dest text-amber-500`, truncated).
  - Line 3: `flex items-center justify-between gap-1` with gate (`slotFontConfig.gate truncate`) and, if needed, a compact hidden-by-filter warning icon (`⚠` amber) with the existing title text.
  - The source concourse badge keeps the existing title text (`Loaded from Concourse X` / hidden warning) and amber warning classes. Its `ml-0` because it is now in the top row.
- Empty body: one muted line `<div className="text-[var(--theme-text-secondary)] italic text-[10px] font-mono">—</div>`.
- Keep `slotFontConfig` and the `hasData` data logic unchanged. Remove the separate gate row and badge row that the old layout used.

- [ ] **Step 3: Run tests**

Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`. Expected: the compact layout checks pass; collapse checks still fail until Task 3.

## Task 3: Collapse / expand toggle

**Files:**
- Modify: `src/components/DeparturesPanel.tsx` (Auto Placard block and state near `showAutoPlacardWidget`)

- [ ] **Step 1: Add state**

Near `showAutoPlacardWidget`:
```ts
const [autoPlacardCollapsed, setAutoPlacardCollapsed] = useState<boolean>(() => {
  try {
    return localStorage.getItem('dxb_auto_placard_collapsed') === '1';
  } catch {
    return false;
  }
});
const toggleAutoPlacardCollapsed = () => {
  setAutoPlacardCollapsed((prev) => {
    const next = !prev;
    try {
      localStorage.setItem('dxb_auto_placard_collapsed', next ? '1' : '0');
    } catch {
      // Storage may be unavailable; the toggle still works for this session.
    }
    return next;
  });
};
```

- [ ] **Step 2: Add the toggle button at the end of the header controls**

```tsx
<button
  type="button"
  onClick={toggleAutoPlacardCollapsed}
  aria-expanded={!autoPlacardCollapsed}
  aria-label={autoPlacardCollapsed ? 'Show Auto Placard slots' : 'Hide Auto Placard slots'}
  title={autoPlacardCollapsed ? 'Show slots' : 'Hide slots'}
  className="flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono font-bold transition-colors cursor-pointer bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)]"
>
  <span>Slots</span>
  {autoPlacardCollapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
</button>
```

- [ ] **Step 3: Hide the grid when collapsed**

Render the slot grid only when `!autoPlacardCollapsed` (`{!autoPlacardCollapsed && (<div className="grid ...">...</div>)}`). Do not render a border line in collapsed state. Keep everything else mounted so load, clear and font-size actions keep working.

- [ ] **Step 4: Run tests**

Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`. Expected: PASS.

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

1. At 1440 px: measure the Auto Placard widget height. Target ≤ 150 px expanded (was 194 px). Check 8 tiles sit in one row, equal height. Loaded tiles show 3 lines; empty tiles show `FLTn`, `Empty`, `—`.
2. Hover a loaded tile: size does not change (no scale). Hover the widget: shadow does not change.
3. Click `Slots`: tile row hides; header controls stay; widget shrinks by the tile row height. Reload: still collapsed. Click `Slots` again: expanded. Reload: expanded.
4. Collapsed, click a slot button in a table row (for example slot 6): Added To Placard increases and Clear Slots appears. Expand: the flight shows in FLT6.
5. Click `X` on FLT1: only FLT1 clears. Click `Clear Slots`: all slots empty.
6. `A+` and `A-`: text size changes; tiles stay same height and do not wrap to extra lines.
7. Select a concourse filter that hides a loaded slot's source concourse: the compact tile shows the amber `⚠` badge with the existing title.
8. At 1280 px: no horizontal overflow; header wraps cleanly; tiles fit inside the widget.
9. At 390 px: widget is still hidden; page width equals viewport.
10. AOCC Overview tab: Auto Placard widget still hidden by default; table and filters unchanged.

- [ ] **Step 3: Update `progress.md` (Session 10) and commit**

```bash
git add src/components/DeparturesPanel.tsx src/tests/aoccOverviewFilters.test.ts progress.md docs/superpowers/plans/2026-12-28-auto-placard-layout.md
git commit -m "feat: compact Auto Placard cards and add collapse toggle"
```
Do not stage `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`. Do not push.

## Self-Review

- Spec coverage: compact tiles (Task 2), collapse toggle (Task 3), tests (Tasks 1, 4), runtime checks (Task 4).
- Interfaces: no new exports or props; one localStorage key `dxb_auto_placard_collapsed`.
- Review Focus items map to Task 4 steps 1–8.
- Constraint check: colors use existing utilities/tokens; yellow inbound input untouched; anchor data handlers untouched.
