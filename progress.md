# Progress — AOCC Overview Schedule column layout

## Session 1 (2026-12-27)
- Read `InboundArrivalTimingBlock.tsx`, the Arrivals Schedule cell (`ArrivalsPanel.tsx` ~1058) and the Departures Schedule cell (`DeparturesPanel.tsx` ~1525).
- Captured Playwright screenshots with Edge at 1440 and 960 (Overview page and Schedule column crop).
- Measured Overview at 1440: Schedule column 178 px wide (158 px content), row height 64 px. At 960: Schedule column 236 px (216 px content). No inner scroll, no cell overflow.
- Wrote findings to `findings.md`.
- Sent three layout options to the user for pick. User picked option B (Departures-style compact line).
- Phase 3: rewrote `table-cell` variant in `InboundArrivalTimingBlock.tsx` as one compact line.
- Phase 4: all checks passed; captured crops in light and dark at 1440 and 960; verified row height 61 px, no overflow.
- Noted: no landed row with ATA in the live feed during the check.

## Session 2 (2026-12-27) — Paging Placard inbound gate
- Repro: inbound `236` gave `I/B EK236/ORD / ARR A11`; GCM shows EK236 arrival on 2026-12-28 gate A4 → A21 (stand A02 → A09); GCM 2026-12-27 arrived flight gate A3 → A11.
- Cause: resolver picked today's arrived flight (stand D04 → A11) over the upcoming 2026-12-28 flight (stand A09 → A21).
- Fix: `src/utils/placardInboundResolver.ts` prefers upcoming arrivals over arrived ones when a flight has multiple date matches.
- Test: added 8b (EK236 upcoming preferred, ARR A21) and 8c (arrived-only pool still prefers today) to `placardInboundAndManualDest.test.ts`.
- Live UI check: Paging Placard inbound 236 preview shows `I/B EK236/ORD` / `ARR A21` (screenshot `aocc-placard-ek236-after.png`).
- Checks: `tsc`, `placardInboundAndManualDest`, `test:compliance`, `placardTests`, `placardGuide`, `flightGateChangeHistory`, `gateAndCountdownConsistency`, `ek624PagingPlacardRegression`, `flightLookupValidation`, `remoteArrivalStandsSync`, `build` — all pass.

## Session 3 (2026-12-27) — Paging Placard uses Live Shift (Auto)
- User correction: inbound resolution must use operational shift windows (Live Shift Auto / filterByShift) to find the current flight arrival from the live feed, not the Gate Change Monitor old arrival gate.
- Fix: `src/utils/placardInboundResolver.ts` now applies `filterByShift(activePool, 'CURRENT', nowMs)` first; falls back to upcoming/arrived pool only when nothing is in the current shift window.
- Test 8b updated to assert the current-shift EK236 (today arrived, gate A11) is selected, not the later-date EK236 (gate A21).
- Live UI check: Paging Placard inbound 236 preview shows `I/B EK236/ORD` / `ARR A11` (current live shift).
- Checks: `tsc`, `placardInboundAndManualDest`, `build` pass; live preview verified.

## Session 4 (2026-12-28) — Charlie CC / CA Arrival Live Feed split
- Added `src/utils/arrivalSubArea.ts`: exact gate classification from live `StandGateStore.arrivalMappings` (C01-C14 = Charlie CC, C16-C23 = Charlie CA; C12A, C15, C15A excluded). Zero-padding only (C1 = C01); suffixes kept (C12A != C12).
- `ArrivalsPanel.tsx`: replaced Charlie button with Charlie CC and Charlie CA in AOCC Overview and standalone Arrivals Feed. Counts, filtering, sorting and Area badges use the split. Saved `Charlie` pref expands to CC + CA.
- Tests: `charlieSubArea.test.ts` (new), `aoccOverviewFilters.test.ts`, `multiAreaFilter.test.ts` updated.
- Checks: `tsc`, `test:compliance` (8/8), `test:remote-stands`, `test:placard`, `test:placard-guide` (50/50), `test:itt` (75/75), `test:flight-lookup`, `build` — pass.
- Runtime (Playwright, mocked feed while upstream returned 500): AOCC Overview CC=2, CA=2, badges Charlie CC/Charlie CA, no grid overflow (664/664); Arrivals Feed CC/CA filter same; legacy saved `['Alpha','Charlie']` migrated to Alpha + CC + CA.
- Runtime (live feed, after upstream recovered): AOCC Overview ALL 206, CHARLIE CC 20, CHARLIE CA 10; selected CC rows all show Charlie CC badge; selected CA rows all show Charlie CA badge; 0 unexpected.

## Session 5 (2026-12-28) — Arrivals Feed Arrival Area pair grid
- `ArrivalsPanel.tsx`: standalone Arrivals Feed Arrival Area filter now uses `grid-cols-2 lg:grid-cols-4` with `STANDALONE_ARRIVAL_AREA_ORDER`: ALL+Alpha, Juliet+H1, Golf+Remote, Charlie CC+Charlie CA, Concourse D+Concourse F, Unmapped. Total Visible sits below the grid. No horizontal scroll. AOCC Overview unchanged.
- Test `aoccOverviewFilters.test.ts`: standalone branch assertion updated to the pair grid.
- Checks: `aoccOverviewFilters`, `charlieSubArea`, `multiAreaFilter`, `test:compliance` (8/8), `tsc`, `build` — pass.
- Runtime (Playwright, live feed): 1440 px shows 4 buttons per row in the requested pair order (scrollWidth 1340 = clientWidth 1340); 390 px shows 2 per row (342 = 342); Total Visible below grid on both; toggle check CC 20 / CA 10; AOCC Overview order unchanged.

