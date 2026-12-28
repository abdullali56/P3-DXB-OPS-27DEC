# Connection Alert Center Layout, Countdown Toggle and Report Export Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clean up the Connection Alert Center page (Alerts tab), add a live countdown to each alert with a persisted show/hide toggle, and add Excel and PDF report downloads for the alerts that match the current filters.

**Architecture:** Move the alert location resolver out of `ConnectionAlertsPanel.tsx` into a pure helper module `src/utils/connectionAlertReport.ts`, together with the countdown formatter and report row builder. Put the Excel (ExcelJS) and PDF (jsPDF + jspdf-autotable) writers in `src/services/connectionAlertReportExport.ts`, loaded with dynamic `import()` only on click. `ConnectionAlertsPanel.tsx` keeps its filtering state, adds one localStorage key (`dxb_connection_alerts_countdown`, default on), adds countdown to the schedule cell and mobile card, and gets layout cleanup.

**Tech Stack:** React 19, TypeScript, Tailwind theme tokens, `exceljs` 4.4 (already installed), `jspdf` 4.2 + `jspdf-autotable` 5.0 (already installed), `tsx` test scripts, Playwright (`playwright-core` + Edge).

**Spec:** This plan. Scope: Alerts tab only (`activeTab === 'alerts'`). Do not change alert derivation (`deriveConnectionAlerts`), counts, filters, AOCC Overview summary strip, or other tabs.

**Implementation note (final):** PDF footer shows `Page N` (no total, since jsPDF does not know later pages while drawing page 1). Mobile direction labels show `/ Departures` and `/ Arrivals` from `md` up (not `sm`) so the 3-column mobile row does not wrap. Alert tests live in `src/tests/connectionAlertCenter.test.ts` (37 assertions).

## Global Constraints

- Change only `ConnectionAlertsPanel.tsx`, the two new files, and their tests. Keep `resolveAlertLocation` behavior identical (stand/gate fallback, Remote, mapped gate/stand).
- Theme tokens and existing Tailwind color utilities only. No `text-white`, no `bg-gray-*`, no `dark:`, no raw hex or inline style colors in TSX. `npm run test:compliance` must stay 8/8. `ThemeComplianceScanner` on `ConnectionAlertsPanel.tsx` must report 0 violations.
- In export services, do not use CSS-style keys `color: '...'`, `background: '...'`, or `borderColor: '...'` in object literals (the scanner bans them). Use ExcelJS `argb` strings without `#` and jsPDF `setTextColor(r, g, b)` / autoTable `fillColor: [r, g, b]` arrays.
- Countdown toggle default is ON. When off, hide the countdown chip in the table and mobile card, and hide the countdown line in the report. The Scheduled (GST) time always shows.
- Excel and PDF export include exactly the alerts in the current filtered list (`filteredAlerts`), in the shown order. Show More pagination does not limit the export.
- Export filenames: `DXB_Connection_Alerts_YYYY-MM-DD_HHmm.xlsx` and `.pdf`, with the stamp in Dubai time (GST, UTC+4).
- No horizontal page overflow at 390 px, 1280 px, or 1440 px. Remove `hover:scale-105` and `hover:shadow-xl` from the alert panel and mobile cards.
- Do not modify `P2-DXB-OPS-23DEC`. Never commit `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`. Do not push.

## Review Focus

- Click Excel with 0 alerts (nominal state): the panel shows the empty state and no export buttons, so nothing downloads. With filters that match 0 alerts, the empty filtered table still shows the header and export works with a report that states 0 rows; do not crash.
- Click Excel or PDF twice quickly: each click makes one file; the object URL is revoked, so the second click still downloads.
- Alert time is missing, empty, or not `HH:mm`: countdown shows `--` and does not show `NaN` or `Invalid Date`. Export keeps the raw time text.
- An alert scheduled before now (past 12 hours or more of the day): countdown shows `Past 1h 05m` style text, not a negative `in` value.
- Toggle countdown off, reload: stays off (`dxb_connection_alerts_countdown = '0'`). The Scheduled column still shows the time; export has no Countdown column.
- Alert with only a stand (no gate), only a gate (no stand), or Remote: Excel, PDF and the table show the same location text as the screen now.
- Export with long detail text and 500+ alerts: PDF wraps detail text and splits across pages; Excel widens the detail column with wrap text.

