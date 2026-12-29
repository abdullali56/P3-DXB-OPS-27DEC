# Print Landscape Orientation Fix Plan

> **For agentic workers:** Execute task-by-task.

**Goal:** Make the Excel workbook print (including Arrivals Sync reports) come out in landscape when the user selects landscape orientation, and default to landscape without manual selection.

**Architecture:** The print windows open a popup document with `@page { size: A4 landscape; margin: 10mm; }`. The 10mm margin and missing body width, plus a synchronous `window.print()` on `window.onload`, meant the print dialog sometimes ignored the landscape rule and stayed portrait. Align the popup CSS with the project standard (margin 0, body width 297mm) and defer `window.print()` with a short timeout so the browser applies the `@page` rule before the dialog opens.

**Tech Stack:** React, TypeScript, existing spreadsheet model.

## Tasks

- [x] Task 1: In `src/utils/arrivalSyncPrint.ts`, change `@page` margin to 0, add `html, body { width: 297mm; }`, and defer print with `setTimeout`.
- [x] Task 2: Apply the same CSS and trigger change to the generic grid print in `src/components/floating/GoogleExcelTool.tsx`.
- [x] Task 3: Run lint, build, and the arrival sync print test.

## Review Focus

- A non-sync sheet still prints with the generic grid layout in landscape.
- The Arrivals Sync report still prints with the clean report layout in landscape.
- The print dialog opens after the `@page` rule is applied so landscape is the default.