## Session 6 (2026-12-28) — Arrivals Feed Status grid
- `ArrivalsPanel.tsx`: standalone Arrivals Feed Status filter now uses `AoccFilterGrid` (same card grid, hover style, counts and multi-select as AOCC Overview). Old inline Status row removed. Arrival Area pair grid, Total Visible and T3 controls unchanged.
- Test `aoccOverviewFilters.test.ts`: standalone Status assertion updated to AoccFilterGrid.
- Checks: `aoccOverviewFilters`, `charlieSubArea`, `multiAreaFilter`, `test:compliance` (8/8), `tsc`, `build` — pass.
- Runtime (Playwright, live feed): Arrivals Feed Status shows 3 columns at 1440 px and 2 at 390 px, no overflow (1340=1340, 342=342). Hover changes card background (rgb(21,27,35) -> rgb(24,43,70)). Multi-select Early 76 + Cancelled 3 = 79 rows; ALL clears (aria-pressed true). AOCC Overview Status grid unchanged.

## Session 7 (2026-12-28) — Notebook.txt polish on Arrivals Feed
- `notebookTextService.ts`: added `starredNoteIds` to notebook storage and `toggleStarredNoteId()`. Favorites now survive reload without marking a note dirty.
- `NotebookTextTool.tsx`: added `embedded` mode. Wrapped grouped toolbar (document actions first, then Notes button + edit/view actions), visible `Notes (N)` drawer toggle, drawer closes on note click, backdrop click and Escape, auto-collapse/hover strip/pin disabled, `Categories` dead filter removed, aria labels on icon-only buttons, UTF-8 footer hidden. Default (floating) mode unchanged.
- `ArrivalsPanel.tsx`: renders `<NotebookTextTool embedded />`, new subtitle, `aria-expanded` on hide button.
- Tests: `spreadsheetAndNotebook.test.ts` (new helper + source checks), `workspaceHub.test.ts`, `test:compliance` (8/8), `tsc`, `build` — pass.
- Runtime (Playwright): embedded toolbar overflow 499=499 at 1440 px aside and 368=368 at 390 px; panel overflow 368=368. Notes drawer opened and closed via note click, Escape and backdrop. Filters show All Pages / Recent / Favorites / Last Modified only. Star survived reload (`starredNoteIds: ["note-handover"]`). Type showed UNSAVED CHANGES, Save showed SAVED. Floating Notebook window still uses the default single-row toolbar.

## Session 8 (2026-12-28) — Notebook.txt compact toolbar (show/hide tools)
- `NotebookTextTool.tsx`: embedded toolbar now defaults to one row: `Save`, `.TXT`, `Notes (N)` and a `Tools` button. `Tools` toggles the full set of buttons (Open, Save As, Undo, Redo, Cut, Copy, Paste, +GST, Find, Mono, Wrap, S/M/L). The choice saves in localStorage key `dxb_notebook_embedded_tools_open`.
- Save, .TXT, the saved/unsaved badge, Notes and Ctrl+S stay available when tools are hidden. Floating Notebook window keeps every button and has no Tools toggle.
- Tests: `spreadsheetAndNotebook.test.ts` (new source checks), `workspaceHub.test.ts`, `test:compliance` (8/8), `tsc`, `build` — pass.
- Runtime (Playwright): collapsed toolbar is 85 px tall (header + one row), order `Save | .TXT | Notes (2) | Tools`, overflow 0 at 1440 px and 390 px; panel overflow 0 at 390 px. Expanded shows 4 rows (165 px), overflow 0. Tools state survives reload both ways. With tools hidden: typing shows `UNSAVED CHANGES`, Ctrl+S shows `SAVED`, Notes drawer opens. Floating Notebook window opens with all buttons and no Tools toggle.

## Session 9 (2026-12-28) — Departures Feed filter grids and compact table
- `DeparturesPanel.tsx`: standalone Departures Concourse and Status filters now use `AoccFilterGrid` (3 columns desktop, 2 mobile, multi-select with checkboxes and counts). ⭐ Loaded toggle stays under the Concourse grid, right-aligned. Removed old single-select inline bars and unused `loadedConcourseCounts`.
- `AoccFilterGrid.tsx`: removed `flight-feed-interactive` from filter chips. Hover now changes color only, with no scale jump. Applies to Departures, AOCC Overview and Arrivals filter grids.
- `DeparturesPanel.tsx` table: Auto Placard column min width 380 → 190 px; slot buttons are a single-row 8-slot grid (`1`–`8`, full text in title and aria-label). Row height stays 61 px; Status cell now sets it.
- Tests: `aoccOverviewFilters.test.ts` updated (grid checks, concourse union A + F, no hover class, compact slot grid). `gateChangeIndicators`, `shiftAndGlobalSearch` (45/45), `spreadsheetAndNotebook`, `test:compliance` (8/8), `tsc`, `build` — pass.
- Runtime (Playwright): Concourse grid 3 cols × 2 rows, Status 3 cols × 3 rows, overflow 0. Chip hover keeps same size. A + F selected → 72 rows, ALL → 100 shown of 137. Early + Delayed → 11 rows. ⭐ Loaded → 4 rows. Slot 1 click loads (`✓1`) and unloads. 390 px: grids 2 cols, no overflow, table hidden. AOCC Overview Status grid 3 cols, zero overflow, Auto Placard column hidden by default.

