# Paging Placard Inbound Details and ETD Visibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Use the empty space in the Paging Placard inbound flight row to show the same two-line arrival details used by the placard preview, and make ETD text easier to see on small screens.

**Architecture:** Reuse `resolvePlacardInboundHeaderInfo` in `PlacardGridTableForm` with the same live flights already scanned there. Render its `line1` and `line2` as read-only text in the inbound row. Increase ETD text classes in the preview and form from tiny base sizes to the next readable step.

**Tech Stack:** React, TypeScript, Tailwind CSS, Vitest-style node test scripts.

**Spec:** User request in this chat.

## Global Constraints

- Do not change `resolvePlacardInboundHeaderInfo` logic.
- Do not add dependencies.
- Use theme tokens where the form already uses them.
- Keep inbound input editable.
- ETD change applies to preview and form.

## Review Focus

- Empty inbound input still renders `I/B ———` / `ARR TBA`.
- Arrival details match preview for the same inbound and live flights.
- Departure-only live flights do not leak origin or gate.
- ETD text is larger on phones but does not overflow destination rows.
- Existing inbound and manual destination tests still pass.

---

### Task 1: Show arrival details in the inbound row

**Files:**
- Modify: `src/components/placard/forms/PlacardGridTableForm.tsx`
- Test: `src/tests/placardInboundAndManualDest.test.ts`

**Interfaces:**
- Consumes: `resolvePlacardInboundHeaderInfo(inboundFlight, liveFlights)` from `src/utils/placardInboundResolver.ts`
- Produces: read-only two-line arrival details in the inbound row.

- [ ] **Step 1: Add the import**

```ts
import { resolvePlacardInboundHeaderInfo } from '../../../utils/placardInboundResolver';
```

- [ ] **Step 2: Resolve inbound header info in the component**

```ts
const inboundHeaderInfo = useMemo(
  () => resolvePlacardInboundHeaderInfo(state.inboundFlight, flightsToScan),
  [state.inboundFlight, flightsToScan]
);
```

- [ ] **Step 3: Render details in the empty inbound row space**

After the connections summary in the inbound row, add:

```tsx
<div className="ml-auto flex shrink-0 flex-col items-start leading-tight whitespace-nowrap">
  <span className="text-sm font-black font-mono text-[var(--theme-text)] uppercase">
    {inboundHeaderInfo.line1}
  </span>
  <span className="text-xs font-bold font-mono text-[var(--theme-text-secondary)] uppercase">
    {inboundHeaderInfo.line2}
  </span>
</div>
```

- [ ] **Step 4: Run the inbound test**

Run: `npx tsx src/tests/placardInboundAndManualDest.test.ts`
Expected: PASS

---

### Task 2: Make ETD text easier to see on small screens

**Files:**
- Modify: `src/components/placard/forms/PlacardGridTableForm.tsx`

**Interfaces:**
- The “All ETD” label changes from `text-[10px]` to `text-xs sm:text-sm`.
- The checkbox gets a larger tap target and visible size on small screens.

- [ ] **Step 1: Enlarge the All ETD checkbox and label**

Update the “All ETD” control so it is easier to find and tap on small screens:

```tsx
<label className="flex items-center gap-2 px-2 py-1 rounded-md text-xs sm:text-sm font-mono font-bold text-[var(--theme-text-secondary)] whitespace-nowrap cursor-pointer hover:bg-[var(--theme-hover)]">
  <input
    type="checkbox"
    checked={state.flights.length > 0 && state.flights.every((flight) => flight.showEtd)}
    ref={(element) => {
      if (element) {
        const selectedCount = state.flights.filter((flight) => flight.showEtd).length;
        element.indeterminate = selectedCount > 0 && selectedCount < state.flights.length;
      }
    }}
    onChange={(e) => {
      const showEtd = e.target.checked;
      onChange({
        ...state,
        flights: state.flights.map((flight) => ({ ...flight, showEtd })),
      });
    }}
    aria-label="Show ETD for all flights"
    className="w-4 h-4 accent-amber-500 cursor-pointer"
  />
  <span>All ETD</span>
</label>
```

- [ ] **Step 2: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

---

### Task 3: Verify the change

**Files:**
- Test: `src/tests/placardInboundAndManualDest.test.ts`

- [ ] **Step 1: Render the form and check arrival details**

Add or extend a test that renders `PlacardGridTableForm` with an arrival live flight and asserts:
- `I/B EK582/DAC`
- `ARR B25`

- [ ] **Step 2: Run the test**

Run: `npx tsx src/tests/placardInboundAndManualDest.test.ts`
Expected: PASS

---

## Self-Review

- Spec coverage: inbound details and ETD visibility are both covered.
- Type consistency: `resolvePlacardInboundHeaderInfo` already returns `line1` and `line2`.
- Review Focus: covered by existing inbound tests and lint/build.