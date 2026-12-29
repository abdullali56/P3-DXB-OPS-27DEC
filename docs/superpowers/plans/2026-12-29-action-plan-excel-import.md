# Action Plan Excel Drag & Drop Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Drag & Drop Excel import to the Action Plan modal that reads both the 18-column EK layout and the 52-column merged FZ layout, previews the result, and saves through the existing shared Action Plan store.

**Architecture:** New pure modules read the workbook with ExcelJS (already bundled), detect headers by name, build staging records, and classify them with the same validation and duplicate key as `importActionPlan`. The service gets a staged-import method that re-fetches the server snapshot and re-plans before commit. The modal gets a second tab; paste stays as it is.

**Tech Stack:** React 19, TypeScript, Tailwind theme tokens, ExcelJS 4.4 (client), Express (existing `/api/action-plans` endpoints), `tsx` test scripts.

**Spec:** `docs/superpowers/specs/2026-12-29-action-plan-excel-import-design.md`

## Global Constraints

- Do not modify: `parseRawActionPlanText` (Phase 2 only adds a routing choice in front of it; its code stays the same), the paste textarea and sample buttons, `Run ECC Import & Validate`, Paging Placard layout/printing or its paste form, ITT Bus math, Live Arrivals/Departures, Flight Routing Manager, Gate Mapping, Chat, Themes, nav, Floating windows.
- Theme tokens only in TSX: `ThemeComplianceScanner` must report 0 new violations. No `slate`/`gray`/`white`/`black`, `dark:`, raw hex, inline colors.
- No new npm dependencies. ExcelJS only.
- Never run macros or formulas: read `cell.value` only (a formula cell uses its cached `result`).
- Never use passenger names or PNRs. No PII fields are read.
- Never commit the real shift workbooks or `src/data/gate-change-monitor*.json*`.
- Supported extensions: `.xlsx`, `.xlsm`. Reject `.xls` with a clear message.
- Limits: 10 MB file, 5,000 data rows.
- Existing paste import counts and messages must stay the same.
- Commands: `npx tsc --noEmit`, `npm run test:compliance`, `npx tsx src/tests/<file>.test.ts`, `npm run build`.

## Review Focus

- A legacy `.xls` or renamed `.xls` file dropped in: the operator sees a clear reject message, not a crash.
- FZ `Conn Time` cells are Date strings (`Sat Dec 30 1899 01:37:00 GMT+0000`) or short (`0:32`, `-0:06`): preview shows `01:37`, `00:32`, and `-00:06` with a warning, never `NaN` or `Invalid Date`.
- Merged ranges repeat a title or `Zeus` banner across data columns: reader fills merge masters but extraction drops title/footer/banner rows, so no row gets a title as a flight.
- Two operators import at the same time, or one edits a gate while the preview is open: the second commit is blocked, nothing is overwritten, and the preview refreshes.
- FZ inbound with an FZ outbound on the same sheet: outbound keeps `FZ`, never becomes `EK`.
- An FZ file drops or adds a column in the `Pax` block, or has a `Pax` total next to `F/J/W/Y`: the preview blocks and asks the operator to pick the column. It never fills a cabin class or `paxCount` from a `Pax` heading or total.

---

### Task 1: Shared types and workbook reader

**Files:**
- Create: `src/types/actionPlanImport.ts`
- Create: `src/utils/actionPlanWorkbookReader.ts`
- Test: `src/tests/actionPlanExcelImport.test.ts` (new file, parts 1)

**Interfaces:**
- Produces (in `src/types/actionPlanImport.ts`):
  - `type ActionPlanField = 'inboundFlight' | 'sta' | 'etaAta' | 'inboundBayGate' | 'origin' | 'outboundFlight' | 'std' | 'etdCtd' | 'outboundBayGate' | 'destination' | 'classF' | 'classJ' | 'classW' | 'classY' | 'bags' | 'connTime' | 'statusText' | 'remarks'`
  - `interface ActionPlanColumnMap` — one `number` per field above (`-1` = not mapped)
  - `interface ActionPlanSheet { name: string; headerRowIndex: number; headerRows: string[][]; rows: string[][]; rowNumbers: number[]; columns: ActionPlanColumnMap; ambiguousFields: ActionPlanField[]; leafTotalColumn?: number; score: number }` (`leafTotalColumn` is a leaf `PAX`/`TOTAL`/`PAX TOTAL` column used for a warning only)
  - `interface ActionPlanWorkbookReadResult { sheets: ActionPlanSheet[]; referenceDate?: string; warnings: string[]; error?: string }` (`referenceDate` is `YYYY-MM-DD`)
- Produces (in `src/utils/actionPlanWorkbookReader.ts`):
  - `async function readActionPlanWorkbook(buffer: ArrayBuffer, fileName: string): Promise<ActionPlanWorkbookReadResult>`
  - `const MAX_EXCEL_FILE_BYTES = 10 * 1024 * 1024`
  - `function isSupportedExcelFileName(name: string): boolean` (`.xlsx` / `.xlsm`, case-insensitive)
  - `function detectWorkbookReferenceDate(sheetNames: string[], allText: string): string | undefined`

- [ ] **Step 1: Write the failing test.** Add helpers in `src/tests/actionPlanExcelImport.test.ts` that build workbooks with ExcelJS `new ExcelJS.Workbook()` + `wb.xlsx.writeBuffer()` and use the same `assert(name, cond, detail?)` style as `headerLayoutImprovement.test.ts`.