## Session 10 (2026-12-28) — Auto Placard compact layout
- `DeparturesPanel.tsx` Auto Placard widget: compact root padding and gap; removed widget shadow jump and tile `hover:scale-105`. Each slot tile is now 3 lines: `FLTn` + concourse badge + remove `X` (or `Empty` badge), flight + destination on one line, gate under. Empty tiles show `FLTn`, `Empty`, `—`.
- Added `Slots ⌄/⌃` button in the header. Collapse hides only the slot tiles; header controls stay. State saves in localStorage `dxb_auto_placard_collapsed`, default expanded. Slot load/remove, Clear Slots, inbound flight, Edit in Destination Placard, Added To Placard and `A-/A/A+` work as before.
- Tests: `aoccOverviewFilters.test.ts` added Auto Placard checks (persisted collapse key, no scale hover, no widget shadow jump, flight/destination kept). All prior checks still pass.
- Runtime (Playwright): widget height 136 px expanded (was 194 px), 8 tiles in one row, 73 px tall each; collapsed 54 px. Hover keeps tile size and widget shadow. Collapse state survives reload both ways. Loading slot 6 while collapsed updates Added To Placard to 5 and shows Clear Slots; expanding shows FLT6. Remove FLT6 clears only FLT6. `A+` → 142 px, `A-` → 131 px. Concourse D filter shows 4 amber warning pulses on hidden loaded tiles. 1280 px: height 136 px, overflow 0. 390 px: widget hidden, overflow 0.

## Session 11 (2026-12-28) — Connection Alert Center layout, countdown toggle, Excel/PDF export
- New `src/utils/connectionAlertReport.ts`: `resolveAlertLocation` (moved from the panel, same behavior), `formatAlertCountdown` (HH:mm GST countdown: `in 42m`, `Now`, `Past 55m`, `--`), `buildConnectionAlertReport` (filtered rows, GST timestamp).
- New `src/services/connectionAlertReportExport.ts`: `exportConnectionAlertsExcel` (ExcelJS, 3 metadata rows, header row 4, severity colors, autofilter, frozen header) and `exportConnectionAlertsPdf` (jsPDF landscape A4 + autoTable, footer page number). Both load libraries with dynamic `import()` and download `DXB_Connection_Alerts_YYYY-MM-DD_HHmm.xlsx/.pdf` in GST.
- `ConnectionAlertsPanel.tsx`: header reorganized (title row + actions, direction filter as own row), new `Countdown` ON/OFF toggle saved in localStorage `dxb_connection_alerts_countdown`, `Excel` and `PDF` buttons, countdown chip under the Scheduled time and in mobile cards, 32–36 px tap targets, detail column max 420 px, removed `hover:shadow-xl` and mobile `hover:scale-105`.
- Tests: new `src/tests/connectionAlertCenter.test.ts` (37 assertions). Checks: test pass, `test:compliance` 8/8, `tsc`, `build` pass.
- Runtime (Playwright, live feed, 36 alerts): 1440 px overflow 0, no scale/shadow hover classes, header 167 px, countdown chips shown. Toggle off → chips 0 → reload → still off → Excel has no Countdown column (36 rows); toggle on → chips 36. PDF `%PDF-` 99,968 bytes. Filter Outbound + Critical → Showing 5 of 5, Excel 5 rows with Countdown. Search ZZZZ999 → Showing 0 of 0, PDF 6,011 bytes `%PDF-`. 390 px: 3 equal direction buttons (109 px each), cards 36, overflow 0. 1280 px overflow 0. Console errors 0.

## Session 12 (2026-12-28) — Gate Change Monitor compact banner on every tab
- Cause: `App.tsx` passed `compactInline` only for Overview, Arrivals, Departures and Action Plan. Alerts, Follow-Up & ECC, Control Settings and Chat got the large two-card grid with extra bottom padding.
- Fix: `App.tsx` now always passes `compactInline` to `GateChangeMonitor`, so every tab shows the same one-row banner as the Action Plan page.
- Test: `flightGateChangeHistory.test.ts` checks `App.tsx` uses the compact banner with no per-tab condition.
- Checks: `flightGateChangeHistory`, `connectionAlertCenter`, `tsc`, `build` pass.
- Runtime (Playwright, 33 pending gate changes): Action Plan, Alerts, Follow-Up, Control Settings and Overview all show the 56 px compact banner (0 big cards, overflow 0). 390 px Alerts: banner 154 px, overflow 0, console errors 0.

## Session 13 (2026-12-28) — Alert report matches the screen
- `connectionAlertReport.ts`: report rows now include `afterShift` (`Arrives/Departs after HH:mm`, looked up by normalized flight number) and `countdownTone`. `buildConnectionAlertReport` accepts `afterShiftClockByFlight` (Map or plain object).
- `ConnectionAlertsPanel.tsx`: export passes `afterShiftClockByFlight: afterShiftByFlight`.
- `connectionAlertReportExport.ts`: `After Shift` column appears in Excel and PDF only when a row has it. Countdown text color follows the screen tone (rose now/soon, amber past, muted later); severity colors kept. Many-alert readability: Excel zebra rows, frozen header, auto-filter, landscape fit-to-width print with repeated header row; PDF repeats the header on every page, uses dynamic column widths, and adds `Page X of Y`.
- Tests: `connectionAlertCenter.test.ts` now 49 assertions (after-shift text, countdown tones, export source checks). `test`, `test:compliance` (8/8), `tsc`, `build` pass.
- Runtime (Playwright, 32 alerts, no after-shift alerts in feed): Excel 32 rows, Countdown colors verified (muted later, amber past, rose now/soon), severity color, zebra fill, frozen header, auto-filter `A4:J36`, landscape fit-to-width print titles. PDF 2 pages, `%PDF-`, 89,853 bytes. Console errors 0.