## Current Findings (from source, 2026-12-28)

- `ConnectionAlertsPanel.tsx` (653 lines) renders the Alerts tab. Root has `shadow-lg hover:shadow-xl transition-all`; mobile cards use `flight-feed-interactive ... hover:scale-105`.
- Header stacks: title + subtitle, then direction buttons (`All`, `Outbound / Departures`, `Inbound / Arrivals`), then search + severity chips + `Reset filters` + `Showing X of Y`. Severity chips use `py-0.5` (small tap target). There is no export button and no countdown.
- Table columns: Flight, Alert Type, Stand & Gate, Impact / Detail, Scheduled (GST) (`hidden lg:table-cell`). No countdown. Mobile cards show `alert.time` in the bottom bar.
- `resolveAlertLocation` lives inside the component. `getAlertBadge` and `severityBorder` are also local.
- `alert.time` is the scheduled time string from `deriveConnectionAlerts` (`src/utils/flightUtils.ts`). `formatCustomCountdown` exists but needs a `DxbRawFlight`, not a time string, so alerts need a small string-based formatter.
- `exceljs`, `jspdf` and `jspdf-autotable` are in `package.json` dependencies but are not imported anywhere in `src` yet.
- Tests are `tsx` scripts with `assert(condition, message)` that also read source files as text. Add a new `src/tests/connectionAlertCenter.test.ts`.

## Proposed Result (desktop, 1440 px)

```
┌───────────────────────────────────────────────────────────────────────────────────────┐
│ [⚠] Connection Alerts Panel  [A A]      [Countdown ●] [Excel] [PDF]                    │
│     12 total alerts · 42 Control Settings mappings active                              │
├───────────────────────────────────────────────────────────────────────────────────────┤
│ [ All Alerts (12) | Outbound (7) | Inbound (5) ]   (full-width 3-col grid on mobile)   │
│ [ Search flight, airline, gate, stand... ]  Severity: All(12) Critical(2) Warning(5) Info(5)  Reset  Showing 12 of 12 │
├──────────┬────────────┬──────────────┬─────────────────────────┬───────────────────────┤
│ FLIGHT   │ ALERT TYPE │ STAND & GATE │ IMPACT / DETAIL         │ SCHEDULED (GST)       │
│ ARR EK123│ ⛔ MCT     │ A12  Gate C3 │ Tight connection -18m   │ 14:35  ⏱ in 42m       │
└──────────┴────────────┴──────────────┴─────────────────────────┴───────────────────────┘
```

Decisions (my call; confirm or correct):
- Countdown sits under the time in the Scheduled (GST) column and inside the mobile card time bar, using the existing badge style with tier colors: rose for `soon`/`late`, amber for `past`, theme muted for `later`.
- `Countdown` is a header toggle button (`aria-pressed`, label `Countdown`), not a Settings option. It only affects this page and is stored in `dxb_connection_alerts_countdown`.
- Export buttons are `Excel` and `PDF` in the header actions. They use the filtered list and the current countdown choice.
- Layout polish: one header row on desktop with actions at the right; 44 px minimum height on direction and severity buttons; consistent cell padding; remove scale and shadow hover effects.

## Task 1: Report helper module and tests

**Files:**
- Create: `src/utils/connectionAlertReport.ts`
- Test: `src/tests/connectionAlertCenter.test.ts`

**Interfaces:**
- Consumes: `ConnectionAlertRecord` from `../types/flight`, `resolveArrivalMapping` / `resolveDepartureMapping` from `./standGateMapping`, `cleanGateOrStand` from `./flightUtils`.
- Produces:
  ```ts
  export interface AlertLocation { stand?: string; gate?: string; isRemote: boolean }
  export type AlertCountdownTone = 'unknown' | 'past' | 'now' | 'soon' | 'later';
  export interface AlertCountdown { label: string; minutes: number | null; tone: AlertCountdownTone }
  export interface ConnectionAlertReportRow {
    direction: 'Arrival' | 'Departure'; flightNumber: string; airline: string;
    alertType: string; severity: 'critical' | 'warning' | 'info';
    stand: string; gate: string; detail: string; scheduled: string; countdown: string;
  }
  export interface ConnectionAlertReport {
    generatedAtGst: string; filterSummary: string; total: number;
    rows: ConnectionAlertReportRow[];
  }
  export function resolveAlertLocation(alert: ConnectionAlertRecord): AlertLocation;
  export function formatAlertCountdown(scheduledTime: string, nowMs?: number): AlertCountdown;
  export function buildConnectionAlertReport(
    alerts: ConnectionAlertRecord[],
    options: { nowMs?: number; showCountdown: boolean; filterSummary: string }
  ): ConnectionAlertReport;
  ```

