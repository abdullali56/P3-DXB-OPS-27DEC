# Paging Placard Compact Header Toggle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a one-click icon button next to Print that hides the airline code badge, inbound flight display, placard title, and operational remarks in the Paging Placard preview and print output.

**Architecture:** Keep the existing visibility settings unchanged. Add a small local toggle in `PagingPlacardTool` and derive an effective styling object that forces the four header details off when the toggle is on. Use that effective object for preview and print, while the settings panel keeps showing the saved values.

**Tech Stack:** React, TypeScript, lucide-react, existing `PlacardStylingSettings`.

## Global Constraints

- Use theme tokens only; do not add npm dependencies.
- Keep the change limited to the Paging Placard.
- Do not change saved settings unless the user changes them in the settings panel.
- One click must hide all four header details together.

## Review Focus

- The button must sit next to the Print button.
- Hidden mode must affect both live preview and printed output.
- Showing details again must restore the normal preview.
- The button icon and title must make its action clear.
- The toggle must not break the print diagnostic button.

---

### Task 1: Add a pure helper for compact header settings

**Files:**
- Create: `src/utils/placardHeaderVisibility.ts`
- Test: `src/tests/placardHeaderVisibility.test.ts`

**Interfaces:**
- Produces: `applyCompactPlacardHeader(settings, hideHeaderDetails): PlacardStylingSettings`

- [ ] **Step 1: Write the failing test**

```ts
import assert from 'node:assert/strict';
import { applyCompactPlacardHeader } from '../utils/placardHeaderVisibility';
import { DEFAULT_PLACARD_STYLING } from '../types/placard';

const hidden = applyCompactPlacardHeader(DEFAULT_PLACARD_STYLING, true);
assert.equal(hidden.showHeader, false);
assert.equal(hidden.showEmiratesLogo, false);
assert.equal(hidden.showInbound, false);
assert.equal(hidden.showRemarks, false);

const shown = applyCompactPlacardHeader(hidden, false);
assert.equal(shown.showHeader, true);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx src/tests/placardHeaderVisibility.test.ts`
Expected: FAIL with module not found

- [ ] **Step 3: Implement the helper**

```ts
import type { PlacardStylingSettings } from '../types/placard';

export function applyCompactPlacardHeader(
  settings: PlacardStylingSettings,
  hideHeaderDetails: boolean
): PlacardStylingSettings {
  if (!hideHeaderDetails) return settings;
  return {
    ...settings,
    showHeader: false,
    showEmiratesLogo: false,
    showInbound: false,
    showRemarks: false,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx tsx src/tests/placardHeaderVisibility.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/utils/placardHeaderVisibility.ts src/tests/placardHeaderVisibility.test.ts
git commit -m "feat: add compact placard header helper"
```

---

### Task 2: Add the toggle state and effective settings

**Files:**
- Modify: `src/components/placard/PagingPlacardTool.tsx`

**Interfaces:**
- Consumes: `applyCompactPlacardHeader(settings, hideHeaderDetails)`
- Produces: `effectiveStylingSettings: PlacardStylingSettings`

- [ ] **Step 1: Import the helper**

Add the import next to the other local utility imports.

- [ ] **Step 2: Add state**

Add:

```ts
const [hideHeaderDetails, setHideHeaderDetails] = useState(false);
```

- [ ] **Step 3: Derive effective settings**

Add:

```ts
const effectiveStylingSettings = useMemo(
  () => applyCompactPlacardHeader(stylingSettings, hideHeaderDetails),
  [stylingSettings, hideHeaderDetails]
);
```

- [ ] **Step 4: Use effective settings in preview**

Replace `settings={stylingSettings}` in `PlacardPreview` with `settings={effectiveStylingSettings}`.

- [ ] **Step 5: Use effective settings in print**

Replace `stylingSettings` in `handlePrint` with `effectiveStylingSettings`.

- [ ] **Step 6: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

---

### Task 3: Add the icon button next to Print

**Files:**
- Modify: `src/components/placard/PagingPlacardTool.tsx`

**Interfaces:**
- Uses: `hideHeaderDetails`, `setHideHeaderDetails`

- [ ] **Step 1: Add the button**

Place this button immediately before or after the Print button in the `data-placard-area="print-button"` group:

```tsx
<button
  type="button"
  onClick={() => setHideHeaderDetails((value) => !value)}
  className="flex items-center justify-center w-7 h-7 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] transition-colors"
  title={hideHeaderDetails ? 'Show header details' : 'Hide header details'}
  aria-label={hideHeaderDetails ? 'Show header details' : 'Hide header details'}
  aria-pressed={hideHeaderDetails}
>
  {hideHeaderDetails ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
</button>
```

- [ ] **Step 2: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

---

### Task 4: Verify behavior

**Files:**
- Test: `src/tests/placardHeaderVisibility.test.ts`

- [ ] **Step 1: Run helper test**

Run: `npx tsx src/tests/placardHeaderVisibility.test.ts`
Expected: PASS

- [ ] **Step 2: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/components/placard/PagingPlacardTool.tsx
git commit -m "feat: add one-click compact header toggle to paging placard"
```

---

Plan complete and saved to `docs/superpowers/plans/2026-12-29-paging-placard-compact-header-toggle.md`. Please review the plan. Does it capture what you want?