## Session 14 (2026-12-28) — Operations Follow-Up & ECC layout
- Plan: `docs/superpowers/plans/2026-12-28-followup-ecc-layout.md`.
- `OperationsFollowUpCenter.tsx`: moved the `ECC Audit Engine` toggle into the page header row and removed the separate toolbar row (7 audit buttons unchanged, open under the header). Added the missing `logs` sub-tab render block: header, search, severity chips with counts, event type select, table at md+ and cards on mobile. Validation Reports empty state now has a `Run Full Audit` button. Connection Store panel shows an `Open Action Plan` empty state when 0 manifests load. Dashboard engine banner compacted; last lifecycle and passenger tiles span 2 columns on mobile. Removed the orphan `Records` label and added `Showing X of Y` in the Action Plan control bar. Replaced 11 pre-existing hardcoded slate/white classes with theme tokens.
- New `src/utils/eccAuditLogFilters.ts`: `filterAuditLogs`, `getAuditLogSeverityCounts`, `formatAuditEventLabel`, `ECC_LOG_SEVERITIES`. New `src/tests/followupEccLayout.test.ts` (34 assertions).
- Checks: `tsc`, `followupEccLayout` 34/34, `test:compliance` 8/8, `build`, `headerNavigationLayout`, `actionPlanArrivalAreaFilter`, `actionPlanConnectionDetail`, `actionPlanAndEk414Regression` pass.
- Runtime (Playwright, live feed): overflow 0 on all 6 sub-tabs at 1440 and 390 px. First content top 404 px (header row saved about 45 px). Engine toggle opens 7 buttons from the header. Logs tab shows 250 rows, search `EK` -> 213 rows, mobile shows 250 cards. Validation Reports empty button runs Full Audit (FULL badge shows). Dashboard diagnostic empty state shows Open Action Plan. `_audit_followup.mjs` and `_verify_followup.mjs` deleted.

## Session 15 (2026-12-28) — Main screen header layout (minimal)
- Spec: `docs/superpowers/specs/2026-12-28-header-layout-design.md`; plan: `docs/superpowers/plans/2026-12-28-header-layout.md`.
- `Header.tsx`: left section is one row at `lg` (brand, status pill, refresh); status pill is one line (`whitespace-nowrap`); `Next Sync`, `#cycle`, refresh icon, and the SHIFT pill show only at `2xl` (1536 px+); brand title never wraps; outer padding `lg:px-3 xl:px-4 2xl:px-6`. No dividers, no merged clock/shift chip, no button resizing.
- `PWAInstallButton.tsx`: `Install App` / `Install on iOS` labels show only at `2xl`; icon-only below with `title` and `aria-label`.
- New `src/tests/headerLayoutImprovement.test.ts` (20 assertions). Checks: `tsc`, new test 20/20, `test:compliance` 8/8, `build`, `headerNavigationLayout`, `flightGateChangeHistory` pass.
- Runtime (Playwright, Edge): header height 73 -> 63 px at 1024, 1100, 1280, 1440, 1560; status pill one line 27 px; overflow 0 and clipped buttons 0 at 390, 640, 900, 1024, 1100, 1280, 1440, 1560. Simulated install button at 1024 with status `Disconnected`: header 63 px, free space 24 px, fits. At 1560 with install: refresh, SHIFT pill, `#cycle`, and `Install App` text all visible, free space 196 px. 390 and 900 unchanged (55 and 124 px).

## Session 16 (2026-12-29) — Action Plan Excel Drag & Drop: inspected files, design + plan ready
- Checked the 5 attached 29 Dec workbooks. EK files use the 18-column layout (one EK-FZ file has 17 columns, no Remarks). FZ files use a 52-column grouped layout with 5 header rows, merged cells, repeated title rows, Date-string connection times (`1899` epoch), truncated status (`MISCON`, `RUSHCON`) and mixed EK/FZ outbound flights.
- Root cause of the FZ paste problem: `parseRawActionPlanText` maps fixed column positions, so the 52-column FZ paste lands in the wrong fields.
- Wrote design `docs/superpowers/specs/2026-12-29-action-plan-excel-import-design.md` and plan `docs/superpowers/plans/2026-12-29-action-plan-excel-import.md` (Phase 1, Tasks 1-6; Phase 2 paste follow-up stays in Tasks 7-8, not started).
- Phase 1 done with the Native option:
  - Task 1 (`9aab35a`): `src/types/actionPlanImport.ts`, `src/utils/actionPlanWorkbookReader.ts` (ExcelJS only, 10 MB / 5000 row limits, merged-cell header detection, run-start column collapse, required-field ambiguity, reference date).
  - Task 2 (`361c7b2`): `src/utils/actionPlanExcelParser.ts` (row extraction, inherited inbound flight, gate case, `/dd` dates, 1899 Date connection times, status map, warnings/errors).
  - Task 3 (`edc1a86`): `src/utils/actionPlanImportPlanner.ts` (shared planner: `mode: 'always'` for paste, `'confirmed'` for Excel; NEW/UPDATE/DUPLICATE/CONFLICT/INVALID; gate derivation on update; export fingerprint), `ECCOperationsService.importActionPlan` now a thin wrapper, `previewActionPlanImport` added.
  - Task 4 (`f41c35c`): `ECCOperationsService.importActionPlanStagedShared` re-fetches `/api/action-plans`, re-plans, compares `computeImportFingerprint(plan, version)`, and saves with `baseVersion`; stale -> `{ stale: true, snapshot }` with no save; POST 409 maps to stale.
  - Task 5 (`faf79a7`): `src/components/operations/ActionPlanExcelImport.tsx` (drop zone, Browse, Replace/Clear, progress, sheet picker, mapping panel, counters, preview table, update checkbox, `Import Valid`/`Cancel`/`Clear`, stale refresh). `OperationsFollowUpCenter.tsx` import modal now has `Paste Action Plan` / `Drag & Drop Excel` tabs; paste content unchanged.
  - Task 6: checks pass (see below). Runtime verified on an isolated server on port 3100 with a copied data dir and production build (`DXB_OPS_DATA_DIR`), so real `src/data/action-plans.json` stayed untouched (ap-v54, empty).
