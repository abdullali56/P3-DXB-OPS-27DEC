# Operations Follow-Up & ECC Layout Improvement Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clean up the Operations Follow-Up & ECC page layout, fill the blank ECC GST Audit Logs tab, and remove dead ends and wasted vertical space. Keep every audit, import, filter and Action Plan behavior the same.

**Architecture:** All layout work stays in `src/components/operations/OperationsFollowUpCenter.tsx` (single 4662-line file). Add one small pure helper module `src/utils/eccAuditLogFilters.ts` for log search and filter, so the log view logic is testable without rendering. Add `src/tests/followupEccLayout.test.ts` for source and helper checks.

**Tech Stack:** React 19, TypeScript, Tailwind theme tokens, `tsx` test scripts, Playwright (`playwright-core` + Edge).

**Spec:** This plan. Scope: Follow-Up & ECC page (`activeTab === 'followup'`) and the Action Plan sub-tab inside it. Do not touch the standalone Action Plan tab (`activeTab === 'action_plan'`, `standaloneActionPlan`), the gate change monitor, or other modules.

## Global Constraints

- Change only `OperationsFollowUpCenter.tsx`, the new `eccAuditLogFilters.ts`, and the new test file. Do not change audit rules, Action Plan data, log generation, localStorage keys, or `ECCOperationsService`.
- Theme tokens and existing Tailwind color utilities only. No `text-white`, `bg-slate-*`, `bg-gray-*`, `dark:`, raw hex, or inline style colors in TSX. `npm run test:compliance` must stay 8/8. `ThemeComplianceScanner` on `OperationsFollowUpCenter.tsx` must report 0 violations.
- Keep the standalone Action Plan view identical: `hideActionPlanHeaders`, `standaloneActionPlan` hidden tabs, and all `Action Plan` behavior stay as they are.
- No horizontal page overflow at 390 px, 1280 px, or 1440 px. The page body scrolls inside `.flex-1.overflow-y-auto`.
- Keep both existing dashboard header buttons (`Import Action Plan`, `Re-Evaluate Health`) and all seven `ECC Audit Engine` buttons with the same labels and handlers.
- Do not modify `P2-DXB-OPS-23DEC`. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`. Do not push. Delete `_audit_followup.mjs` before finishing.

## Review Focus

- Open the Logs tab with 250 logs: newest first, all rows render, search and severity chips filter the list, counts update, and the tab no longer shows a blank page.
- Open the Logs tab with 0 logs: short empty state, no crash, header row hidden.
- Open the ECC Audit Engine panel on every sub-tab: it opens under the page header, all 7 audit buttons show, and clicking one still runs the same audit and switches to the right sub-tab as today.
- Open Validation Reports with no report: the card explains the state and has a `Run Full Audit` button that runs `handleRunAudit('FULL')`.
- Dashboard with 0 Action Plan records: the Connection Store Diagnostic Panel shows a short empty state with an `Open Action Plan` button instead of an empty grid. With records, cards render as today.
- Mobile 390 px: no clipped tiles, no overflow, KPI numbers stay readable, Logs mobile cards show severity, time, event, details, and flight/record when present.
- Standalone Action Plan tab (`standaloneActionPlan`): header still hidden, sub-tab bar still hidden, table unchanged.

## Current Findings (measured 2026-12-28, Edge headless, live data)

- No horizontal overflow on any sub-tab at 1440 px or 390 px today.
- **Logs tab is blank.** The sub-tab button exists (`activeSubTab === 'logs'`, badge shows `auditLogs.length` = 250), but there is no `{activeSubTab === 'logs' && (...)}` render block. Measured body: 0 sections, 0 headings, height 1008 px. This is the top defect.
- **Chrome above content is heavy.** At 1440 px the H1 sits at top 290 px. Inside the page, three full-width rows stack before content: title header (≈57 px, title only, no actions), `ECC Audit Engine` toolbar row (≈45 px, toggle alone on the left), then the sub-tab bar. On 390 px the first content card starts around y ≈ 582 px.
- **Dashboard** (`bodyH` 1465 px at 1440; 2954 px at 390) stacks: Engine banner (117 / 266) → Connection Lifecycle Audit Report (232 / 621) → 6 KPI cards (124 / 399) → Action Plan Passenger Source Audit (158 / 436) → Connection Store Diagnostic Panel (110 / 237) → Findings (114 / 160). At 1440×900 the KPI band starts under the fold at y ≈ 855.
  - The engine banner paragraph is 3 lines and its `Re-Evaluate Health` button duplicates `Run Full Audit` in the audit toolbar.
  - Two metric bands sit back to back with different tile styles (`p-3` tinted borders vs `p-4` with progress bars). The second band is cut at the fold.
  - The Connection Store Diagnostic Panel renders an empty grid when there are 0 inbound manifests (110 px of padding and borders).
  - On 390 px the 5-tile lifecycle grid and the 7-tile passenger grid leave an odd tile alone on the last row.
- **Action Plan sub-tab inside Follow-Up** (1440): control bar (61 px) → orphan `RECORDS` label row (15 px) → table. The table is wider than the 1344 px card, so headers truncate (`DESTINA…`, `HCC RE`) and need horizontal scroll. At 390 px the control bar is 99 px and wraps cleanly.
- **TI Data** (300 px at 1440; 478 px at 390): one card with header, 4-button row, textarea. Works, no change needed beyond the header compaction.
- **Validation Reports** (1440): empty state is a bare centered mono line `No active report. Click any "Run Audit" button above…` inside a 112 px card. No Run Audit button is visible above unless the `ECC Audit Engine` accordion is open (closed by default). Dead end.
- **AI Assistant** (1440): header card 74 px, quick diagnostics 52 px, chat box 380 px, prompt bar 64 px. Works, no change needed.
- **Logs data shape:** `ECCAuditLog` = `{ id, eventType: ECCEventType, details, flightNumber?, recordKey?, timestampGst, severity: 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL', meta? }`. `auditLogs` state refreshes through `ECCOperationsService.subscribe`. Stored list is capped at 250.
- `ActionPlanGrid` is a local component inside the same file (line 1241).
- Tests that touch this page: `headerNavigationLayout.test.ts`, `actionPlanArrivalAreaFilter.test.ts`, `actionPlanConnectionDetail.test.ts`, `actionPlanAndEk414Regression.test.ts`. None assert the `RECORDS` label text or the toolbar row.

## Proposed Result (desktop, 1440 px)

```
┌───────────────────────────────────────────────────────────────────────────────────────┐
│ [◈] OPERATIONS FOLLOW-UP CENTER      [ECC Audit Engine ⌄] [Import] [Re-Evaluate]  57→56 │
│ (opening the engine panel shows the 7 audit buttons under this row)                    │
├───────────────────────────────────────────────────────────────────────────────────────┤
│ ECC Health Dashboard │ Action Plan 0 │ TI Data & Telex │ Validation Reports │ Logs 250 │ AI Assistant │
├───────────────────────────────────────────────────────────────────────────────────────┤
│ Dashboard: compact engine strip → lifecycle panel → 6 KPIs → passenger audit →        │
│            connection store (or empty state) → findings                                │
│ Logs:      search + severity chips + event select + count → table (or mobile cards)   │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

## Tasks

### Task 1: Compact page header and audit toolbar

- [ ] Merge the `ECC Audit Engine` toggle into the page header row on the right side (same button, same `aria-expanded` / `aria-controls`, same amber pill style). Remove the separate full-width toolbar row. Render the expandable `#ecc-audit-actions` grid directly under the header row when open. Keep it inside the `hideActionPlanHeaders` hidden wrapper. Keep the notification toast where it is.
- [ ] Keep the 7 audit buttons and handlers unchanged. Keep the grid classes `grid grid-cols-2 md:grid-cols-3 xl:grid-cols-7`.
- [ ] On mobile, let the header wrap to two lines (title, then engine toggle) with no overflow.
- [ ] Expected effect: first content starts about 45 px higher on every sub-tab.

### Task 2: Validation Reports empty state

- [ ] In the `activeSubTab === 'validation_reports'` block, replace the bare empty line with a centered empty state: icon, title `No validation report yet`, one line `Run an audit to evaluate live operational records.`, and a `Run Full Audit` button that calls `handleRunAudit('FULL')`. Keep the existing empty container height reasonable (`py-10`). Do not change the report rendering when `activeReport` is set.

### Task 3: Dashboard cleanup

- [ ] Engine banner: compact padding (`p-3.5`), description `text-[11px]` and `max-w-3xl`, same buttons on the right. Keep the pulsing dot and title text.
- [ ] Lifecycle audit stat tiles: align to the KPI tile style (`p-3.5 rounded-xl`), keep the 5 tinted borders and colors as they are. Add `col-span-2 sm:col-span-1` to the 5th tile (Incorrectly Active) so the 2-column mobile grid has no odd tile.
- [ ] Passenger Source Audit 7-tile grid: add `col-span-2 sm:col-span-1` to the 7th tile (Passenger Totals) for the same reason.
- [ ] Connection Store Diagnostic Panel: when `actionPlanInboundDiagnostics.length === 0`, show one compact empty state (`p-4 rounded-xl border border-dashed border-[var(--theme-border)]`) with text `No Action Plan manifests loaded.` and a button `Open Action Plan` that calls `setActiveSubTab('action_plan')`. Keep the panel header and badge. With records, keep the card grid unchanged.
- [ ] Do not reorder the dashboard sections and do not remove any metric.

### Task 4: Action Plan sub-tab inside Follow-Up

- [ ] Remove the orphan `RECORDS` label row in the Action Plan sub-tab (inside `ActionPlanGrid` or its caller). Move the record count into the control bar: show `Showing {filteredPlanItems.length} of {enrichedActionPlans.length}` as a small mono label right-aligned in the control bar, hidden on `sm` down if it would wrap. Keep the table, filters, sticky stage and empty state unchanged.
- [ ] Add a subtle right-edge fade on the table scroll container only if it needs no JS; otherwise skip. Do not change table column widths or sticky behavior.

### Task 5: ECC GST Audit Logs tab

- [ ] Create `src/utils/eccAuditLogFilters.ts`:
  - `ECC_LOG_SEVERITIES = ['CRITICAL', 'WARNING', 'SUCCESS', 'INFO'] as const` and a matching type.
  - `filterAuditLogs(logs: ECCAuditLog[], opts: { query: string; severity: 'ALL' | ECCLogSeverity; eventType: 'ALL' | string }): ECCAuditLog[]` — case-insensitive match on `details`, `flightNumber`, `recordKey`, `eventType`, `id`; newest first by `timestampGst` string descending, then original order preserved for ties; stable.
  - `getAuditLogSeverityCounts(logs: ECCAuditLog[]): Record<'ALL' | ECCLogSeverity, number>`.
  - `formatAuditEventLabel(eventType: string): string` — replace `_` with spaces, uppercase (e.g. `ACTION_PLAN_IMPORT` → `ACTION PLAN IMPORT`).
- [ ] In `OperationsFollowUpCenter.tsx`, add local state: `logQuery` (string), `logSeverity` (`'ALL'` default), `logEventType` (`'ALL'` default). Use `useMemo` for filtered logs and counts.
- [ ] Render `{activeSubTab === 'logs' && (...)}` as the last sub-tab block, before the closing of the content body:
  - Header card like TI Data: FileText icon, title `ECC GST Audit Logs`, one line `Audit trail of Action Plan, TI, lifecycle and audit events. Newest first.` and right-side chip `{auditLogs.length} of 250 stored`.
  - Control row: search input (`Search details, flight, record, event…`, aria-label), severity chips `All`, `Critical`, `Warning`, `Success`, `Info` with counts from `getAuditLogSeverityCounts`, and an event type `<select>` with `All events` plus the distinct event types present (sorted). Wrap on mobile. Use the same chip style as other sub-tabs.
  - Desktop (`hidden md:block`) table inside a rounded bordered card with `max-h-[60vh] overflow-y-auto overflow-x-auto`: columns GST Time, Severity, Event, Flight, Details, Record. Sticky header. Severity badge colors: CRITICAL `rose`, WARNING `amber`, SUCCESS `emerald`, INFO `sky` using existing Tailwind utilities with `/15` and `/40` borders. `font-mono text-xs`, details cell wraps with `min-w-[320px]`.
  - Mobile (`md:hidden`) cards: severity badge + time on top, event label, details, then flight / record in `text-[10px] text-[var(--theme-text-secondary)]` when present.
  - Empty state card: `p-10 text-center` with `No audit logs match the current filters.`; if `auditLogs.length === 0`, show `No audit logs recorded yet.` and hide the table.
- [ ] Do not add export, clear, or mutation buttons in this tab.

### Task 6: Tests and verification

- [ ] Add `src/tests/followupEccLayout.test.ts` with `assert(name, condition, detail?)` style:
  - Source checks on `OperationsFollowUpCenter.tsx`: a render block for every sub-tab id (`dashboard`, `action_plan`, `ti_data`, `validation_reports`, `logs`, `ai_assistant`); `ECC Audit Engine` toggle is inside the header block (the toolbar comment/row is gone); `Run Full Audit` exists in the Validation Reports empty state; `Open Action Plan` empty state exists for the diagnostic panel; `RECORDS` label is gone; `filterAuditLogs` is imported and used; standalone Action Plan hidden wrappers are intact.
  - Helper tests on `filterAuditLogs`: query matches details/flight/recordKey case-insensitively; severity filter; event type filter; empty query + ALL returns all sorted newest first; `getAuditLogSeverityCounts` totals; `formatAuditEventLabel`.
  - `ThemeComplianceScanner.scanFileContent('src/components/operations/OperationsFollowUpCenter.tsx', source).violations.length === 0`.
- [ ] Run: `npx tsc --noEmit`, `npm run test:compliance`, `npm run build`, `npx tsx src/tests/followupEccLayout.test.ts`, `npx tsx src/tests/headerNavigationLayout.test.ts`, `npx tsx src/tests/actionPlanArrivalAreaFilter.test.ts`, `npx tsx src/tests/actionPlanConnectionDetail.test.ts`, `npx tsx src/tests/actionPlanAndEk414Regression.test.ts`.
- [ ] Playwright check (Edge headless, temp script deleted after): all 6 sub-tabs at 1440 px and 390 px; assert no horizontal overflow; Logs tab shows 250 rows / cards and filters reduce the count; Validation Reports empty state button runs the full audit; ECC Audit Engine opens from the header on every tab; measure H1 top and first section top (should be lower than 290+ ≈ 45 px than before); take screenshots and inspect them.
- [ ] Delete `_audit_followup.mjs`. Update `progress.md` with a new session entry. Commit code, test and plan to `main` (do not push, do not stage the gate-change files).