- [ ] **Step 1: Write the failing test**

```ts
import { formatAlertCountdown, resolveAlertLocation, buildConnectionAlertReport } from '../utils/connectionAlertReport';

// formatAlertCountdown
// now = 2026-12-28T10:00:00Z (14:00 GST)
const now = Date.parse('2026-12-28T10:00:00Z');
assert(formatAlertCountdown('14:42', now).label === 'in 42m', 'Countdown shows in 42m for a later alert');
assert(formatAlertCountdown('14:42', now).tone === 'later', 'Countdown tone is later beyond 30 min');
assert(formatAlertCountdown('14:20', now).tone === 'soon', 'Countdown tone is soon within 30 min');
assert(formatAlertCountdown('14:00', now).label === 'Now', 'Countdown shows Now at the scheduled minute');
assert(formatAlertCountdown('13:05', now).label === 'Past 55m', 'Countdown shows Past 55m for an earlier alert');
assert(formatAlertCountdown('', now).tone === 'unknown' && formatAlertCountdown('', now).label === '--', 'Countdown is -- for an empty time');
assert(formatAlertCountdown('bad', now).tone === 'unknown', 'Countdown is unknown for an unparsable time');
assert(formatAlertCountdown('15:35', now).label === 'in 1h 35m', 'Countdown uses h/m for 90 min or more');

// resolveAlertLocation: stand-only arrival, gate-only departure, remote
assert(resolveAlertLocation({ ...baseAlert, direction: 'Arrival', parkingStand: 'A02' }).gate === 'A6', 'Stand-only arrival resolves gate from mapping');
assert(resolveAlertLocation({ ...baseAlert, direction: 'Departure', gateNumber: 'A12' }).stand === 'A06', 'Gate-only departure resolves stand from mapping');
assert(resolveAlertLocation({ ...baseAlert, parkingStand: 'Remote', gateNumber: '' }).isRemote === true, 'Remote stand marks isRemote');

// buildConnectionAlertReport
const report = buildConnectionAlertReport([alertA, alertB], { nowMs: now, showCountdown: true, filterSummary: 'All alerts' });
assert(report.rows.length === 2 && report.total === 2, 'Report includes every filtered alert');
assert(report.rows[0].countdown === 'in 42m', 'Report row includes countdown when shown');
assert(report.generatedAtGst.endsWith('GST'), 'Report timestamp is labeled GST');
const noCd = buildConnectionAlertReport([alertA], { nowMs: now, showCountdown: false, filterSummary: 'Critical' });
assert(noCd.rows[0].countdown === '', 'Report row countdown is empty when hidden');

// Source checks
assert(panelSrc.includes('resolveAlertLocation') && !panelSrc.includes('const resolveAlertLocation'), 'Panel imports resolveAlertLocation instead of defining it');
assert(panelSrc.includes('dxb_connection_alerts_countdown'), 'Countdown preference persists in localStorage');
assert(panelSrc.includes('exportConnectionAlertsExcel') && panelSrc.includes('exportConnectionAlertsPdf'), 'Panel has Excel and PDF export actions');
assert(!panelSrc.includes('hover:scale-105'), 'Alert panel mobile cards do not scale on hover');
assert(!panelSrc.includes('hover:shadow-xl'), 'Alert panel root does not jump shadow on hover');
const scan = ThemeComplianceScanner.scanFileContent('src/components/ConnectionAlertsPanel.tsx', panelSrc);
assert(scan.violations.length === 0, 'ConnectionAlertsPanel passes ThemeComplianceScanner with 0 violations');
```