- Runtime results (Playwright + Edge headless, 23/23 PASS): `.xls` shows `Legacy .xls is not supported. Save as .xlsx and try again.`; EK 18-col preview 3 new -> import `SAVED AND SYNCHRONIZED: 3 new` (ap-v55); re-import same file 0 new / 3 duplicate and `Import Valid` disabled; drag & drop of FZ 52-col workbook previews 2 new -> import ap-v56 with FZ -> EK and FZ -> FZ, gate `C32/C15a`, status `MISCONNECT`, pax 3/7, conn time `01:37`/`00:47`; EK-FZ 17-col previews 1 new and keeps gate `C32/C15a`; second browser context received the records through live sync with no reload; paste tab still imports (`5 new, 1 updated, 1 duplicates prevented`); after server restart API still held 11 records at ap-v58 with the FZ rows; 0 page errors in both sessions.
- New test file `src/tests/actionPlanExcelImport.test.ts` (85 assertions) covers reader, parser, planner, staged commit, UI tab/source checks, and `ThemeComplianceScanner` (0 violations on the new component and `OperationsFollowUpCenter.tsx`).
- Temporary scripts, fixture workbooks, and the isolated data copy were deleted after the run.
- Final checks: `npx tsc --noEmit` pass; `npm run build` pass; `npm run test:compliance` 8/8; `actionPlanExcelImport` 85/85; `eccOperationsTests` pass; `tiActionPlanIntegration` pass; `actionPlanAndEk414Regression` pass.
- Phase 1 status: VERIFIED for Tasks 1-6.
- Phase 2 done (`ce4abd0`, plan Tasks 7-8):
  - New `src/utils/actionPlanHeaderDetection.ts`: shared `detectActionPlanColumns(rows, { collapseAdjacentDuplicates })` with header-row scoring, synonym table, duplicate-claim check, Pax leaf rule and `leafTotalColumn`. `collapseAdjacentDuplicates: true` first collapses runs of equal adjacent labels (clipboard copies merged cells) using the original row, so repeated F copies collapse to the first column but a separate F leaf still claims a second column and becomes ambiguous.
  - `src/utils/actionPlanWorkbookReader.ts` now calls the shared detector; `detectHeaderInGrid` stays as a thin wrapper.
  - New `src/utils/actionPlanDelimitedText.ts`: `splitDelimitedText` (tab first else comma, `"` quoting, `""` doubling, trailing empty rows dropped), `parseActionPlanPastedText` (same sheet parser; returns `null` when no header or when the header band is ambiguous), `shouldUseDetectedPasteLayout`.
  - `OperationsFollowUpCenter.tsx` `handleImportActionPlan` reads pasted text with the shared reader and uses it when the detection says the layout moved (FZ) or when the old parser found 0 rows. Old `parseRawActionPlanText` call, paste textarea, buttons, save flow and messages are unchanged.
  - `actionPlanExcelImport.test.ts` now 104 assertions (Task 7 and Task 8 parts added): FZ clipboard TSV header row index 5 (in this fixture), outbound Flt# 16, F 29 / J 31 / W 32 / Y 33, no columns at 30 or 34, FZ → EK and FZ → FZ rows, conn time 01:37, date 2026-12-29, MISCONNECT, 18-column TSV keeps the old decision, shorthand returns null, quoted tab/comma cells, trailing row drop, split F ambiguity blocks reading (returns null), paste handler and unchanged UI source checks.
  - Task 8 checks: `tsc` pass; `actionPlanExcelImport` 104/104; `eccOperationsTests` 91/91; `tiActionPlanIntegration` 40/40; `actionPlanAndEk414Regression` pass; `test:compliance` 8/8; `npm run build` pass.
  - Runtime (Playwright + Edge headless, 9/9 PASS, isolated production server on port 3100 with copied data dir; real `action-plans.json` stayed ap-v54 with 0 records): FZ clipboard TSV paste saved `SAVED AND SYNCHRONIZED: 2 new` (ap-v55); API and Action Plan screen show `FZ1686 → EK0019` (Y 3, conn 01:37, CONNECT) and `FZ1686 → FZ1839` (Y 7, gate C32/C15a, conn 00:47, MISCONNECT, remarks EK191/30DEC). Re-paste same FZ TSV: `0 new, 2 updated, 2 duplicates prevented`, record count stayed 2 (the existing paste duplicate-update rule counts the duplicate key as updated; no record added). Shorthand sample: `5 new, 1 updated, 1 duplicates prevented`. Official EK 18-col sample: `20 new`. Pasted 18-col TSV: `5 new`. Split-F FZ TSV: shared reader returns null (ambiguous F), old parser path runs (`3 new`, no F guess for FZ1686, no crash). 0 page errors.