```ts
const ek18 = await buildOfficial18ColWorkbook();   // 18 headers in row 3, title row 1, 2 data rows + footer rows
const fz52 = await buildFzGroupedWorkbook();        // 3 title rows, 'Zeus' banner, 5 header rows with merges, 2 data rows
const ekFz17 = await buildEkFz17ColWorkbook();      // no Remarks column, gate 'C32/C15a'
assert('Sheet with ACTION PLAN heading is the first candidate', ekResult.sheets[0].name === 'Action Plan');
assert('18-col columns map inbound to col 0 and outbound to col 5', sheet.columns.inboundFlight === 0 && sheet.columns.outboundFlight === 5);
assert('18-col remarks maps to col 17', sheet.columns.remarks === 17);
assert('FZ grouped sheet maps outbound Flt# to the second Flt# column (16)', fzSheet.columns.outboundFlight === 16);
assert('FZ grouped sheet maps Remarks after Status (47) and Dest (27)', fzSheet.columns.remarks === 47 && fzSheet.columns.destination === 27);
assert('EK-FZ 17-col sheet maps remarks to -1', ekFzSheet.columns.remarks === -1);
assert('FZ workbook reference date comes from Generated Date/or title', fzResult.referenceDate === '2026-12-29');
assert('Merged header copies collapse to one field (no duplicate claims)', fzSheet.ambiguousFields.length === 0);
assert('FZ Pax group heading is not mapped to any field', fzSheet.columns.classF === 29 && fzSheet.columns.classJ === 31 && fzSheet.columns.classW === 32 && fzSheet.columns.classY === 33);
assert('FZ merged F (cols 29-30) collapses to its master column 29', fzSheet.columns.classF !== 30);
const noLeafY = await buildFzWorkbook({ dropLeafLabel: 'Y' });
const noLeafYSheet = (await readActionPlanWorkbook(noLeafY, 'fz.xlsx')).sheets[0];
assert('Missing leaf label Y makes classY ambiguous, not guessed', noLeafYSheet.ambiguousFields.includes('classY') && noLeafYSheet.columns.classY === -1);
const leafTotal = await buildFzWorkbook({ leafTotalColumn: 34 });
const leafTotalSheet = (await readActionPlanWorkbook(leafTotal, 'fz.xlsx')).sheets[0];
assert('A leaf Pax/Total column is not mapped to any cabin', leafTotalSheet.columns.classF === 29 && leafTotalSheet.columns.classY === 33 && !Object.values(leafTotalSheet.columns).includes(34));
const duplicateF = await buildFzWorkbook({ splitF: true });
assert('Two separate F merge ranges make classF ambiguous', (await readActionPlanWorkbook(duplicateF, 'fz.xlsx')).sheets[0].ambiguousFields.includes('classF'));
assert('.xls is rejected', (await readActionPlanWorkbook(new ArrayBuffer(8), 'old.xls')).error?.includes('Legacy .xls') === true);
assert('Empty buffer gives an error, not a throw', (await readActionPlanWorkbook(new ArrayBuffer(0), 'a.xlsx')).error !== undefined);
```

The fixture copies the 29 Dec FZ file as read from its attachment text. 0-based columns: inbound `Flt#` 0 (merged 0-1), `STA` 2, `ETA` 4-6, `LTA` 9-11, inbound `Bay/Gate` 12-13, `Org` 14-15, outbound `Flt#` 16-17, `STD` 18, `ETD` 20-22, `AIRBORNE` 21-24, outbound `BAY/GATE` 25-26, `Dest` 27-28, `Pax` group 29-33 (`F` 29-30, `J` 31, `W` 32, `Y` 33), `Bags` 36-39, `Conn Time` 40-43, `Status` 44-45, `Remarks` 47-49. Rows: 3 title rows at the top, `LTA:` row, then the header band (group `Pax` above the leaf labels), then data. The reader must not rely on these numbers; the tests compare against the fixture's own `FZ_COLS` constants. The leaf labels `F`, `J`, `W`, `Y` are the only thing that selects a cabin column; if a physical column in the header band has no label, it is not a candidate. Add tests that a copy of the real file (if a developer has one) maps to the same `FZ_COLS`; do not commit the file.

- [ ] **Step 2: Run test to verify it fails.** `npx tsx src/tests/actionPlanExcelImport.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement types and reader.**
  - `isSupportedExcelFileName`: return false for `.xls` (only `.xlsx`, `.xlsm`); caller produces the message `Legacy .xls is not supported. Save as .xlsx and try again.`
  - `readActionPlanWorkbook`: check size (`buffer.byteLength > MAX_EXCEL_FILE_BYTES` → error `File is larger than 10 MB.`), extension, then `const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buffer);` inside try/catch → error `The workbook could not be read. It may be corrupted or password protected.`
  - Sheet cells: `const v = cell.isMerged && cell.master ? cell.master.value : cell.value;` convert with a local `cellText(v)` (formula → `v.result`, richText join, Date → `toISOString()`, hyperlink → `v.text`, number → `String(v)`, null → `''`), trim.
  - Header detection per worksheet: read grid rows 1-30; score each row by count of recognized labels using the synonym table from the spec (`INBOUNDFLT`, `FLT#`, `STA`, `ETA/ATA`, `ETA`, `LTA` (ignore), `BAY/GATE`, `ORG`, `ORIGIN`, `STD`, `ETD/ATD`, `ETD`, `AIRBORNE` (ignore), `DEST`, `DESTINATION`, `F`, `J`, `W`, `Y`, `BAGS`, `CONN TIME`, `STATUS`, `REMARKS`). Header row = best row with count ≥ 5.
  - `headerRows` = that row plus up to 4 rows below while they contain ≥ 2 header tokens; build per-column label = first non-empty recognized label from headerRows top-down. A label that is blank in every header row is `''`.
  - Mapping rules: `inboundFlight` = `INBOUNDFLT` or first of two `FLT#` columns; `outboundFlight` = `OUTBOUNDFLT` or second `FLT#`; `inboundBayGate` = first `BAY/GATE`; `outboundBayGate` = second `BAY/GATE`; duplicate claims push the field into `ambiguousFields`. `headerRowIndex` is 0-based; data starts at the next row after the last header row. Sheet `rows` hold raw text; `rowNumbers` hold 1-based Excel rows.
  - **Pax columns (no guessing):** `PAX` is a group heading, never a field. Map `classF`, `classJ`, `classW`, `classY` only from the leaf labels `F`, `J`, `W`, `Y` on the deepest header row. Each leaf label counts once per merge range: take the range's master column (`cell.master` / merge start), so `F` merged over 29–30 maps to column 29. A leaf label that is absent, or present on two separate merge ranges, sets that field to `-1` and adds it to `ambiguousFields`. A numeric column under the `PAX` group with no leaf label is ignored and never mapped to a cabin field. `TOTAL`/`PAX TOTAL` leaf columns, if any, are `-1` for all cabin fields; keep their index only as optional cross-check input. No fallback fills a missing cabin column.
  - `score` = header label count + 10 if any top-30 cell contains `ACTION PLAN`.
  - `referenceDate`: look for `Generated Date\s*:\s*(\d{2})-(\d{2})-(\d{4})` in any sheet name/text; else `(\d{1,2})(JAN|FEB|...|DEC)` in sheet names; else undefined. Year is 4 digits from the first form.
  - Limit: truncate at 5,000 data rows and add warning `Only the first 5000 rows were read.`

