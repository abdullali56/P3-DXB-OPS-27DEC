# Action Plan Excel Drag & Drop Import — Design

**Date:** 2026-12-29
**Status:** Draft for review

## Intent

AOCC operators receive the shift Action Plan as Excel files and copy the cells into DXB OPS by
hand. The copy step breaks on the FZ Action Plan files: they use a wide grouped layout with merged
cells, so a paste either fails or maps columns to the wrong fields.

The goal: add **Drag & Drop Excel** next to the existing **Paste Action Plan** in the Action Plan
tab of Operations Follow-Up Center. One workbook gives the shift's connection records to Action
Plan, Paging Placard, ITT Bus, and the other modules that read `CentralConnectionRecord`.

## What the workbooks look like

Checked 29 Dec 2026 files:

| File | Layout | Notes |
| --- | --- | --- |
| EK Action Plan 29Dec (1100-1659) Part 1 | 18 columns, 1 header row | 165 rows; footer rows `Downloaded by`, `Generated Date : 29-12-2026 09:05` |
| EK Action Plan 29Dec (0600-1100) Final Part | 18 columns | 10 rows |
| EK-FZ Action Plan 29DEC (1200-1800) PART 1 | 17 columns, no `Remarks` | EK inbound, FZ outbound; gate `C32/C15a` |
| FZ1XXX Action Plan 29Dec (1200-1800) Part 1 | 52 columns, 5 header rows, merged cells | FZ inbound; outbound is EK or FZ; title row repeats 3 times; `Zeus` banner |
| FZ1690 Action Plan 29DEC | same 52-column layout | FZ inbound; outbound is EK or FZ |

Common facts:

- A blank inbound cell means "same inbound as the row above" (multi-connection group).
- Times look like `12:15/29` (time / day). In the FZ files some `Conn Time` cells are Date strings
  like `Sat Dec 30 1899 01:37:00 GMT+0000`, some are `0:32`, some are `-0:06`.
- FZ status cells are cut by merged ranges: `MISCON`, `RUSHCON`.
- FZ inbound `Bay/Gate` sometimes has no gate: `C31/`.
- Current `parseRawActionPlanText` uses fixed column positions (0, 1, … 17). It maps the FZ file's
  first columns to the wrong fields. That is the FZ → EK problem.

## Goals

- Add Drag & Drop Excel to the Action Plan import modal. Keep Paste Action Plan working as today.
- Parse both layouts by header names, not fixed positions.
- Show a preview before anything is saved.
- Reuse the existing validation, duplicate key, persistence and sync. No second store.
- Recheck server data right before commit. Block stale or conflicting changes.

## Non-goals

- Phase 1: no change to the paste parser, paste textarea, sample buttons, or `Run ECC Import & Validate`.
  Phase 2 (follow-up below): paste **reading** uses the same header detection for FZ text. The
  textarea, buttons, save flow and messages stay the same.
- No change to Paging Placard layout or its own paste form, ITT Bus math, Chat, Themes, nav, or
  Floating windows.
- No `.xls` legacy binary support in the first version (see Decisions).
- No Teams message sending; the generator keeps reading shared records as it does now.

## Approaches

**A. Client parse with ExcelJS, same import pipeline (picked).**
ExcelJS is already a dependency and runs in the browser (`spreadsheetFileService.ts`,
`GoogleExcelTool.tsx`). New pure modules read the workbook, detect the header row and columns,
build `Partial<ActionPlanRecord>[]`, then enter the existing `importActionPlan` logic. Works for
`.xlsx` and `.xlsm`; macros never run because only cell values are read. Low risk and testable with
plain `tsx` scripts.

**B. Server-side parse endpoint.**
Upload the file to `server.ts`, parse with the same ExcelJS, return staging records. More secure
for file size, but adds an endpoint, a second code path for preview/commit, and upload limits to
configure. Does not solve the FZ columns by itself. Rejected: no benefit for this internal tool.

**C. Fix paste only, no Excel.**
Cheaper, but the operator still copies cells and the FZ merged layout loses structure in clipboard
text. Rejected: user asked for Excel drop as the main path.

## Design

### One pipeline

```
Excel file ─► workbook reader ─► sheet layout ─► staging records ─┐
Paste text ─► parseRawActionPlanText (unchanged) ──────────────────┤
                                                                   ▼
                         existing import planner (validate, dedupe, classify)
                                                                   ▼
                     preview (counts + per-record status and reason)
                                                                   ▼
                 Import Valid ─► re-fetch server ─► re-plan ─► compare ─► commit
```

No save happens on drop. Only the `Import Valid` button saves.

### Workbook reader (`src/utils/actionPlanWorkbookReader.ts`)

- `readActionPlanWorkbook(buffer, fileName)` uses ExcelJS `xlsx.load`. Reject empty, corrupted, or
  password-protected files with a clear message. Limit: 10 MB file and 5,000 data rows.
- For every cell, a merged cell takes the value of its merge master (`cell.master`), so every
  physical column in a merged range carries the value.