- Phase 2 status: VERIFIED for Tasks 7-8.
- Review cleanup (Phase 1 + 2, no behavior change): the Excel tab now lets `readActionPlanWorkbook` produce the `.xls`, type and size errors, so the same checks are not written twice; removed the unused default export of `ActionPlanExcelImport`, the unused `mappedFieldCount` helper and the unused planner `nowMs` option; removed redundant local aliases in the workbook reader. Paste behavior, messages and theme classes are unchanged. Checks after cleanup: `tsc`, `build`, `test:compliance` 8/8, `actionPlanExcelImport` 104/104, `eccOperationsTests` 91/91, `tiActionPlanIntegration` 40/40, `actionPlanAndEk414Regression` pass.
- Real 29 Dec workbook test (5 files from Downloads, isolated production server on 3100 with copied data dir; real data on 3000 stayed ap-v54 with 0 records): the FZ sheets put `Dest` in the second cell of the AB:AC header range, so `parseActionPlanSheet` now reads the rest of the same header label run when the first mapped cell is empty (never into a column mapped to another field). Added 2 test assertions; `actionPlanExcelImport` now 106/106.
  - Drag & drop results: EK 0600-1100 = 9 records; EK 1100-1659 = 138; EK-FZ 1200-1800 = 16; FZ1690 = 5; FZ1XXX 1200-1800 = 33. All validated as NEW with 0 invalid and 0 conflicts.
  - Paste results: FZ1690 = 5 and FZ1XXX = 33, identical keys to drag & drop; EK-FZ = 16, identical. EK 0600-1100 paste = 11 and EK 1100-1659 paste = 140: the old `parseRawActionPlanText` path (kept for the plain 18-column layout) adds 2 footer rows (`Downloaded by`, `Generated Date`) as rows with empty outbound flight (EK0605 / EK0315). This is pre-existing old-parser behavior, not changed by Phase 2.
  - Repeat checks (FZ1XXX): paste same text again = `0 new, 33 updated, 33 duplicates prevented`, count stayed 33; drop same file again = preview Duplicate 33, new 0, `Import Valid` disabled.
  - Real FZ checks: FZ1686 -> EK0019 MAN Y3 01:37; FZ1690 -> EK0358 CGK Y2 -00:06 MISCONNECT; lowercase gate suffixes kept (C32/C15a, C30/C12a); dates 2026-12-29. 0 page errors.
- EK 18-column paste footer fix (`9452ffd`): `parseRawActionPlanText` skips lines that start with `Downloaded by` or `Generated Date`, so tabs in these footer lines no longer create rows with an empty outbound flight. Other paste counts and messages are the same. Test assertions added (actionPlanExcelImport 108/108): legacy EK 18-col TSV returns 3 rows with no empty outbound flight; shorthand parser count unchanged.
  - Real 29 Dec EK workbooks retest (isolated production server on 3100 with copied data dir): EK 0600-1100 paste = `SAVED AND SYNCHRONIZED: 9 new, 0 updated, 0 duplicates prevented`, 9 rows, same keys as drag & drop (9); EK 1100-1659 paste = 138 new, 138 rows, same keys as drag & drop (138); EK-FZ 1200-1800 paste = 16 new, 16 rows, same keys as drag & drop (16); 0 rows with empty outbound flight, 0 page errors. Shorthand sample paste still `5 new, 1 updated, 1 duplicates prevented`; official EK sample paste still 20 new.
- Action Plan clear lock (plan `docs/superpowers/plans/2026-12-29-action-plan-clear-lock.md`, spec `70ccb27`): shared `src/utils/actionPlanClearPolicy.ts` (window 04:00-05:00 and 16:00-17:00 GST, default password `2026`, locked/wrong-password messages, `isActionPlanClearWindowOpen`, `checkActionPlanClear`); `adminAuth.ts` imports the default password; `server.ts` rejects `operation: 'clear'` outside the window with 403 `{ success: false, locked: true, error }` after the 409 baseVersion check, with test-only `DXB_CLEAR_WINDOW_NOW` (bad value falls back to real clock) and `DXB_CLEAR_ADMIN_PASSWORD`; `clearActionPlansShared(updatedBy?, adminPassword?)` sends the password and passes locked/wrong-password messages back; `AdminAuthModal` has `mode: 'one-time'`, `submitLabel`, `onSubmitPassword` with no login/session write; Action Plan page no longer uses `isAdminAuthorized` for Clear; both Clear buttons use the policy, 30-second label timer and one-time prompt.
  - Paging Placard note: the old `Clear Action Plan` button is inside the Action Plan Paste modal, which has no trigger in the current UI. The same locked button was added to the visible Action Plan Connection Preview footer (opened from Paging Placard -> Action Plan -> Load From Action Plan) so users can reach it; layout and print classes were not changed otherwise. Placard has 39 pre-existing print/preview theme violations; this change adds none (asserted in test); `OperationsFollowUpCenter` and `AdminAuthModal` have 0.
  - Unit/server/service/source tests: `src/tests/actionPlanClearLock.test.ts` 37/37 (window edges, password rules, live isolated server 403/200 cases, stale 409 regression, service error pass-through, source and theme checks). Full checks: `npx tsc --noEmit` pass; `npm run build` pass; `npm run test:compliance` 8/8; `followupEccLayout` 34/34; `actionPlanAndEk414Regression` pass; `actionPlanExcelImport` 108/108.
  - Runtime (Playwright + Edge headless, isolated production server on 127.0.0.1:3110 with temp data dir; real data on 3000 untouched; temp scripts/data/fake-clock removed after): locked 14:00 GST - Action Plan 7/7 (locked label, modal text, wrong password shows `Incorrect admin password.` and keeps plans, `2026` clears once, locked again after reload, no `dxb_admin_auth_session`, direct API clear without password 403 and plans kept); Paging Placard 5/5 (locked button, modal, wrong password error, `2026` clears, no session write); open 16:30 GST with browser clock set to match - 4/4 (Action Plan and Placard show unlocked labels and clear with no password prompt).