- [ ] **Step 4: Run test to verify it passes.** `npx tsx src/tests/actionPlanExcelImport.test.ts` → all Task 1 assertions PASS; `npx tsc --noEmit` passes.

- [ ] **Step 5: Commit.**

```bash
git add src/types/actionPlanImport.ts src/utils/actionPlanWorkbookReader.ts src/tests/actionPlanExcelImport.test.ts
git commit -m "feat: add Action Plan workbook reader with header detection"
```

---

### Task 2: Record extraction and normalization

**Files:**
- Modify: `src/types/actionPlanImport.ts` (add staging types)
- Create: `src/utils/actionPlanExcelParser.ts`
- Test: `src/tests/actionPlanExcelImport.test.ts` (parts 2)

**Interfaces:**
- Produces (in `src/types/actionPlanImport.ts`):
  - `type ActionPlanSourceFormat = 'EK → EK' | 'EK → FZ' | 'FZ → EK' | 'FZ → FZ' | 'OTHER'`
  - `type ActionPlanImportOrigin = 'EXCEL' | 'PASTE'`
  - `interface ActionPlanStagingRecord { origin: ActionPlanImportOrigin; sheetName: string; rowNumber: number; record: Partial<ActionPlanRecord>; errors: string[]; warnings: string[]; formatLabel: ActionPlanSourceFormat }`
- Produces (in `src/utils/actionPlanExcelParser.ts`):
  - `interface ParseActionPlanSheetOptions { referenceDate: string; sheetName?: string }`
  - `function parseActionPlanSheet(sheet: ActionPlanSheet, options: ParseActionPlanSheetOptions): ActionPlanStagingRecord[]`
  - `function normalizeExcelTime(raw: string): { time: string; warning?: string } | null`
  - `function normalizeExcelConnTime(raw: string): { connTime: string; connectionMinutes?: number; warning?: string } | null`
  - `function mapActionPlanStatus(raw: string): string`

- [ ] **Step 1: Write the failing test** in the same test file.

```ts
const staging = parseActionPlanSheet(ekSheet, { referenceDate: '2026-12-29' });
assert('Blank inbound row inherits inbound flight EK0222', staging[1].record.inboundFlight === 'EK0222' && staging[1].record.outboundFlight === 'EK0330');
assert('Date comes from day suffix with reference year and month', staging[0].record.date === '2026-12-29');
assert('Gate case and suffix C32/C15a are preserved', fzStaging[0].record.outboundBayGate === 'C32/C15a');
assert('FZ inbound with EK outbound is labelled FZ → EK', fzStaging[0].formatLabel === 'FZ → EK');
assert('FZ inbound with FZ outbound is labelled FZ → FZ', fzStaging.find(s => s.record.outboundFlight === 'FZ1839')!.formatLabel === 'FZ → FZ');
assert('1899 Date string conn time becomes 01:37', normalizeExcelConnTime('Sat Dec 30 1899 01:37:00 GMT+0000 (Coordinated Universal Time)')?.connTime === '01:37');
assert('Short conn time 0:32 becomes 00:32', normalizeExcelConnTime('0:32')?.connTime === '00:32');
assert('Negative conn time -0:06 is flagged', normalizeExcelConnTime('-0:06')?.warning !== undefined);
assert('Status MISCON maps to MISCONNECT and RUSHCON to RUSH CON', mapActionPlanStatus('MISCON') === 'MISCONNECT' && mapActionPlanStatus('RUSHCON') === 'RUSH CON');
assert('Footer, title and LTA rows are not parsed as records', staging.every(s => s.record.outboundFlight && !/ACTION PLAN|Downloaded|Generated|LTA|Zeus/i.test(String(s.record.outboundFlight))));
assert('Outbound with no airline is rejected, not changed to EK', parseActionPlanSheet(sheetWithBareDigits, { referenceDate: '2026-12-29' })[0].errors.length > 0);
assert('FZ pax come from leaf cabin columns: 0+0+0+3 = 3', fzStaging[0].record.classF === 0 && fzStaging[0].record.classY === 3 && fzStaging[0].record.paxCount === 3);
const zeroCabins = parseActionPlanSheet(sheetWithZeroCabinsAndNumericTotal, { referenceDate: '2026-12-29' })[0];
assert('Row with zero in all four cabins stays paxCount 0 and gets an invalid reason', zeroCabins.record.paxCount === 0 && zeroCabins.errors.some(r => /Missing passenger count/i.test(r)));
const mismatched = parseActionPlanSheet(sheetWithLeafTotal(99), { referenceDate: '2026-12-29' })[0];
assert('Leaf total that differs from F+J+W+Y only adds a warning', mismatched.record.paxCount === 3 && mismatched.record.classY === 3 && mismatched.warnings.some(w => /total/i.test(w)));
```

- [ ] **Step 2: Run test to verify it fails.**

