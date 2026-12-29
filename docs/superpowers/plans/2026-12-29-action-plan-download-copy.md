# Action Plan Download Excel and Copy All Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add "Download Excel File" and "Copy All" options to the Action Plan page, supporting both all-records and filtered scopes.

**Architecture:** New client-side export service using ExcelJS (already installed) and Clipboard API. UI buttons in the existing Action Plan control bar and Actions menu.

**Tech Stack:** React, TypeScript, ExcelJS (dynamic import), Clipboard API.

**Spec:** `docs/superpowers/specs/2026-12-29-action-plan-download-copy-design.md`

## Global Constraints
- No new npm dependencies.
- Use theme tokens (`var(--theme-*)`).
- Do not commit live server data (`src/data/*.json`, `*.jsonl`).
- Preserve existing tests (108 actionPlanExcelImport tests).

## Review Focus
- Empty record set: show "No records to export/copy", do not crash.
- Clipboard unavailable: show error message.
- Filename safe (only alphanumerics, underscores, hyphens).
- Theme compliance scanner passes.

---

### Task 1: Create export service

**Files:**
- Create: `src/services/actionPlanExport.ts`

**Interfaces:**
- Produces: `exportActionPlanExcel(records: ActionPlanRecord[], scope: 'all' | 'filtered', nowMs?: number): Promise<void>`
- Produces: `buildActionPlanTsv(records: ActionPlanRecord[]): string`
- Produces: `buildActionPlanExportFilename(scope, nowMs): string`

- [ ] **Step 1: Write the service file** with ExcelJS dynamic import, column definitions, triggerDownload, TSV builder, filename builder.
- [ ] **Step 2: Typecheck** `npx tsc --noEmit`.
- [ ] **Step 3: Commit.**

### Task 2: Wire UI buttons

**Files:**
- Modify: `src/components/operations/OperationsFollowUpCenter.tsx`

**Interfaces:**
- Consumes: `exportActionPlanExcel`, `buildActionPlanTsv`, `buildActionPlanExportFilename` from `../../services/actionPlanExport`.

- [ ] **Step 1: Add imports.**
- [ ] **Step 2: Add state** `exportingActionPlan: 'xlsx' | 'copy' | null`.
- [ ] **Step 3: Add handlers** `handleDownloadActionPlanExcel(scope)`, `handleCopyActionPlanAll(scope)`.
- [ ] **Step 4: Add "Download Excel" and "Copy All" buttons** in the control bar (all records).
- [ ] **Step 5: Add Actions menu items** "Download Filtered (Excel)" and "Copy Filtered".
- [ ] **Step 6: Typecheck + build + tests.**
- [ ] **Step 7: Commit.**

### Task 3: Add tests

**Files:**
- Create or modify: `src/tests/actionPlanExport.test.ts` (optional; service is pure-ish). Add a smoke test for TSV builder and filename builder.

- [ ] **Step 1: Write test.**
- [ ] **Step 2: Run.**
- [ ] **Step 3: Commit.**

## Execution Handoff

Plan complete. Please review. Which execution approach: Subagent-driven or Native?