- AOCC Overview search bar (spec `docs/superpowers/specs/2026-12-29-aocc-overview-search-bar-design.md`, plan `docs/superpowers/plans/2026-12-29-aocc-overview-search-bar.md`, approach 1): in `src/components/FilterBar.tsx` the search + counters group changed from `lg:w-[420px] lg:max-w-[45%]` to `lg:w-[540px] lg:max-w-[58%]`, and the search wrapper from `sm:min-w-[170px] sm:max-w-xs` to `sm:min-w-[260px] sm:max-w-md lg:min-w-[290px]`. Input label, placeholder, search logic, counters, and filter behavior are unchanged.
  - New `src/tests/aoccOverviewSearchBarLayout.test.ts` 4/4 guards the classes and unchanged input. Other checks: `shiftAndGlobalSearch` 45/45; `aoccOverviewFilters` pass; `headerNavigationLayout` 34/34; `headerLayoutImprovement` 20/20; `npm run test:compliance` 8/8; `npx tsc --noEmit` pass; `npm run build` pass.
  - Runtime (Playwright + Edge headless, isolated production server on 127.0.0.1:3111 with copied data; real server on 3000 untouched; temp script/screenshots/data removed): 40/40 checks pass. Input widths: dark 1024 = 312 px, dark 1280 = 291 px, dark 1366 = 291 px; light 1024 = 291 px, light 1280 = 291 px, light 1366 = 291 px. All: inside viewport, input on top, no overlap with counters or filters, no horizontal scroll, placeholder fits. At 1024 the filter chips wrap to a second line (bar height 91 px vs 53 px at 1280/1366). Suggestions open on typing `EK` and close on clear at 1366 dark; 768 px input = 448 px and 390 px input = 370 px, both visible with no horizontal scroll; 0 page errors.

## Checks
- `npx tsc --noEmit` — pass
- `src/tests/connectionAlertCenter.test.ts` — pass (37/37)
- `src/tests/aoccOverviewFilters.test.ts` — pass
- `src/tests/actionPlanConnectionDetail.test.ts` — pass
- `src/tests/flightDetailsActionPlan.test.ts` — pass
- `npm run test:compliance` — 8 passed, 0 failed
- `npm run build` — pass
- Playwright: Overview 1440 (dark/light), 960 (dark/light); row height 61 px; line max 158 px vs 158 px content; 0 cell overflow; 0 inner scroll.

## ITT Bus Control Center — Releases 1–4 (2026-12-30)
- Plan: `docs/superpowers/plans/2026-12-30-itt-bus-control-center.md`. Spec: `docs/superpowers/specs/2026-12-30-itt-bus-control-center-design.md`.
- Releases 1–3 committed earlier (`fa42185`, `427564e`, `ded7c75`). Release 4 commits: Task 9 `d9d2c9c`, Task 11 `90aa01c`, Task 10 `af46a75`.
- Tasks 9–12 delivered:
  - Task 9: `src/utils/ittBusRoutes.ts` (types, GST frequency-grid `nextIttBusDeparture`, `minutesUntil`, `validateIttBusRoutes`), seed `src/data/itt-bus-routes.seed.json` (six routes, all inactive and unverified; copied to runtime file on first save, runtime file not committed), `GET/PUT /api/itt-bus/routes` (supervisor-only PUT, atomic save + read-back, backup once), `IttBusRouteSchedule.tsx` window and `itt_bus_routes` tool registration in all four points.
  - Task 10: `buildIttRushAlert`, `buildIttT2Update`, `buildIttShiftHandover` in `ittBusTeamsMessage.ts`; Copy Rush Alert in rush rows, Copy Alpha Update / Copy Echo Update / Copy T2 Update in the selected trip, Copy Shift Handover in History; clipboard fallback textareas.
  - Task 11: `alpha-to-charlie` and `charlie-to-alpha` filters, `isSupervisorRole` mirror (supervisor or manager; wording only), board chips `Alpha -> Charlie`, `Charlie -> Alpha`, `Terminal 2`; Supervisor badge after threshold and route saves.
  - Task 12: isolated runtime verification (below) and this entry.