- [ ] **Step 3: Implement `parseActionPlanSheet`.**
  - Iterate `sheet.rows`/`sheet.rowNumbers`, computing the record from the column map. Skip a row when outbound flight text is empty, or the row's joined non-empty text matches `/^LTA:|^Downloaded by|^Generated Date|ACTION PLAN|^Zeus$/i`.
  - Inbound inheritance: keep `lastInbound = { inboundFlight, sta, etaAta, inboundBayGate, origin }`; update it when the inbound cell has a flight pattern `/^[A-Z]{2,3}\s*\d/`; otherwise reuse it.
  - Normalize each flight with `normalizeFlightNumber` **only when the cell contains letters**; if the cell is digits only, add error `Inbound flight has no airline code (row N).` (same for outbound) and leave the flight empty. Set `formatLabel` from the two airline prefixes (`EK`/`FZ`/`OTHER`).
  - Time cells: `HH:mm/dd` unchanged; Excel Date objects arrive as ISO strings from the reader — detect `/^\d{4}-\d{2}-\d{2}T/` and format UTC hours/minutes to `HH:mm`; `Conn Time` uses `normalizeExcelConnTime` (Date/ISO → `HH:mm`; `0:32` → `00:32`; `-0:06` → keep `-00:06` with warning `Departure is before arrival.`; garbage → `null` + error `Conn Time is not a valid time.`). For `HH:mm/dd` in inbound/outbound time cells keep as-is.
  - `mapActionPlanStatus`: `CONNECT`, `MISCON`→`MISCONNECT`, `MISCONNECT`, `RUSH`→`RUSH`, `RUSHCON`/`RUSH CON`→`RUSH CON`, `REINSTATE`, `TBA`; unknown → return raw + warning `Status "X" needs review.`
  - Gates: trim, split on `/`; `inboundGate/outboundGate` = second part, `stand` = first part; do not uppercase. `parseGate` result like `parseBayGate` but case-preserving and an empty part is allowed (`C31/` → stand `C31`, gate `''`, warning `Inbound gate is missing.`).
  - Numbers: `toInt()` returns 0 for blank/non-numeric. `paxCount = classF + classJ + classW + classY` only. Never read a `PAX`, `TOTAL` or `PAX TOTAL` cell into a cabin field or into `paxCount`. A row with `paxCount === 0` is invalid (`Missing passenger count`), even when a total cell is not 0. When an optional leaf total column exists and differs from `paxCount`, add warning `Row total (N) differs from F+J+W+Y (M).` `rushPax` follows the same rule as `parseRawActionPlanText` (`connectionMinutes < 60` or remarks include `HEAVY`), `specialAssistance` uses the same F/J rule.
  - `date`: `${referenceDate.slice(0, 8)}${day.padStart(2, '0')}`; when an inbound and outbound time carry different day suffixes, `date` uses the inbound day and a warning says `Outbound departs on day N.`
  - `statusText`, `remarks`, `bags`, `std`, `etdCtd`, `sta`, `etaAta`, `origin`, `destination` copied from mapped cells. Empty optional cells become `''`.
  - Return one staging record per data row, including invalid ones (with `errors`).

- [ ] **Step 4: Run test to verify it passes.** `npx tsx src/tests/actionPlanExcelImport.test.ts` → PASS.

- [ ] **Step 5: Commit.**

```bash
git add src/types/actionPlanImport.ts src/utils/actionPlanExcelParser.ts src/tests/actionPlanExcelImport.test.ts
git commit -m "feat: parse Action Plan Excel sheets with FZ grouped layout"
```

---

### Task 3: Pure import planner and refactor of `importActionPlan`

**Files:**
- Create: `src/utils/actionPlanImportPlanner.ts`
- Modify: `src/services/eccOperationsService.ts` (refactor `importActionPlan`, add `previewActionPlanImport`)
- Test: `src/tests/actionPlanExcelImport.test.ts` (parts 3)

**Interfaces:**
- Produces (in `src/types/actionPlanImport.ts`):
  - `type ActionPlanImportOutcome = 'NEW' | 'UPDATE' | 'DUPLICATE' | 'CONFLICT' | 'INVALID'`
  - `interface ActionPlanImportItem { staging: ActionPlanStagingRecord; outcome: ActionPlanImportOutcome; reasons: string[]; existingRecordId?: string; changedFields: string[] }`
  - `interface ActionPlanImportCounts { total: number; new: number; updates: number; duplicates: number; conflicts: number; invalid: number }`
  - `interface ActionPlanImportPlan { items: ActionPlanImportItem[]; counts: ActionPlanImportCounts; nextPlans: ActionPlanRecord[] }`
- Produces (in `src/utils/actionPlanImportPlanner.ts`):
  - `interface PlanActionPlanImportOptions { liveFlights: DxbRawFlight[]; mode: 'confirmed' | 'always'; includeUpdates: boolean; now?: () => string }`
  - `function planActionPlanImport(records: ActionPlanStagingRecord[], existingPlans: ActionPlanRecord[], options: PlanActionPlanImportOptions): ActionPlanImportPlan`
  - `function computeImportFingerprint(plan: ActionPlanImportPlan, baseVersion: string): string`
- `ECCOperationsService.previewActionPlanImport(records, liveFlights, includeUpdates): ActionPlanImportPlan` — uses `this.getActionPlans()`.

Rules the planner implements (same as current `importActionPlan`, lines 2761-3105):
- Validation checks and report buckets stay the same (missing flight numbers, invalid outbound, invalid gates, missing pax, connection window < 45 min).
- Duplicate key: `generateDuplicateKey(inbound, outbound, date, destination)`.
- Match against `existingPlans` and against earlier records in the same batch.
  - No match, no errors → `NEW` (append a new `ActionPlanRecord` like today, with `id: AP-${Date.now()}-${index}`, `source: 'ACTION_PLAN'`, same defaults).
  - Match with identical operational fields (sta, etaAta, inboundBayGate, std, etdCtd, outboundBayGate, F/J/W/Y, bags, connTime, statusText, remarks) → `DUPLICATE`; in `'always'` mode → `UPDATE` with `duplicatesPrevented` counted (paste behavior).
  - Match with different fields → `UPDATE` when `mode === 'confirmed'` and `includeUpdates`, else `DUPLICATE` if no live gate check, or `CONFLICT` when one of: existing lifecycle is `COMPLETED`/`ARCHIVED`; the incoming outbound or inbound gate differs from a live flight gate in `liveFlights` for the same flight number and day; or the same key appears twice in the batch with different values.
  - Errors → `INVALID` with reasons.
- `nextPlans` = existing plans after applying all `NEW` and `UPDATE` items (updates keep existing `id`, status, lifecycle, activity history; only the same fields the current code updates change).
- `computeImportFingerprint`: join `baseVersion` + each item's `${key}|${outcome}|${changedFields.join(',')}|${reasons.join(';')}` with `\n`.

- [ ] **Step 1: Write the failing test.**

