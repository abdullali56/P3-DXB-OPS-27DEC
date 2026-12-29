/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Print helpers for the Arrivals Sync sheet.
 * Turns the operational snapshot sheet into a clean, printable report
 * instead of dumping the raw spreadsheet grid.
 */

import type { SheetModel } from '../types/spreadsheet';
import { cellKey } from '../services/spreadsheetFormulaEngine';

export function isArrivalSyncSheet(sheet: SheetModel | undefined | null): boolean {
  if (!sheet) return false;
  return String(sheet.cells[cellKey(0, 0)]?.raw ?? '').trim() === 'ARRIVAL BUS SYNC';
}

function cellRaw(sheet: SheetModel, col: number, row: number): string {
  return String(sheet.cells[cellKey(col, row)]?.raw ?? '').trim();
}

function esc(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Build a clean HTML report for an Arrivals Sync sheet.
 * Returns null when the sheet is not an Arrivals Sync sheet.
 */
export function buildArrivalSyncPrintHtml(
  sheet: SheetModel,
  workbookName: string
): string | null {
  if (!isArrivalSyncSheet(sheet)) return null;

  // Row 0 holds the filter labels (A..E).
  const filterLabels = [0, 1, 2, 3, 4].map((c) => cellRaw(sheet, c, 0)).filter(Boolean);

  // Row 1 holds summary pairs: label, value, label, value, ...
  const summaryPairs: [string, string][] = [];
  for (let c = 0; c + 1 < 14; c += 2) {
    const label = cellRaw(sheet, c, 1);
    const value = cellRaw(sheet, c + 1, 1);
    if (label) summaryPairs.push([label, value]);
  }

  // Row 3 holds the column headers.
  const headerRow = 3;
  const headers: string[] = [];
  for (let c = 0; c < sheet.colCount; c++) {
    const h = cellRaw(sheet, c, headerRow);
    if (!h) break;
    headers.push(h);
  }
  if (headers.length === 0) return null;

  // Data rows start at row 4 and run until a row with no flight number.
  const dataRows: string[][] = [];
  for (let r = headerRow + 1; r < sheet.rowCount; r++) {
    const flightNo = cellRaw(sheet, 1, r); // FLIGHT NO is column B
    if (!flightNo) {
      // Stop at the first blank flight row; the sheet is contiguous.
      if (dataRows.length > 0) break;
      continue;
    }
    const row: string[] = [];
    for (let c = 0; c < headers.length; c++) {
      row.push(cellRaw(sheet, c, r));
    }
    dataRows.push(row);
  }

  const title = `${workbookName} - ${sheet.name}`.trim();

  const filterHtml = filterLabels
    .map((f) => `<span class="filter">${esc(f)}</span>`)
    .join(' &nbsp;|&nbsp; ');

  const summaryHtml = summaryPairs
    .map(
      ([label, value]) =>
        `<div class="sum-item"><span class="sum-label">${esc(label)}</span><span class="sum-value">${esc(value)}</span></div>`
    )
    .join('');

  const headHtml = headers.map((h) => `<th>${esc(h)}</th>`).join('');
  const bodyHtml = dataRows
    .map((row) => `<tr>${row.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`)
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"/><title>${esc(title)}</title>
<style>
  @page { size: A4 landscape; margin: 0; }
  html, body { width: 297mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 0; padding: 12px; }
  h1 { font-size: 15px; margin: 0 0 4px; }
  .filters { font-size: 10px; color: #444; margin: 0 0 8px; }
  .filter { font-weight: 600; }
  .summary { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 0 0 10px; font-size: 11px; }
  .sum-item { display: inline-flex; gap: 4px; }
  .sum-label { font-weight: 700; color: #374151; }
  .sum-value { font-weight: 700; color: #111; }
  table { border-collapse: collapse; width: auto; table-layout: auto; font-size: 9.5px; }
  th, td { border: 1px solid #999; padding: 2px 4px; text-align: left; vertical-align: top; white-space: nowrap; }
  th { background: #e5e7eb; font-weight: bold; }
  tr { page-break-inside: avoid; }
  .count { font-size: 9px; color: #666; margin-top: 6px; }
</style></head><body>
<h1>${esc(title)}</h1>
<div class="filters">${filterHtml}</div>
<div class="summary">${summaryHtml}</div>
<table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>
<div class="count">${dataRows.length} row${dataRows.length === 1 ? '' : 's'}</div>
<script>function __dxbPrint(){ window.focus(); setTimeout(function(){ window.print(); }, 400); } if (document.readyState === 'complete') { __dxbPrint(); } else { window.onload = __dxbPrint; }</script>
</body></html>`;
}
