# Action Plan Excel Drag & Drop + Multi-File Import Fix Plan

**Goal:** Drag-and-drop of one or many Excel files into the Action Plan import works in every browser, processes every file, and shows per-file status without breaking existing functionality.

**Spec:** User request "DXB OPS: FIX EXCEL DRAG-AND-DROP AND MULTIPLE FILE IMPORT".

## Global Constraints

- No new npm dependencies (ExcelJS already present).
- Use theme tokens only (ThemeComplianceScanner must pass).
- Do not modify live data files (`src/data/*.json`, `*.jsonl`).
- Keep existing tests passing (108 action plan tests).

## Root Causes

1. Document-level `dragover`/`drop` listeners were registered in the bubble phase. A child component calling `stopPropagation()` could prevent the global cancel, so the browser opened the dropped file in a new tab in some browsers. Also, drops landing outside the small drop zone were not handled.
2. `DataTransfer.files` is empty in some browsers at `dragover` time and only populated on `drop`; some browsers expose files only via `DataTransfer.items`. The fallback existed but was not exercised by capture-phase cancellation.
3. Batch import flattened files without per-file feedback, so a single failed workbook looked like a total failure.
4. The import modal (`z-[120]`) rendered below floating tool windows (`z 8000+`), so an open floating window covered the drop zone and intercepted drops.

## Changes

### Task 1: Capture-phase global cancellation
- File: `src/components/operations/ActionPlanExcelImport.tsx`
- Register `dragover`/`drop` listeners with `{ capture: true }` so cancellation runs before any child stops propagation. Only file drags (`types` includes `Files`) are cancelled; internal `text/plain` row drags are untouched.

### Task 2: Multi-file processing with per-file status
- File: `src/components/operations/ActionPlanExcelImport.tsx`
- `handleFiles` already supports `N` files and batch mode. Add `batchFileStatus` state populated per file (ok/failed + message). Render a status list. One failed workbook does not abort the others.

### Task 3: Modal above floating windows
- File: `src/components/operations/OperationsFollowUpCenter.tsx`
- Raise import modal overlay from `z-[120]` to `z-[9999]` so floating tool windows cannot cover the drop zone.

### Task 4: Verification
- Run `npx tsc --noEmit`, `npm run build`, `npx tsx src/tests/actionPlanExcelImport.test.ts`.
- Manual: open Edge, drop 1, 5, and 10 `.xlsx` files; confirm "N Excel files selected", per-file status, and "Import Valid".

## Supported Formats

- `.xlsx`, `.xlsm` (ExcelJS).
- `.xls`, `.xlsb`, `.csv`: rejected with a clear message ("Legacy .xls is not supported. Save as .xlsx" / "Unsupported file type. Use .xlsx or .xlsm."). `.csv` data can be imported via the Paste tab.

## Remaining Limitations

- `.xls`/`.xlsb` not parsed (ExcelJS limitation); convert to `.xlsx`.
- Password-protected or corrupted workbooks are rejected per file without aborting the batch.
- Large workbooks (>10 MB or >5000 rows) are truncated/rejected per existing limits.