```ts
const existing = [makePlan({ id: 'AP-1', inboundFlight: 'EK0222', outboundFlight: 'EK0502', date: '2026-12-29', destination: 'BOM', outboundBayGate: 'D07/A14', classY: 9 })];
const plan1 = planActionPlanImport(stagingFromEkFile, existing, { liveFlights: [], mode: 'confirmed', includeUpdates: false });
assert('New connections count as NEW', plan1.counts.new === stagingFromEkFile.length - 1);
assert('Same connection with same pax is DUPLICATE', plan1.items.find(i => i.existingRecordId === 'AP-1')!.outcome === 'DUPLICATE');
const plan2 = planActionPlanImport(stagingFromEkFile, [], { liveFlights: [], mode: 'confirmed', includeUpdates: false });
const again = planActionPlanImport(stagingFromEkFile, plan2.nextPlans, { liveFlights: [], mode: 'confirmed', includeUpdates: false });
assert('Re-import of same file creates zero new records', again.counts.new === 0 && again.nextPlans.length === plan2.nextPlans.length);
const changed = [{ ...stagingFromEkFile[0], record: { ...stagingFromEkFile[0].record, classY: 40, paxCount: 40, bags: 44 } }];
const noConfirm = planActionPlanImport(changed, plan2.nextPlans, { liveFlights: [], mode: 'confirmed', includeUpdates: false });
assert('Changed existing record waits for confirmation', noConfirm.items[0].outcome === 'UPDATE' && noConfirm.counts.updates === 1 && noConfirm.items[0].changedFields.includes('classY'));
const conflict = planActionPlanImport([{ ...changed[0], record: { ...changed[0].record, outboundBayGate: 'A01/A1', outboundGate: 'A1', outboundStand: 'A01' } }], plan2.nextPlans, { liveFlights: [liveFlight('EK0502', 'A09/A21', '2026-12-29')], mode: 'confirmed', includeUpdates: true });
assert('Live gate difference is a CONFLICT', conflict.items[0].outcome === 'CONFLICT');
const fp1 = computeImportFingerprint(plan2, 'ap-v5'); const fp2 = computeImportFingerprint(plan2, 'ap-v6');
assert('Fingerprint changes with base version and with outcomes', fp1 !== fp2 && computeImportFingerprint(plan2, 'ap-v5') === fp1);
assert('Paste mode keeps duplicate-key updates', planActionPlanImportWithPasteAlways().counts.duplicates + planActionPlanImportWithPasteAlways().counts.updates > 0);
```

- [ ] **Step 2: Run test to verify it fails.**

- [ ] **Step 3: Implement the planner and refactor `importActionPlan`.**
  - Move the validation + record-build code from `ECCOperationsService.importActionPlan` into `planActionPlanImport`. Keep `ECCOperationsService.detectDuplicate` (line 2668) as the duplicate lookup — pass `existingPlans` and the growing list to it; do not change its key.
  - `importActionPlan(records, liveFlights, isReplace)` becomes: wrap partial records into staging (`origin: 'PASTE'`, `sheetName: ''`, `rowNumber: 0`, empty errors), call the planner with `mode: 'always'`, `includeUpdates: true`, save `plan.nextPlans` via `saveActionPlans` (or `[]` when `isReplace`), keep logging, report and return shape identical (`importedCount = counts.new`, `updatedCount = counts.updates`, `duplicatesPrevented = counts.duplicates + counts.updates`).
  - Add `previewActionPlanImport`: runs `planActionPlanImport(records, this.getActionPlans(), { liveFlights, mode: 'confirmed', includeUpdates })` with no save and no notify.

- [ ] **Step 4: Run tests.** `npx tsx src/tests/actionPlanExcelImport.test.ts` PASS; `npx tsx src/tests/eccOperationsTests.ts`, `npx tsx src/tests/tiActionPlanIntegration.test.ts`, `npx tsx src/tests/actionPlanAndEk414Regression.test.ts` PASS. `npx tsc --noEmit` PASS.

- [ ] **Step 5: Commit.**

```bash
git add src/utils/actionPlanImportPlanner.ts src/types/actionPlanImport.ts src/services/eccOperationsService.ts src/tests/actionPlanExcelImport.test.ts
git commit -m "refactor: extract Action Plan import planner and add preview"
```

---

### Task 4: Staged shared import with server recheck

**Files:**
- Modify: `src/services/eccOperationsService.ts` (add `importActionPlanStagedShared`)
- Test: `src/tests/actionPlanExcelImport.test.ts` (parts 4, source-level + mock fetch)

**Interfaces:**
- Produces:
  - `ECCOperationsService.importActionPlanStagedShared(records: ActionPlanStagingRecord[], liveFlights: DxbRawFlight[], options: { includeUpdates: boolean; expectedVersion: string; expectedFingerprint: string; updatedBy?: string }): Promise<ActionPlanStagedImportResult>`
  - `type ActionPlanStagedImportResult = { stale: true; snapshot: any } | { stale: false; importedCount: number; updatedCount: number; skippedCount: number; actionPlanVersion: string; updatedAt: string }` (in `src/types/actionPlanImport.ts`)

- [ ] **Step 1: Write the failing test** using a stubbed global `fetch` (save/restore in `finally`):

```ts
// Stub GET /api/action-plans to return version ap-v9 with a plan whose gate changed.
resetSyncForTesting(); applyServerSnapshot({ actionPlanVersion: 'ap-v7', initialized: true, actionPlans: [], auditLogs: [] });
const stale = await ECCOperationsService.importActionPlanStagedShared(staging, [], { includeUpdates: true, expectedVersion: 'ap-v7', expectedFingerprint: computeImportFingerprint(previewPlan, 'ap-v7') });
assert('Changed server snapshot blocks the commit as stale', stale.stale === true && fetchCalls.some(c => c.method === 'GET'));
assert('No commit POST is sent when stale', fetchCalls.every(c => !(c.method === 'POST' && c.url.includes('/api/action-plans/commit'))));
// Stub GET returns the same version and plans the preview was built from; POST returns success snapshot.
const ok = await ECCOperationsService.importActionPlanStagedShared(...same...);
assert('Commit POST sends the freshly fetched version as baseVersion', ok.stale === false && postBody.baseVersion === 'ap-v7');
assert('A 409 response is returned as stale, not saved', conflictResult.stale === true);
```

