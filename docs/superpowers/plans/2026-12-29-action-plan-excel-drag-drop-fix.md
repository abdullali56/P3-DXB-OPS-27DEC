# Action Plan Excel Drag & Drop Fix Plan

**Goal:** Drag & drop of an Excel file on the Action Plan page works in every browser, not only in the browser where it was tested.

**Problem:** The drop zone was a single `<div>` with `onDragOver` / `onDragLeave` / `onDrop`. This fails in some browsers for these reasons:

1. A drop outside the small drop zone makes the browser open the file in a new tab.
2. `onDragLeave` fires when the pointer moves over a child element. The highlight turns off and the drop is missed.
3. Firefox and some Safari builds expose the dropped file only through `dataTransfer.items`, not `dataTransfer.files`.
4. `dropEffect` was not set, so the cursor did not show "copy".

**Fix (done in `src/components/operations/ActionPlanExcelImport.tsx`):**

- Add a document-level `dragover` and `drop` listener that calls `preventDefault()` when files are dragged. This stops the browser from opening the file.
- Add `onDragEnter` with a depth counter (`dragCounterRef`) so the highlight stays on while the pointer moves over child elements. `onDragLeave` decrements the counter and turns the highlight off only at zero.
- Add `fileFromDataTransfer()`: use `dataTransfer.files[0]` first, then fall back to `dataTransfer.items` (`kind === 'file'`, `getAsFile()`).
- Call `e.stopPropagation()` on drag events and set `dataTransfer.dropEffect = 'copy'`.

**Checks:**

- `npx tsc --noEmit` — pass.
- `npm run build` — pass.
- `npx tsx src/tests/actionPlanExcelImport.test.ts` — 108 passed, 0 failed.

**Manual check still needed:** Open the Action Plan page in two different browsers and drop a real `.xlsx` file on the drop zone. Confirm the preview shows and the file does not open in a new tab.
