# Action Plan Download Excel and Copy All — Design

## Intent
Add two missing capabilities to the Action Plan page (`OperationsFollowUpCenter`, `action_plan` subtab):
1. **Download Excel File** — export Action Plan records to a `.xlsx` file.
2. **Copy All** — copy Action Plan records to the clipboard.

## Scope decision
- Primary buttons ("Download Excel", "Copy All") operate on **all records**.
- Filtered variants are available in the Actions menu for the currently filtered view.
- No new npm dependencies (reuse `exceljs`, already installed).

## Goals
- Download produces a valid `.xlsx` with a header row and one row per record, using theme-neutral column styling.
- Copy produces tab-separated values (TSV) that paste cleanly into Excel/Sheets.
- Both give clear success/error feedback via the existing `importNotification` banner.
- Cross-browser safe (uses `URL.createObjectURL` + anchor download; clipboard API with fallback).

## Non-goals
- No PDF export (out of scope).
- No changes to import flow or drag-and-drop.
- No changes to data storage or server.

## Approach
- New service `src/services/actionPlanExport.ts` with:
  - `buildActionPlanExportColumns()` returning column definitions.
  - `exportActionPlanExcel(records, scope, nowMs)` async, dynamic-imports `exceljs`, builds workbook, triggers download.
  - `buildActionPlanTsv(records)` returning TSV string.
  - `buildActionPlanExportFilename(scope, nowMs)`.
- UI in `OperationsFollowUpCenter.tsx` action_plan control bar:
  - Add "Download Excel" and "Copy All" buttons (all records).
  - Add Actions menu items "Download Filtered (Excel)" and "Copy Filtered".
- Records source: `enrichedActionPlans` (all) and `filteredPlanItems` (filtered), extracting `.plan`.

## Review focus
- Empty record set must not crash; show "No records to export".
- Clipboard API may be unavailable; show error.
- Filename must be safe (no invalid chars).
- Large record sets (5000+) must not block UI (dynamic import already async; consider chunking not needed).
- Theme compliance: use existing tokens, no raw colors in new UI.