Run: `npx tsx src/tests/connectionAlertCenter.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 2: Implement `src/utils/connectionAlertReport.ts`**

- `resolveAlertLocation(alert)`: move the body from `ConnectionAlertsPanel.tsx` unchanged.
- `formatAlertCountdown(scheduledTime, nowMs = Date.now())`: parse `H:mm` or `HH:mm`; build the target time on the current Dubai date using `nowMs + 4h` for the date parts; `diffMin = Math.round((target - nowMs) / 60000)`. Return `{label:'--', minutes:null, tone:'unknown'}` when the string does not match. Map `diffMin <= -1` → `Past ${d}`, `0` → `Now`, `1..30` → `in ${d}`, `> 30` → `in ${d}`; format durations `Xm` under 60 and `Xh Ym` at 60 or more. Tones: `past`, `now`, `soon` (1–30), `later` (>30).
- Duration helper: `const d = Math.abs(diffMin); const text = d < 60 ? `${d}m` : `${Math.floor(d / 60)}h ${String(d % 60).padStart(2, '0')}m`;`.
- `buildConnectionAlertReport`: for each alert, call `resolveAlertLocation`; stand text is `''` or `Remote Stand` or `Stand ${clean}`; gate text is `''` or `Remote Gate` or `Gate ${clean}` (use `cleanGateOrStand`). `countdown` is `formatAlertCountdown(alert.time, nowMs).label` when `showCountdown`, else `''`. `generatedAtGst`: format `new Date(nowMs)` with `Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', ... })` and append ` GST`.

- [ ] **Step 3: Run the pure-helper assertions**

Run only the helper part first (source checks still fail). Expected: helper assertions PASS. Commit after Task 3 so the test file lands green; or split the source checks into a second step. Keep one test file and commit after Task 3.

## Task 2: Excel and PDF export service

**Files:**
- Create: `src/services/connectionAlertReportExport.ts`

**Interfaces:**
- Consumes: `ConnectionAlertReport` from `../utils/connectionAlertReport`.
- Produces:
  ```ts
  export function buildConnectionAlertReportFilename(ext: 'xlsx' | 'pdf', nowMs?: number): string;
  export async function exportConnectionAlertsExcel(report: ConnectionAlertReport, nowMs?: number): Promise<void>;
  export async function exportConnectionAlertsPdf(report: ConnectionAlertReport, nowMs?: number): Promise<void>;
  ```

- [ ] **Step 1: Implement `buildConnectionAlertReportFilename`**

Stamp `nowMs` in `Asia/Dubai` as `YYYY-MM-DD_HHmm`; return `DXB_Connection_Alerts_${stamp}.${ext}`.

- [ ] **Step 2: Implement the Excel writer**