- [ ] **Step 2: Run test to verify it fails.**

- [ ] **Step 3: Implement.**
  - In `importActionPlanStagedShared`: `const res = await fetch('/api/action-plans', { cache: 'no-store' })`; take `snapshot`. Build `freshPlan = planActionPlanImport(records, snapshot.actionPlans || [], { liveFlights, mode: 'confirmed', includeUpdates })`. If `snapshot.actionPlanVersion !== options.expectedVersion` or `computeImportFingerprint(freshPlan, snapshot.actionPlanVersion) !== options.expectedFingerprint` → return `{ stale: true, snapshot }` without saving.
  - Otherwise save + commit like `importActionPlanShared` but with `baseVersion` = `snapshot.actionPlanVersion` (add an optional `baseVersion` argument to the private `commitToServer`). On 409 → apply the conflict snapshot and return `{ stale: true, snapshot: commit.snapshot }` (not an error). On network failure keep the existing rollback and throw `ACTION PLAN SAVE FAILED — SHARED DATA WAS NOT UPDATED`.
  - Do not change `importActionPlanShared` behavior for existing callers.

- [ ] **Step 4: Run tests.** New test PASS; `npx tsx src/tests/actionPlanAndEk414Regression.test.ts` PASS.

- [ ] **Step 5: Commit.**

```bash
git add src/services/eccOperationsService.ts src/types/actionPlanImport.ts src/tests/actionPlanExcelImport.test.ts
git commit -m "feat: recheck server state before staged Action Plan import commit"
```

---

### Task 5: Modal UI with Paste and Drag & Drop Excel tabs

**Files:**
- Create: `src/components/operations/ActionPlanExcelImport.tsx`
- Modify: `src/components/operations/OperationsFollowUpCenter.tsx` (modal body only; paste content moves into the Paste tab unchanged)
- Test: `src/tests/actionPlanExcelImport.test.ts` (SSR + source checks)

**Interfaces:**
- Produces: `export const ActionPlanExcelImport: React.FC<{ liveFlights: DxbRawFlight[]; onImported: (message: string) => void; onClose: () => void }>`
- Consumes: reader, parser, `ECCOperationsService.previewActionPlanImport`, `ECCOperationsService.importActionPlanStagedShared`, `computeImportFingerprint`.

- [ ] **Step 1: Write the failing test.**

```ts
const html = renderToStaticMarkup(React.createElement(ActionPlanExcelImport, { liveFlights: [], onImported: () => {}, onClose: () => {} }));
assert('Excel tab shows both drop prompt and browse control', html.includes('Drag & Drop Excel File') && html.includes('Browse Files'));
assert('Accept list is .xlsx and .xlsm only', html.includes('accept=".xlsx,.xlsm"'));
assert('Modal offers Paste and Excel tabs', followUpSource.includes('Paste Action Plan') && followUpSource.includes('Drag & Drop Excel'));
assert('Existing paste handler and buttons are still present', followUpSource.includes('handleImportActionPlan') && followUpSource.includes('Run ECC Import & Validate') && followUpSource.includes('handleLoadSampleActionPlan'));
assert('Preview actions exist', excelImportSource.includes('Import Valid') && excelImportSource.includes('Replace File') && excelImportSource.includes('Update existing records') && excelImportSource.includes('Clear'));
assert('Excel import component passes ThemeComplianceScanner', scan(excelImportSource).length === 0);
```

- [ ] **Step 2: Run test to verify it fails.**

- [ ] **Step 3: Implement the component.** States: `file: File | null`, `phase: 'idle' | 'reading' | 'ready' | 'error'`, `sheets`, `selectedSheetName`, `mapping: ActionPlanColumnMap`, `staging`, `plan`, `error`, `notice`, `includeUpdates`, `busy`. Use a hidden `<input type="file" accept=".xlsx,.xlsm">` and a drop zone with `onDragOver`/`onDrop` (preventDefault, `readAsArrayBuffer`). A `useRef` abort flag clears results on Replace/Clear/Cancel. After reading: if 0 sheets → error `No Action Plan sheet was found in this file.`; if > 1 sheet with score ≥ threshold → show sheet buttons; else pick the top sheet. Then `parseActionPlanSheet` (referenceDate = `result.referenceDate || getGstTodayIso()`) and `previewActionPlanImport(records, liveFlights, includeUpdates)`. Recompute the plan when `includeUpdates` or mapping changes. On `Import Valid`: if `includeUpdates` and `plan.counts.updates > 0` and not confirmed by the checkbox, block; else call `importActionPlanStagedShared` with `expectedVersion = ECCOperationsService.getActionPlanVersion()` and fingerprint; if `stale` → set notice `Shared Action Plan changed. Preview refreshed — review again.` and re-plan against `snapshot.actionPlans`; else call `onImported(...)` with counts and `onClose()`.
  Mapping panel: when `sheet.ambiguousFields` is not empty, show a select per ambiguous field (field label → column letter + header text) and keep `Preview` and `Import Valid` disabled until every ambiguous field is chosen or the operator clears the sheet. Any field the operator picks by hand is recorded in `operatorMappedFields` and shown in the preview header as `Mapped by operator: F → col AD`. Fields the operator did not map keep the reader's column; the reader never re-guesses an ambiguous field.
  Preview layout: counter chips (`Total`, `Valid`, `Invalid`, `Duplicate`, `Updates`, `Conflicts`), a table of items (sheet, row, format label, inbound, outbound, destination, gates, conn time, pax with F/J/W/Y, outcome badge, reasons), scrollable, responsive (cards under `sm`). Use only theme tokens and existing amber/emerald/rose badge styles used in this file.
