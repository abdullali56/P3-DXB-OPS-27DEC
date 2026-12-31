# Arrivals & Departures Feed — Collapsible Filter Toggle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the "Change filters / Hide filters" collapsible toggle to the Arrivals Feed and Departures Feed pages, matching the AOCC Overview behavior.

**Architecture:** Reuse the existing `overviewFiltersOpen` state and `toggleOverviewFilters` function in both panels. Make the localStorage key depend on `isAoccOverview` so overview and feed keep separate state. Default to expanded on feed pages. Render the toggle button unconditionally. Keep the existing grid gate.

**Tech Stack:** React, TypeScript, Tailwind (existing). No new dependencies.

## Global Constraints

- Use theme tokens only; no new npm dependencies.
- Do not change filter grid layout, counts, or selection logic.
- Do not change AOCC Overview behavior.
- Keep existing tests passing.

## Review Focus

- Toggle button must appear on feed pages.
- Grid must collapse when toggled off and expand when toggled on.
- Overview behavior must stay collapsed-by-default.
- Feed behavior must stay expanded-by-default (no regression on load).
- State must not leak between overview and feed (separate keys).

---

### Task 1: ArrivalsPanel — collapsible toggle on feed page

**Files:**
- Modify: `src/components/ArrivalsPanel.tsx` (state init lines ~145-146, toggle button render ~502)

**Interfaces:**
- Consumes: `isAoccOverview` prop (already present).
- Produces: same `overviewFiltersOpen` boolean and `toggleOverviewFilters` (unchanged signatures).

- [ ] **Step 1: Make the localStorage key depend on isAoccOverview and default to expanded on feed**

In `ArrivalsPanel.tsx`, replace:

```ts
const [overviewFiltersOpen, setOverviewFiltersOpen] = useState<boolean>(()=>{ try { return localStorage.getItem('dxb_aocc_arr_filters_open')==='1'; } catch { return false; } });
const toggleOverviewFilters = () => setOverviewFiltersOpen((v)=>{ const n=!v; try { localStorage.setItem('dxb_aocc_arr_filters_open', n?'1':'0'); } catch {} return n; });
```

with:

```ts
const arrFiltersKey = isAoccOverview ? 'dxb_aocc_arr_filters_open' : 'dxb_arr_filters_open';
const [overviewFiltersOpen, setOverviewFiltersOpen] = useState<boolean>(()=>{ try { const v = localStorage.getItem(arrFiltersKey); if (v !== null) return v === '1'; } catch {} return !isAoccOverview; });
const toggleOverviewFilters = () => setOverviewFiltersOpen((v)=>{ const n=!v; try { localStorage.setItem(arrFiltersKey, n?'1':'0'); } catch {} return n; });
```

- [ ] **Step 2: Render the toggle button on feed pages too**

Change `{isAoccOverview && (` to render the button always. Replace the condition with `{true && (` ... actually remove the conditional wrapper so the button always renders:

```jsx
<button type="button" onClick={toggleOverviewFilters} ...>...</button>
```

Keep the inner content and classes unchanged.

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

---

### Task 2: DeparturesPanel — collapsible toggle on feed page

**Files:**
- Modify: `src/components/DeparturesPanel.tsx` (state init lines ~121-122, toggle button render ~873)

**Interfaces:**
- Consumes: `isAoccOverview` prop (already present).
- Produces: same `overviewFiltersOpen` boolean and `toggleOverviewFilters`.

- [ ] **Step 1: Make the localStorage key depend on isAoccOverview and default to expanded on feed**

Replace:

```ts
const [overviewFiltersOpen, setOverviewFiltersOpen] = useState<boolean>(()=>{ try { return localStorage.getItem('dxb_aocc_dep_filters_open')==='1'; } catch { return false; } });
const toggleOverviewFilters = () => setOverviewFiltersOpen((v)=>{ const n=!v; try { localStorage.setItem('dxb_aocc_dep_filters_open', n?'1':'0'); } catch {} return n; });
```

with:

```ts
const depFiltersKey = isAoccOverview ? 'dxb_aocc_dep_filters_open' : 'dxb_dep_filters_open';
const [overviewFiltersOpen, setOverviewFiltersOpen] = useState<boolean>(()=>{ try { const v = localStorage.getItem(depFiltersKey); if (v !== null) return v === '1'; } catch {} return !isAoccOverview; });
const toggleOverviewFilters = () => setOverviewFiltersOpen((v)=>{ const n=!v; try { localStorage.setItem(depFiltersKey, n?'1':'0'); } catch {} return n; });
```

- [ ] **Step 2: Render the toggle button on feed pages too**

Remove the `{isAoccOverview && (` wrapper around the toggle button so it always renders.

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

---

### Task 3: Verify and test

- [ ] **Step 1: Run build**

Run: `npm run build`
Expected: PASS

- [ ] **Step 2: Run aocc overview filter tests**

Run: `npx tsx src/tests/aoccOverviewFilters.test.ts`
Expected: PASS (no regression)

- [ ] **Step 3: Manual check on 390 px**

Open Arrivals Feed and Departures Feed tabs. Confirm toggle button visible, grid collapses/expands, no horizontal overflow (383 vs 390).

---

## Notes

- The `(!isAoccOverview || overviewFiltersOpen)` gate already collapses the grid on feed when toggled off; no change needed there.
- The animation class stays conditional on `isAoccOverview`.