- `const ExcelJS = (await import('exceljs')).default;` then `new ExcelJS.Workbook()`.
- Sheet `Connection Alerts`, columns: Direction (10), Flight (12), Airline (18), Alert Type (22), Severity (10), Stand (14), Gate (14), Impact / Detail (60), Scheduled GST (14), and Countdown (14) only when any row has a non-empty countdown.
- Row 1-3 metadata merged across the table width: title `DXB OPS — Connection Alert Center`, `generatedAtGst`, `filterSummary · ${total} alerts`. Header row bold with fill `argb: 'FF0F172A'`, font `argb: 'FFFFFFFF'` (no `#`). Data rows with wrap text on detail. Severity cell font: critical `FFE11D48`, warning `FFD97706`, info `FF0284C7`. Freeze the header row. Add autofilter over the data range.
- `const buffer = await workbook.xlsx.writeBuffer();` then download with a Blob (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`), anchor `a.download = filename`, click, remove, `URL.revokeObjectURL(url)`.

- [ ] **Step 3: Implement the PDF writer**

- `const { jsPDF } = await import('jspdf'); const autoTable = (await import('jspdf-autotable')).default;`
- `new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })`.
- Title and two metadata lines at the top (font sizes 14, 9, 9). Table with head `[['Direction','Flight','Airline','Alert Type','Severity','Stand','Gate','Impact / Detail','Scheduled GST', ...(countdown ? ['Countdown'] : [])]]`, body from `report.rows`. `styles: { fontSize: 7, cellPadding: 1.5, overflow: 'linebreak' }`, `headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] }`, `columnStyles` widths that sum to about 270 mm landscape (detail widest). Footer with page number and `generatedAtGst`.
- Download via Blob (`application/pdf`) with the same anchor helper.

- [ ] **Step 4: Add source checks to the test**

```ts
assert(exportSrc.includes("import('exceljs')") && exportSrc.includes("import('jspdf')"), 'Export libraries load on demand');
assert(buildConnectionAlertReportFilename('xlsx', now) === 'DXB_Connection_Alerts_2026-12-28_1400.xlsx', 'Excel filename uses GST stamp');
assert(buildConnectionAlertReportFilename('pdf', now) === 'DXB_Connection_Alerts_2026-12-28_1400.pdf', 'PDF filename uses GST stamp');
```

Run: `npx tsx src/tests/connectionAlertCenter.test.ts`. Expected: export checks PASS.

## Task 3: Connection Alert Center layout and countdown toggle

**Files:**
- Modify: `src/components/ConnectionAlertsPanel.tsx`
- Test: `src/tests/connectionAlertCenter.test.ts`

- [ ] **Step 1: Import helpers and add state**

Remove the local `resolveAlertLocation`; import it from `../utils/connectionAlertReport` along with `formatAlertCountdown` and `buildConnectionAlertReport`. Import `exportConnectionAlertsExcel` and `exportConnectionAlertsPdf` from `../services/connectionAlertReportExport`. Add icons `FileSpreadsheet`, `FileText`, `Timer` (or `Clock`) from `lucide-react`.

```ts
const [showCountdown, setShowCountdown] = useState<boolean>(() => {
  try { return localStorage.getItem('dxb_connection_alerts_countdown') !== '0'; } catch { return true; }
});
const toggleShowCountdown = () => setShowCountdown((prev) => {
  const next = !prev;
  try { localStorage.setItem('dxb_connection_alerts_countdown', next ? '1' : '0'); } catch {}
  return next;
});
const [now, setNow] = useState<number>(() => Date.now());
useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id); }, []);
const [exporting, setExporting] = useState<'xlsx' | 'pdf' | null>(null);
```

Build `filterSummary`: `All`, `Outbound`, or `Inbound`, plus severity and search when active, for example `Direction: Inbound · Severity: Critical · Search: "EK"`. Handler:
```ts
const handleExport = async (format: 'xlsx' | 'pdf') => {
  if (exporting) return;
  setExporting(format);
  const report = buildConnectionAlertReport(filteredAlerts, { nowMs: Date.now(), showCountdown, filterSummary });
  try {
    if (format === 'xlsx') await exportConnectionAlertsExcel(report);
    else await exportConnectionAlertsPdf(report);
  } finally { setExporting(null); }
};
```

- [ ] **Step 2: Header layout and actions**

- Root div: remove `hover:shadow-xl transition-all duration-200 ease-in-out`.
- Header container: `px-3 py-3 sm:px-5 sm:py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-header-bg)] flex flex-col gap-2.5`.
- Title row: `flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5`. Left: icon, title, `MobileFontScaleControl`, subtitle.
- Right actions group: `flex items-center gap-1.5 flex-wrap`. Buttons share `min-h-[36px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5`. Countdown button: `aria-pressed={showCountdown}`, active style `bg-amber-500/15 border-amber-500/40 text-amber-500 font-bold`, inactive theme toolbar style, label `Countdown`. Excel and PDF buttons: theme card style with icon and label `Excel` / `PDF`; `disabled={!!exporting}`, label changes to `Exporting…` for the active format; `aria-label="Download alerts report as Excel"` / `... PDF`.
- Direction filter buttons: add `min-h-[36px]` and make the group `grid grid-cols-3 sm:flex` with `w-full sm:w-auto`; each button `justify-center`.
- Severity chips: `min-h-[32px] px-2.5 py-1` (keep existing colors and `aria-pressed`).
- Search/severity row stays two rows on mobile and one row on desktop (`flex flex-col lg:flex-row lg:items-center gap-2`); `Showing X of Y` keeps `aria-live="polite"`.

- [ ] **Step 3: Table with countdown**

- Add a compact countdown chip inside the Scheduled (GST) cell under `alert.time`:
```tsx
{showCountdown && (() => {
  const cd = formatAlertCountdown(alert.time, now);
  const tone = cd.tone === 'past' ? 'text-amber-500 border-amber-500/40 bg-amber-500/10'
    : cd.tone === 'soon' || cd.tone === 'now' ? 'text-rose-500 border-rose-500/40 bg-rose-500/10'
    : 'text-[var(--theme-text-secondary)] border-[var(--theme-border)] bg-[var(--theme-card-secondary)]';
  return <span className={`mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border whitespace-nowrap ${tone}`}><Clock className="w-3 h-3" aria-hidden="true" />{cd.label}</span>;
})()}
```
- Change the Scheduled header to `hidden lg:table-cell py-2.5 px-3` and keep cells `py-2.5 px-3`. Detail cell: `py-2.5 px-3 text-[var(--theme-text-secondary)] max-w-[420px]`. Add `aria-label` to the chip when hidden? Not needed.
- Keep the empty-filter state, the sticky header, and `min-w-[620px]`.

- [ ] **Step 4: Mobile card cleanup and countdown**

- Card classes: remove `flight-card-container flight-card-item flight-feed-interactive ... hover:scale-105 transition-all duration-200 ease-in-out`; use `rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] shadow-sm ${severityBorder} ...`. Keep font scale branches.
- In the bottom bar, when `showCountdown`, show the same countdown chip next to `alert.time` (under it: wrap time and chip in a `flex flex-col items-end gap-0.5`). When off, show only the time.
- Tap targets: Apron Map button gets `min-h-[32px]`.
- Keep `max-h-[55vh]`, card spacing, and Quick Map wiring unchanged.

- [ ] **Step 5: Run tests**

Run: `npx tsx src/tests/connectionAlertCenter.test.ts`. Expected: PASS.

## Task 4: Verification, progress, commit

**Files:**
- Modify: `progress.md` (Session 11)

- [ ] **Step 1: Run checks**

- `npx tsx src/tests/connectionAlertCenter.test.ts` → PASS
- `npm run test:compliance` → 8 passed, 0 failed
- `npx tsc --noEmit` → exit 0
- `npm run build` → exit 0

- [ ] **Step 2: Runtime check (Playwright with Edge, dev server 127.0.0.1:3000, Alerts tab, live or mocked feed)**

1. At 1440 px: header title row and action buttons sit in one row; direction buttons one row; search and severity one row; page overflow 0. Alert panel and mobile cards have no scale hover and no shadow jump.
2. Scheduled column shows time and countdown chip for each row. Compare one row's countdown with the current GST clock (within 2 min).
3. Click `Countdown`: chips hide, time stays, button not pressed. Reload: still off. Click again: chips return; reload: still on.
4. Click `Excel`: one `.xlsx` file downloads with the GST filename. Open with ExcelJS in a Node script: header row, row count equals the filtered count, countdown column present/absent to match the toggle.
5. Click `PDF`: one `.pdf` file downloads with the GST filename, non-zero size, starts with `%PDF-`.
6. Filter (for example Direction Inbound + Severity Critical): `Showing X of Y` and export rows match the filtered list. Filter with 0 matches: export still downloads a 0-row report header without error.
7. Mobile 390 px: direction buttons are 3 equal columns, cards stack, no horizontal page overflow, countdown chip shows in card. At 1280 px: no overflow.
8. Nominal state (no alerts): empty card still shows; no export buttons; no errors in console.
9. Quick Map button, Apron Map button, after-shift badge and Show More still work.

- [ ] **Step 3: Update `progress.md` and commit**

```bash
git add src/components/ConnectionAlertsPanel.tsx src/utils/connectionAlertReport.ts src/services/connectionAlertReportExport.ts src/tests/connectionAlertCenter.test.ts progress.md docs/superpowers/plans/2026-12-28-connection-alert-center.md
git commit -m "feat: improve Connection Alert Center layout with countdown toggle and Excel/PDF export"
```
Do not stage `src/data/gate-change-monitor.json` or `src/data/gate-change-monitor-archive.jsonl`. Do not push.

## Self-Review

- Spec coverage: layout cleanup and countdown toggle (Task 3), Excel/PDF report export (Task 2), helpers and tests (Task 1), runtime and build checks (Task 4).
- Interfaces: helper names and signatures match between Tasks 1, 2 and 3; one new localStorage key `dxb_connection_alerts_countdown`.
- Review Focus items map to Task 4 steps 2–8 and Task 1 helper assertions (unknown time, past time, zero rows).
- Type consistency: `ConnectionAlertReport` and `ConnectionAlertReportRow` are defined only in `connectionAlertReport.ts` and imported by the service and the panel.
- Constraint check: no hex in TSX, export code avoids banned CSS-style keys, remote mapping logic unchanged, no changes outside the Alerts tab.
