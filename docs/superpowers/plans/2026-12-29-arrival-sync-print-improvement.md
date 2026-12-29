# Arrival Sync Print Improvement Plan

> **For agentic workers:** Execute task-by-task.

**Goal:** Make the printed Arrivals Sync report clean and readable instead of dumping the raw spreadsheet grid.

**Architecture:** Detect Arrivals Sync sheets by their `ARRIVAL BUS SYNC` marker in A1. Build a dedicated HTML report with title, filter labels, summary block, real column headers, and data rows. Fall back to the generic grid print for other sheets.

**Tech Stack:** React, TypeScript, existing spreadsheet model.

## Tasks

- [x] Task 1: Create `src/utils/arrivalSyncPrint.ts` with `isArrivalSyncSheet` and `buildArrivalSyncPrintHtml`.
- [x] Task 2: Wire `handlePrintSheet` to use the new helper for Arrivals Sync sheets.
- [x] Task 3: Add `src/tests/arrivalSyncPrint.test.ts` and run it.
- [x] Task 4: Run lint and build.

## Review Focus

- Print of a non-sync sheet still uses the generic grid layout.
- Empty flight rows stop data collection.
- HTML is escaped to avoid injection from cell values.