- [ ] **Step 4: Wire into `OperationsFollowUpCenter.tsx`.** Add `const [importTab, setImportTab] = useState<'paste' | 'excel'>('paste')`; reset to `'paste'` when the modal opens. Header of modal shows two tab buttons `Paste Action Plan` and `Drag & Drop Excel`; `{importTab === 'paste' && ( ...current content unchanged... )}` and `{importTab === 'excel' && <ActionPlanExcelImport liveFlights={liveFlights} onImported={(msg) => setImportNotification({ message: msg, type: 'success' })} onClose={() => setIsImportModalOpen(false)} />}`.
- [ ] **Step 5: Run checks.** `npx tsx src/tests/actionPlanExcelImport.test.ts` PASS; `npm run test:compliance` PASS (8/8); `npx tsx src/tests/followupEccLayout.test.ts` PASS; `npx tsc --noEmit` PASS.
- [ ] **Step 6: Commit.**

```bash
git add src/components/operations/ActionPlanExcelImport.tsx src/components/operations/OperationsFollowUpCenter.tsx src/tests/actionPlanExcelImport.test.ts
git commit -m "feat: add Drag & Drop Excel tab to Action Plan import modal"
```

---

### Task 6: Phase 1 runtime check and report

**Files:**
- No source changes unless a check fails.
- Update `progress.md` with a session entry.

- [ ] **Step 1: Build and check.** `npx tsc --noEmit`, `npm run build`, `npm run test:compliance`, `npx tsx src/tests/actionPlanExcelImport.test.ts`, `eccOperationsTests.ts`, `tiActionPlanIntegration.test.ts`, `actionPlanAndEk414Regression.test.ts`.
- [ ] **Step 2: Runtime check on `http://127.0.0.1:3000`** (Edge headless with `playwright-core`, `setInputFiles` on the hidden input, and a synthetic `drop` event with the file):
  - `.xls` shows the legacy message.
  - EK 18-col fixture shows preview counts and `Import Valid` saves; Action Plan list shows the new inbound flight.
  - Re-import of the same file shows `New 0`.
  - FZ fixture preview shows `FZ → EK` and `FZ → FZ` items, and a separate window/context sees the saved records without refresh.
  - Existing drop row in Paste tab still opens and loads the EK sample.
  - Restart the server and confirm records persist.
- [ ] **Step 3: Report each item as VERIFIED / NOT VERIFIED / BLOCKED / FAILED** with the commands run and the observed values. Delete temp scripts and fixture files outside `src/tests`.
- [ ] **Step 4: Commit progress.md.**

```bash
git add progress.md
git commit -m "docs: record Action Plan Excel import verification"
```

---

## Phase 2 — Paste with the same header detection

Do these tasks only after Phase 1 is verified and saved. The paste box, its buttons, its save
flow and its messages do not change. Only the code that reads pasted text gains the FZ layout.

### Task 7: Shared grid header detection and pasted-text reader

**Files:**
- Create: `src/utils/actionPlanHeaderDetection.ts`
- Create: `src/utils/actionPlanDelimitedText.ts`
- Modify: `src/utils/actionPlanWorkbookReader.ts` (call the shared detector)
- Test: `src/tests/actionPlanExcelImport.test.ts` (parts 7)

**Interfaces:**
- Produces (in `src/utils/actionPlanHeaderDetection.ts`):
  - `interface ActionPlanHeaderDetection { headerRowIndex: number; lastHeaderRowIndex: number; columns: ActionPlanColumnMap; ambiguousFields: ActionPlanField[]; leafTotalColumn?: number }` (all 0-based; `columns` uses `-1` for unmapped)
  - `function detectActionPlanColumns(rows: string[][], options?: { collapseAdjacentDuplicates?: boolean }): ActionPlanHeaderDetection | null`
- Produces (in `src/utils/actionPlanDelimitedText.ts`):
  - `function splitDelimitedText(text: string): string[][]` — tab first, else comma; handles `"` quoting and doubled `""`; drops the trailing empty row.
  - `function parseActionPlanPastedText(text: string, options?: { referenceDate?: string; now?: Date }): ActionPlanStagingRecord[] | null` — `null` when no header row is found.
  - `function shouldUseDetectedPasteLayout(detection: ActionPlanHeaderDetection | null, oldParserRowCount: number, detectedRowCount: number): boolean` — true when `detection` has `columns.inboundFlight !== 0 || columns.outboundFlight !== 5`, or when `oldParserRowCount === 0 && detectedRowCount > 0`; else false.
- Consumes: `parseActionPlanSheet` (Task 2) by wrapping the text rows into an `ActionPlanSheet`-shaped object; Task 1 helpers stay.

- [ ] **Step 1: Write the failing test.** Build TSV strings from the same fixtures as Task 1, joined with `\t` and `\r\n`, with merged values repeated in each column of the range (this is what Excel puts on the clipboard):

```ts
const fzTsv = toClipboardTsv(await buildFzGroupedWorkbook()); // repeats merged values, includes title/Zeus/LTA/5 header rows
const detection = detectActionPlanColumns(splitDelimitedText(fzTsv), { collapseAdjacentDuplicates: true })!;
assert('Pasted FZ text finds the header band and outbound Flt# column', detection.headerRowIndex === 7 && detection.columns.outboundFlight === 16);
assert('Adjacent repeated F header (F F) collapses to column 29', detection.columns.classF === 29 && detection.columns.classJ === 31 && detection.columns.classY === 33);
assert('No field points at the repeated F copy in column 30', !Object.values(detection.columns).includes(30));
assert('No field points at the Pax group or a total column', !Object.values(detection.columns).includes(34));
assert('Pasted FZ text yields FZ → EK and FZ → FZ records', pasted!.some(s => s.formatLabel === 'FZ → EK') && pasted!.some(s => s.formatLabel === 'FZ → FZ'));
assert('Pasted FZ records skip title, Zeus, LTA and footer rows', pasted!.every(s => !/ACTION PLAN|Zeus|LTA|Downloaded|Generated/i.test(String(s.record.outboundFlight))));
assert('Pasted FZ Date-string conn time becomes 01:37', pasted![0].record.connTime === '01:37');
assert('Plain 18-column TSV keeps the old layout decision', shouldUseDetectedPasteLayout(detectActionPlanColumns(splitDelimitedText(ek18Tsv)), 3, 3) === false);
assert('FZ TSV chooses the detected layout', shouldUseDetectedPasteLayout(detection, 6, 6) === true);
assert('Shorthand paste (no header) returns null', parseActionPlanPastedText('EK001,EK414,SYD,32,A14,WCHR') === null);
assert('Quoted cell with a tab inside stays one cell', splitDelimitedText('a\t"b\tc"\r\nd\te\r\n')[0][1] === 'b\tc');
assert('New header overlap blocks reading, never guesses', detectActionPlanColumns(splitDelimitedText(fzTsvWithSplitF), { collapseAdjacentDuplicates: true })!.ambiguousFields.includes('classF'));
```

