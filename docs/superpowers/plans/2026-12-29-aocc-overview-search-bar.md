# AOCC Overview Search Bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the AOCC Overview search input at least 260-300 px wide on desktop so it is easy to see and use.

**Architecture:** Two class changes in `FilterBar.tsx`: make the search-and-counters group wider on large screens, and give the search wrapper a minimum width. Search logic and all other layout stay the same. A source test guards the classes; a Playwright check measures the real input at 1024, 1280, and 1366 px in dark and light mode.

**Tech Stack:** TypeScript, React, Tailwind classes, tsx tests, Playwright (`playwright-core` + Edge) for the runtime check.

**Spec:** `docs/superpowers/specs/2026-12-29-aocc-overview-search-bar-design.md`

## Global Constraints

- Theme tokens only. No new colors.
- No new npm dependencies.
- Keep the input `aria-label="Search flights"`, placeholder `Search flight, origin, gate...`, search suggestions, counters, and filter behavior unchanged.
- Do not commit `src/data/action-plans.json` or `src/data/gate-change-monitor*.json*`.
- Commit to `main`. Do not push.
- Update `progress.md` in the last task.

## Review Focus

1. The input is at least 260 px wide at 1024, 1280, and 1366 px, in dark and light mode (Task 2 runtime check).
2. The input is fully inside the viewport, the top element at its center is the input, and it does not overlap the counter card or the filters (Task 2 runtime check).
3. The page has no horizontal scroll at the checked widths (Task 2 runtime check).
4. Search behavior still works: typing a flight number opens the suggestion list, and clearing removes it (Task 2 runtime check).
5. The layout classes and unchanged input attributes are guarded by a source test (Task 1 test), and existing layout/search tests still pass.

---

### Task 1: Widen the desktop search area in FilterBar

**Files:**
- Modify: `src/components/FilterBar.tsx` (right group at line 280; search wrapper at line 282)
- Test: `src/tests/aoccOverviewSearchBarLayout.test.ts` (create)

**Interfaces:**
- Consumes: nothing.
- Produces: no API change. `FilterBar` keeps the same props and behavior. On large screens the right group uses `lg:w-[540px] lg:max-w-[58%]`, and the search wrapper uses `sm:min-w-[260px] sm:max-w-md lg:min-w-[290px]`.

- [ ] **Step 1: Write the failing source test**

Create `src/tests/aoccOverviewSearchBarLayout.test.ts`:

```ts
import fs from 'fs';
import path from 'path';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`  PASS: ${name}`);
    passed++;
  } else {
    console.error(`  FAIL: ${name}${detail ? ' -> ' + detail : ''}`);
    failed++;
  }
}

const filterBarPath = 'src/components/FilterBar.tsx';
const src = fs.readFileSync(path.resolve(process.cwd(), filterBarPath), 'utf-8');

check(
  'Right group is wider on large screens',
  src.includes('lg:w-[540px] lg:max-w-[58%]') && !src.includes('lg:w-[420px] lg:max-w-[45%]')
);
check(
  'Search wrapper has a 260px minimum and no small max cap',
  src.includes('sm:min-w-[260px] sm:max-w-md lg:min-w-[290px]') &&
    !src.includes('sm:min-w-[170px] sm:max-w-xs')
);
check(
  'Search input label and placeholder are unchanged',
  src.includes('aria-label="Search flights"') &&
    src.includes('placeholder="Search flight, origin, gate..."')
);
check(
  'Search stays in a single flex row with the counters',
  src.includes('order-2 lg:order-2 flex flex-col sm:flex-row') &&
    src.includes('relative w-full sm:w-auto sm:flex-1')
);

console.log(`=== AOCC OVERVIEW SEARCH BAR LAYOUT TESTS: ${passed} PASSED, ${failed} FAILED ===`);
if (failed > 0) process.exit(1);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx src/tests/aoccOverviewSearchBarLayout.test.ts`
Expected: FAIL — the right group still has `lg:w-[420px] lg:max-w-[45%]` and the wrapper still has `sm:min-w-[170px] sm:max-w-xs`.

- [ ] **Step 3: Change the two class strings**

In `src/components/FilterBar.tsx`:

Line 280, change:

```tsx
<div className="order-2 lg:order-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 lg:flex-none lg:w-[420px] lg:max-w-[45%] lg:justify-end min-w-0 w-full">
```

to:

```tsx
<div className="order-2 lg:order-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 lg:flex-none lg:w-[540px] lg:max-w-[58%] lg:justify-end min-w-0 w-full">
```