- Header row: first row in the top 30 with 5 or more recognized header labels. Labels are matched
  after trim + uppercase + collapse spaces. Synonyms: `INBOUNDFLT`/`FLT#` (first), `OUTBOUNDFLT`/
  `FLT#` (second), `STA`, `ETA/ATA`/`ETA`, `LTA` (read, not mapped), `BAY/GATE` (first = inbound,
  second = outbound), `ORIGIN`/`ORG`, `STD`, `ETD/ATD`/`ETD`, `DESTINATION`/`DEST`, `F`, `J`, `W`,
  `Y`, `BAGS`, `CONN TIME`, `STATUS`, `REMARKS`.
- Columns without a known label are ignored (`LTA`, `AIRBORNE`). A column map is returned with
  field → column index, and an `ambiguous` list when two columns claim one field or a required
  field is missing. The operator then picks the sheet and confirms the mapping.
- **Pax columns in the FZ layout.** In the FZ file, `Pax` is a merged group heading above the four
  cabin labels `F`, `J`, `W`, `Y` (columns 29–33; `F` spans 29–30). It is not a passenger total
  column. The reader must not map any column from `Pax`. It maps only the leaf labels `F`, `J`,
  `W`, `Y`, each once after merged copies collapse to the merge master's first column. If any of
  the four labels is missing, appears on two separate merge ranges, or a numeric column sits under
  the `Pax` group with no leaf label, the sheet goes to `ambiguousFields` and the import cannot
  preview until the operator picks the column for that field by hand. The reader never fills a
  cabin column from a `Pax`, `TOTAL` or `PAX TOTAL` column. If such a column exists as a leaf, it
  is optional cross-check data only: it never changes `F`, `J`, `W`, `Y`, or `paxCount`.
- Sheet scoring: sheets with recognized heading tokens like `ACTION PLAN` and enough data rows are
  offered first. More than one candidate or zero candidates → operator chooses or cannot import.

### Record extraction (`src/utils/actionPlanExcelParser.ts`)

- Data rows start below the header row. Skip rows that are empty, start with `LTA:`, `Downloaded
  by`, `Generated Date`, or are a repeated title, or have no outbound flight.
- Blank inbound cells inherit the last non-empty inbound block (flight, STA, ETA, Bay/Gate, Origin).
- Airlines are read from each flight cell as written. FZ inbound with EK outbound stays
  `FZ → EK`. No default airline for a cell that has none; that row is invalid with a reason.
- Times: `HH:mm/dd` is kept. Excel date objects / `... 1899 ...` strings become `HH:mm` from UTC
  hours/minutes. `Conn Time` `0:32` → `00:32`; a negative time is kept and flagged with a warning.
- Status map: `CONNECT` → `CONNECT`, `MISCON` → `MISCONNECT`, `RUSHCON` → `RUSH CON`; other
  values are kept and flagged for review.
- Gates keep exact case and suffix (`C32/C15a`), split only on `/` for stand and gate. Multi-sector
  destinations are stored as one untouched string.
- Operational date: day suffix (`/29`) plus year and month from the title (`29Dec`) or
  `Generated Date : 29-12-2026`. Fallback: current GST date. Stored in `record.date` as `YYYY-MM-DD`.
- Passengers: `F`, `J`, `W`, `Y` and `Bags` come only from the mapped cabin columns. `paxCount`
  is always `F + J + W + Y`. No column is read as a total. A row where `F + J + W + Y` is 0 is
  invalid (`Missing passenger count`), even when another numeric column in the row is not 0. When
  an optional leaf total column exists, a difference from `F + J + W + Y` adds a warning only.
- Each staging record holds `{ sheetName, rowNumber, record, errors, warnings, formatLabel }`.

### Preview planner (`src/utils/actionPlanImportPlanner.ts`)

- `planActionPlanImport(records, existingPlans, liveFlights, options)` is pure. It runs the same
  checks as `importActionPlan` today (missing flight, bad flight, bad gate, zero pax, connection
  window) and the existing duplicate key `inbound|outbound|date|destination`.
- Each item gets one outcome: `NEW`, `UPDATE`, `DUPLICATE` (already exists and no field differs),
  `CONFLICT`, or `INVALID` (with reasons).
- `CONFLICT` when: an existing record has a different outbound or inbound gate than the incoming
  file **and** the live feed has a newer authorized gate for that outbound flight; the existing
  record is `COMPLETED` or `ARCHIVED` and fields would change; or the same key appears twice in
  the file with different values.
- `UPDATE` requires the operator to tick `Update existing records` in the preview. Without it,
  updates are excluded from `Import Valid`.
- `importActionPlan` is refactored to call the planner, then save. Its saved output, counts and
  report stay the same for paste.
- `computeImportFingerprint(plan)` returns a string over the items and the base server version.

### Commit with recheck

- `importActionPlanShared(records, liveFlights, isReplace, updatedBy, options)` gains
  `options.confirmUpdates`, `options.expectedVersion`, `options.expectedFingerprint`.