- [ ] **Step 2: Run test to verify it fails.**

- [ ] **Step 3: Implement.**
  - Move the header-row scoring, synonym table, duplicate-claim check, Pax leaf rule and `leafTotalColumn` detection from `actionPlanWorkbookReader.ts` into `detectActionPlanColumns`. With `collapseAdjacentDuplicates: true`, run-length collapse equal non-empty labels to the first column before mapping (clipboard has no merge info). With `false` (workbook), the reader keeps passing a grid where each merged range is already only on its master column.
  - `actionPlanWorkbookReader.ts` calls the shared detector; `ActionPlanSheet` fields stay as in Task 1.
  - `splitDelimitedText`: split lines on `/\r\n|\r|\n/`; if the first line contains a tab, cells are tab-split with quote handling; else comma-split. Trim cells.
  - `parseActionPlanPastedText`: `rows = splitDelimitedText(text)`; `detection = detectActionPlanColumns(rows, { collapseAdjacentDuplicates: true })`; if `null`, return `null`; if `detection.ambiguousFields.length > 0`, return `null` too (paste has no mapping panel; the operator must use the Excel tab or fix the text — the old parser path then applies). Build the sheet (`headerRowIndex`, rows after `lastHeaderRowIndex`, `rowNumbers` 1-based, `columns`, `leafTotalColumn`) and call `parseActionPlanSheet` with `referenceDate = options.referenceDate ?? detectWorkbookReferenceDate([], text) ?? gstTodayIso(options.now)`.

- [ ] **Step 4: Run test to verify it passes.** `npx tsx src/tests/actionPlanExcelImport.test.ts` PASS; Task 1-2 assertions still PASS (reader now uses the shared detector); `npx tsc --noEmit` PASS.

- [ ] **Step 5: Commit.**

```bash
git add src/utils/actionPlanHeaderDetection.ts src/utils/actionPlanDelimitedText.ts src/utils/actionPlanWorkbookReader.ts src/tests/actionPlanExcelImport.test.ts
git commit -m "refactor: share Action Plan header detection with pasted text"
```

### Task 8: Route FZ paste through the shared reader and verify

**Files:**
- Modify: `src/components/operations/OperationsFollowUpCenter.tsx` (`handleImportActionPlan` only, around lines 2397-2420)
- Test: `src/tests/actionPlanExcelImport.test.ts` (parts 8)

**Interfaces:**
- Consumes: `parseActionPlanPastedText`, `shouldUseDetectedPasteLayout` (Task 7); `parseRawActionPlanText` and `importActionPlanShared` (existing).

- [ ] **Step 1: Write the failing test.**

```ts
assert('Paste handler uses the shared pasted-text reader before the old parser result', source.includes("parseActionPlanPastedText(importText") && source.includes('shouldUseDetectedPasteLayout('));
assert('Old parser call and its code remain', source.includes('parseRawActionPlanText(importText)') && oldParserSource.includes('export function parseRawActionPlanText'));
assert('Paste UI text and buttons are unchanged', source.includes('Run ECC Import & Validate') && source.includes('handleLoadSampleActionPlan') && source.includes('placeholder="InboundFlt'));
```

- [ ] **Step 2: Run test to verify it fails.**

- [ ] **Step 3: Implement the routing in `handleImportActionPlan`.**
  - Parse the old way first: `const legacyRecords = parseRawActionPlanText(importText);`
  - Try the new way: `const pasted = parseActionPlanPastedText(importText);` and, when `pasted !== null`, `const detection = detectActionPlanColumns(splitDelimitedText(importText), { collapseAdjacentDuplicates: true });`
  - Choose: if `pasted && pasted.length > 0 && detection && shouldUseDetectedPasteLayout(detection, legacyRecords.length, pasted.length)` → `parsedRecords = pasted.map(s => s.record)`; else `parsedRecords = legacyRecords`.
  - Everything after that stays the same: the `No recognizable flight rows` warning, `importActionPlanShared(parsedRecords, liveFlights, isReplaceMode)`, the success/failure messages, closing the modal, and `setActiveSubTab('action_plan')`.
  - Do not add a preview to the paste tab. Do not change the paste textarea, buttons or tab order.

- [ ] **Step 4: Run checks.** `npx tsx src/tests/actionPlanExcelImport.test.ts` PASS; `npx tsx src/tests/eccOperationsTests.ts` PASS; `npx tsx src/tests/tiActionPlanIntegration.test.ts` PASS; `npx tsx src/tests/actionPlanAndEk414Regression.test.ts` PASS; `npx tsc --noEmit` PASS; `npm run test:compliance` PASS.

- [ ] **Step 5: Runtime check on `http://127.0.0.1:3000`** (Edge headless with `playwright-core`). Use the FZ TSV fixture and a clean test server data state (back up `action-plans.json` first, restore after):
  - Paste FZ TSV in the Paste tab and click `Run ECC Import & Validate`: success message shows, Action Plan shows `FZ1686 → EK0019` and `FZ1386 → FZ1839` rows with Y pax 3 and 7.
  - Paste the same FZ TSV again: 0 new records, no duplicates.
  - Paste the legacy shorthand sample and the 18-column EK sample: records import as before.
  - Pasting FZ text whose `F` header copies are split with a different label returns the existing warning path (no guess, old parser result used or 0 rows), and the app does not crash.
  - Report each item as VERIFIED / NOT VERIFIED / BLOCKED / FAILED.

- [ ] **Step 6: Update `progress.md`, then commit.**

```bash
git add src/components/operations/OperationsFollowUpCenter.tsx src/tests/actionPlanExcelImport.test.ts progress.md
git commit -m "feat: read FZ Action Plan paste text with shared header detection"
```
