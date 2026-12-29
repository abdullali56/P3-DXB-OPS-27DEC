# Paging Placard Compact Preview Fill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the live and printed Paging Placard use the space freed by the compact header toggle, instead of leaving empty space in the preview.

**Architecture:** Pass a `compactHeader` flag through the live preview and print payload. In `PlacardPreview`, use that flag to move body content to the top and remove vertical centering when the header is hidden.

**Tech Stack:** React, TypeScript, existing `PlacardPreview` and `PlacardPrintService`.

## Global Constraints

- Keep print output and live preview using the same layout logic.
- Do not change saved styling settings.
- Do not change the fixed A4 canvas size.

## Review Focus

- Compact mode must remove empty vertical space in both live preview and print.
- Normal mode must keep the current centered layout.
- Print output must match the live preview.
- The compact toggle must still hide the same four header details.

---

### Task 1: Add the `compactHeader` prop to `PlacardPreview`

**Files:**
- Modify: `src/components/placard/PlacardPreview.tsx`

**Interfaces:**
- Produces: `compactHeader?: boolean` on `PlacardPreviewProps`

- [ ] **Step 1: Add the prop to the interface**

Add `compactHeader?: boolean;` to `PlacardPreviewProps`.

- [ ] **Step 2: Destructure the prop**

Destructure `compactHeader = false` in the component parameters.

- [ ] **Step 3: Use it in the body container**

Update the center body container so compact mode starts at the top:

```tsx
className={`flex-1 flex flex-col ${
  compactHeader
    ? 'justify-start my-0'
    : shouldHideFrontFooter
    ? 'justify-around my-auto'
    : 'justify-center my-auto'
} py-1.5 sm:py-2.5 min-h-0 h-full`}
```

- [ ] **Step 4: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

---

### Task 2: Pass the flag from `PagingPlacardTool`

**Files:**
- Modify: `src/components/placard/PagingPlacardTool.tsx`

**Interfaces:**
- Consumes: `hideHeaderDetails`
- Produces: live preview with `compactHeader={hideHeaderDetails}`

- [ ] **Step 1: Pass it to the live preview**

Add `compactHeader={hideHeaderDetails}` to the `PlacardPreview` in `renderPreviewSection`.

- [ ] **Step 2: Pass it through the print payload**

Update `handlePrint` to include the flag in the payload:

```tsx
const diag = await PlacardPrintService.printPlacard(
  {
    mode: currentMode,
    state: activeState,
    compactHeader: hideHeaderDetails,
  },
  effectiveStylingSettings
);
```

- [ ] **Step 3: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

---

### Task 3: Pass the flag in `GlobalPrintPortal`

**Files:**
- Modify: `src/components/placard/GlobalPrintPortal.tsx`

**Interfaces:**
- Consumes: `printPayload?.compactHeader`

- [ ] **Step 1: Pass it to the print preview**

Add `compactHeader={printPayload?.compactHeader}` to the `PlacardPreview` used for printing.

- [ ] **Step 2: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

---

### Task 4: Verify behavior

- [ ] **Step 1: Run lint and build**

Run: `npm run lint && npm run build`
Expected: PASS

- [ ] **Step 2: Commit**

```bash
git add src/components/placard/PlacardPreview.tsx src/components/placard/PagingPlacardTool.tsx src/components/placard/GlobalPrintPortal.tsx
git commit -m "feat: fill compact preview space when header is hidden"
```

---

Plan complete and saved to `docs/superpowers/plans/2026-12-29-paging-placard-compact-preview-fill.md`. Please review the plan. Does it capture what you want?