- Before committing, it calls `GET /api/action-plans`, re-plans against the fresh snapshot, and
  compares the fingerprint. If the version or the plan changed, it returns
  `{ stale: true, snapshot }` and the UI asks for a new review. Nothing is saved.
- Commit uses the freshly fetched version as `baseVersion`. The existing 409 version check on
  `POST /api/action-plans/commit` stays as the last guard for two operators saving at once.
- Existing `importActionPlanShared` callers without `options` keep current behavior.

### UI (`src/components/operations/ActionPlanExcelImport.tsx`, in the import modal)

- Two tabs at the top of the modal: `Paste Action Plan` (current content, unchanged) and
  `Drag & Drop Excel`.
- Excel tab: drop zone with `Drag & Drop Excel File` and `Browse Files`; accepts `.xlsx`, `.xlsm`;
  shows the selected file name, size, parsing progress (`Reading workbook…`, `Validating…`),
  `Replace File`, `Cancel`, `Clear`.
- If the workbook has more than one candidate sheet, a sheet picker shows sheet names and row
  counts. If a column is ambiguous, a small mapping panel shows field → column and lets the
  operator fix it before `Preview`.
- Preview: counters `Total`, `Valid`, `Invalid`, `Duplicate`, `Updates`, `Conflicts`, `Review`.
  One row per connection with sheet, row, inbound, outbound, destination, gates, times, pax,
  operator, and status + reason. Buttons: `Import Valid`, `Cancel`, `Clear`, plus the
  `Update existing records` checkbox.
- Theme tokens only (`--theme-*`). No `slate`/`gray`/`white`/`black`, no raw hex.

## Decisions made here

- **`.xls` (Excel 97-2003)**: ExcelJS cannot read it. The file picker rejects `.xls` with the
  message "Legacy .xls is not supported. Save as .xlsx and try again." Adding SheetJS is not worth
  a new dependency for files the AOCC export does not produce.
- **Parsing location**: client-side, because ExcelJS is already bundled there and the existing
  import path is client-side.
- **Column mapping is never guessed.** A cabin column without a single leaf label under the `Pax`
  group is a manual choice by the operator, not a default. When the operator sets a field by hand,
  the preview lists that field as `Mapped by operator` so the choice is visible before import.
- **Paste FZ files**: Phase 1 keeps paste behavior unchanged. Phase 2 (below) routes pasted
  text through the same header detection when the text is not the fixed 18-column layout, so
  FZ → EK text copied from Excel also reads correctly.
- **Live gate protection**: the live feed gate is read from the same `liveFlights` array that the
  import already receives. A file gate that differs from the live gate is shown as a conflict and
  not saved.

## Phase 2 — Paste with the same header detection

Goal: text copied from the 52-column FZ sheet and pasted into the existing Action Plan textarea
produces the same connections as the Excel tab. The operator keeps the same paste box and the same
`Run ECC Import & Validate` button.

How Excel copy looks on the clipboard:

- Rows are separated by `\r\n`; cells by `\t`; cells with line breaks or quotes use `"` quoting.
- A merged cell is copied with its value repeated in every column of the merge range
  (`F` over 29–30 becomes `F\tF`). So there is no merge master on the clipboard. Header labels
  that repeat as adjacent identical columns collapse to the first column of the run.
- The copy includes the title rows, the `Zeus` banner, the `LTA:` row, the 5 header rows, then
  data rows. All of these are already skipped by the extraction rules.

Design:

- Move header detection into one pure function that works on a `string[][]` grid:
  `detectActionPlanColumns(rows)`. The workbook reader uses it after filling merges; the paste
  reader uses it on the split clipboard rows. One rule set for both paths.
- Paste-specific collapse: consecutive columns with the same non-empty leaf label count as one
  merge range; the first column wins. The Pax rules stay the same: `Pax` is a group heading, only
  leaf `F`, `J`, `W`, `Y` map, no guessing, ambiguous fields block the read.
- Routing in `handleImportActionPlan`: when the detected layout is **not** the fixed 18-column
  layout (`inboundFlight !== 0` or `outboundFlight !== 5`), or the old parser finds 0 rows while
  the new reader finds rows, parse with the shared parser. Otherwise keep `parseRawActionPlanText`
  exactly as today. If no header row is found, keep the old parser.
- Dates come from the pasted title (`29Dec`) or `Generated Date : 29-12-2026`; fallback is the
  current GST date.
- Save flow stays the same: paste still calls `importActionPlanShared` with the parsed records,
  and the `SAVED AND SYNCHRONIZED…` message and validation report are unchanged. Paste does not
  get the Excel preview; that is a separate change if wanted later.

Limits: the text reader accepts pasted text up to 5,000 data rows. Text without tabs or commas
(`EK001,EK414,…` shorthand, plain 18-column TSV) never reaches the new reader.

## What is left to the builder

- The exact wording of messages and the layout inside the modal.