Line 282, change:

```tsx
<div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[170px] sm:max-w-xs">
```

to:

```tsx
<div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[260px] sm:max-w-md lg:min-w-[290px]">
```

Do not change anything else in the component. Keep the counter card and input classes as they are.

- [ ] **Step 4: Run the source test and related checks**

Run:
```bash
npx tsx src/tests/aoccOverviewSearchBarLayout.test.ts && npx tsx src/tests/shiftAndGlobalSearch.test.ts && npx tsx src/tests/aoccOverviewFilters.test.ts && npx tsx src/tests/headerNavigationLayout.test.ts && npx tsx src/tests/headerLayoutImprovement.test.ts && npx tsc --noEmit
```
Expected: all pass. If `headerLayoutImprovement.test.ts` or `headerNavigationLayout.test.ts` guards a FilterBar class, update only that guard if it checks the old 420/45% values; report if anything else fails.

- [ ] **Step 5: Commit**

```bash
git add src/components/FilterBar.tsx src/tests/aoccOverviewSearchBarLayout.test.ts docs/superpowers/specs/2026-12-29-aocc-overview-search-bar-design.md docs/superpowers/plans/2026-12-29-aocc-overview-search-bar.md
git commit -m "feat: widen AOCC Overview search on desktop"
```

---

### Task 2: Verify at 1024, 1280, and 1366 px in dark and light mode

**Files:**
- Test: temporary Playwright script under the system temp folder (not committed)
- Modify: `progress.md`

**Interfaces:**
- Consumes: Task 1 layout classes.
- Produces: runtime evidence and a `progress.md` entry. No product code change unless a check fails; if it fails, fix `FilterBar.tsx`, rerun Task 1 Step 4 and Task 2, then commit the fix.

- [ ] **Step 1: Build and start an isolated production server**

Run `npm run build`, then start a background server on `127.0.0.1:3111` with `NODE_ENV=production` and a temp `DXB_OPS_DATA_DIR` (copy `src/data` into the temp folder so live data is shown). Do not touch the server on port 3000 or the real data files. Wait until `http://127.0.0.1:3111` answers.

- [ ] **Step 2: Run the Playwright measurement script**

In the temp folder, write a script that launches Edge with `playwright-core` and opens `http://127.0.0.1:3111`. For each theme (dark first, then click `button[aria-label="Switch to Light Theme"]` and wait 1 second; if needed click `button[aria-label="Switch to Dark Theme"]` to return) and each width `1024`, `1280`, `1366`:
- Set the viewport to that width and height 900.
- Find `input[aria-label="Search flights"]`.
- Check: exists; width `>= 260` px; `left >= 0` and `right <= window.innerWidth`; `elementFromPoint` at the input center is the input; the input box does not overlap the counter card box or the filter group box; `document.documentElement.scrollWidth <= window.innerWidth`.
- Save a screenshot per width and theme in the temp folder.
- At 1366 dark, type `EK` into the input and check the listbox `#flight-search-suggestions` opens; then clear the input with the clear button and check the listbox closes.
- Also check 768 px and 390 px do not break: input visible, width `>= 260`, no horizontal scroll.

Print one PASS/FAIL line per check. Expected: all PASS. If a width fails, adjust only the two class strings in `FilterBar.tsx` (for example raise the right group cap or lower the search minimum) until all pass, rebuild, and rerun.

- [ ] **Step 3: Run the full check set**

Run:
```bash
npx tsx src/tests/aoccOverviewSearchBarLayout.test.ts && npx tsx src/tests/shiftAndGlobalSearch.test.ts && npx tsx src/tests/aoccOverviewFilters.test.ts && npx tsx src/tests/headerNavigationLayout.test.ts && npx tsx src/tests/headerLayoutImprovement.test.ts && npm run test:compliance && npx tsc --noEmit && npm run build
```
Expected: all pass.

- [ ] **Step 4: Update `progress.md`, clean up, and commit**

Add an entry with the spec/plan paths, class changes, measured input widths for 1024/1280/1366 in dark and light mode, the 768/390 checks, the source/test/build results, and any filter wrap seen at 1024. Stop the port 3111 server and delete the temp script, screenshots, and temp data folder. Leave the port 3000 server running.

```bash
git add progress.md src/components/FilterBar.tsx src/tests/aoccOverviewSearchBarLayout.test.ts
git commit -m "docs: record AOCC Overview search bar verification"
```