- Test counts: `ittBusTrips` 46, `ittBusTripApi` 56, `ittBusMetrics` 35, `ittBusTeamsMessage` 36, `ittBusSettingsApi` 19, `ittBusRoutes` 28, `ittBusRoutesApi` 20, `ittBusWindows` 30, `ittBusWindows` old 19 → 30, workspace hub pass, theme pass, compliance 8/8, `tsc --noEmit` pass, `npm run build` pass.
- Runtime evidence (Edge headless via playwright-core, production build on `127.0.0.1:3112` with temp movements/routes files; port 3000 and real data untouched; temp scripts, screenshots and temp data deleted after): 46/46 UI checks pass, 7/7 restart-persistence checks pass.
  - Live sync: A released BUS-101 `A -> C` with F/J/W/Y 1/2/3/4 (total 10); A and B boards showed ITT-001 with `F 1 · J 2 · W 3 · Y 4` without reload; history excludes In Transit by design and showed ITT-001 after arrival.
  - Arrival on B with escort `KHAN` and note `PAX RUSH TO GATE BY KHAN` reached A board and A history within 3 s; handover confirmed on A showed on B board and history; `BUS_DELAYED` exception note `Runtime delay check` showed in both contexts.
  - Dispatch draft: after close/reopen route, flights, dest and gate stayed; bus number and F/J/W/Y were empty; Copy Teams Update copied `Total Passengers: 10 (F 1 J 2 W 3 Y 4)` to clipboard.
  - Dashboard: Active 0, Released 1, Arrived 1, Total Passengers 10, Completed Transfers 1.
  - T2: `To = Terminal 2` with `EK 583` showed `FLIGHT DETAILS REQUIRE VERIFICATION` and disabled Release; API returned 400 `T2_VERIFICATION_REQUIRED` without `t2Verified` and 400 `T2_FLIGHT_NOT_FZ` for EK outbound. UI T2 release was skipped in that run because `FZ 102` was not in the feed.
  - T2 UI release follow-up (fresh isolated production server on `127.0.0.1:3112`, Edge headless, live departures feed, temp data/scripts/screenshots deleted after; 15/15 PASS): live FZ departure `FZ 001` (flight feed: Terminal 2, STD/ETD 12:40 GST, 31 Dec) cleared the guard and showed the T2 block. Release stayed disabled until all seven checks were ticked, then released bus `T2-01` with EK 523 inbound and F/J/W/Y 0/0/2/8. Server stored ITT-001 `fromArea: 'A'`, `toArea: 'T2'`, `t2Verified: true`, `outboundFlight: 'FZ 001'`. Board showed ITT-001, `Alpha → Terminal 2`, PAX 10 with `F 0 · J 2 · W 0 · Y 8`, T2 Transfers card 1, and the selected detail showed `Bus T2-01 · Alpha → Terminal 2` and `EK 523 / FZ 001`.
  - Settings/routes: non-supervisor PUT settings and routes returned 403 `SUPERVISOR_REQUIRED`; supervisor UI saved thresholds 60/30/20 (`Rush limits not set` and `—` before, count after, `Supervisor` badge); supervisor UI saved route CA to T2 (15 min, 06:00–22:00, 20 min, active, verified) and it showed `Next departure` and `Supervisor`.
  - Restart: trip ITT-001 with cabins, escort, note, Confirmed handover, exception, thresholds 60/30/20 and route CA to T2 all persisted.
  - Contrast: no failures on the four ITT windows in dark and light (canvas-normalised colors, 4.5:1 normal / 3:1 large); screenshots saved per window and deleted with the temp folder.
- Not verified: an In Transit trip in History is excluded by design, so the History part of that check was done after arrival. The T2 UI release was verified in the follow-up check above.

## ITT Bus one-screen (2026-12-30)

- Plan: `docs/superpowers/plans/2026-12-30-itt-bus-one-screen.md`. Spec: `docs/superpowers/specs/2026-12-30-itt-bus-one-screen-design.md`. Approach: Native.
- Task 1 (commit `a5dd21c`): new `src/utils/ittBusPageStore.ts` (request store: `requestIttBusPage`, `peek`, `take`, `subscribe`, `useIttBusPageRequest`); tests 13/13 pass.
- Task 2: `src/components/ittbus/IttBusScreen.tsx` shell with tab bar and three tabpanels (Operations, Dispatch, History); panels switched from `onOpenTool` to `onOpenPage`; `App.tsx` renders the shell for `ITT_BUS_TOOL_ID`; typecheck pass.
- Task 3 (commit `4f620c4`): removed `itt_bus_dispatch` and `itt_bus_history` from `ToolRegistry`, `moduleRegistry`, and `WorkspaceSettingsService` (legacy-id migration to `itt_bus`); `IttBusRouteSchedule.tsx` calls `requestIttBusPage(...)` before `openTool(ITT_BUS_TOOL_ID)`; panels no longer import tool ids. Checks: `ittBusWindows` 57/57, `ittBusPageStore` 13/13, `tsc --noEmit` pass, `npm run build` pass.
- Task 4 (runtime verification): isolated production server on `127.0.0.1:3114` with temp movements/routes files; port 3000 and real data untouched. Playwright + Edge headless, 26/26 checks pass:
  - Hub shows one `ITT Bus Operations` tile and one `ITT Bus Routes & Schedule` tile; no separate Dispatch/History tiles.
  - Shell opens on Operations (live board heading); tabs switch; panels stay mounted (Operations panel gets `hidden`); Dispatch draft (Bus Number) survives a switch to History and back.
  - Release from Dispatch creates `ITT-001` (A -> C, F 0 · J 2 · W 0 · Y 8); Operations board shows `ITT-001`, `Alpha → Charlie`, `J 2` and `Y 8`.
  - Routes & Schedule `Open Dispatch` switches the already-open ITT Bus window to Dispatch with exactly one ITT Bus window; `Open Live Board` reopens it on Operations.
  - No page errors.
- Cleanup: temp server stopped, temp files deleted; port 3000 returns 200 with 4 live trips.
- Not verified: History tab content beyond the tab switch (the tab renders its panel; no history rows were created in this run because the released trip stays In Transit).
