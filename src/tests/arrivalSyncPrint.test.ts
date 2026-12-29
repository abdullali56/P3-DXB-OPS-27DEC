/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { createBlankSheet } from '../services/spreadsheetWorkbookService';
import { cellKey } from '../services/spreadsheetFormulaEngine';
import { buildArrivalSyncPrintHtml, isArrivalSyncSheet } from '../utils/arrivalSyncPrint';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ✓ ${msg}`);
}

export function runArrivalSyncPrintTests() {
  console.log('[Test] Arrival Sync print helper');

  // Non-sync sheet is not detected
  const blank = createBlankSheet('Sheet 1', 's1');
  assert(!isArrivalSyncSheet(blank), 'blank sheet is not an arrivals sync sheet');

  // Build a minimal arrivals sync sheet
  const sheet = createBlankSheet('Arrivals Sync (2)', 's2', 20, 12);
  sheet.cells[cellKey(0, 0)] = { raw: 'ARRIVAL BUS SYNC' };
  sheet.cells[cellKey(1, 0)] = { raw: 'Airline: EK + FZ' };
  sheet.cells[cellKey(2, 0)] = { raw: 'Area: Remote arrivals only' };
  sheet.cells[cellKey(3, 0)] = { raw: 'Status: All statuses' };
  sheet.cells[cellKey(4, 0)] = { raw: 'Shift: Morning (05:00-17:00 GST)' };
  sheet.cells[cellKey(0, 1)] = { raw: 'TOTAL' };
  sheet.cells[cellKey(1, 1)] = { raw: '2' };
  sheet.cells[cellKey(2, 1)] = { raw: 'ARRIVED' };
  sheet.cells[cellKey(3, 1)] = { raw: '1' };
  sheet.cells[cellKey(4, 1)] = { raw: 'WILL ARRIVE' };
  sheet.cells[cellKey(5, 1)] = { raw: '1' };
  const headers = ['DATE', 'FLIGHT NO', 'AIRLINE', 'ORIGIN', 'SCHED', 'EST/ACT', 'STAND', 'GATE', 'STATUS', 'FIRST BUS', 'LAST BUS', 'BUSES'];
  headers.forEach((h, c) => {
    sheet.cells[cellKey(c, 3)] = { raw: h };
  });
  // data row 4
  const vals1 = ['2026-12-29', 'EK 395', 'EK', 'HAN', '05:00', '04:49', 'C27', '', 'ARRIVED', '', '', ''];
  vals1.forEach((v, c) => { if (v) sheet.cells[cellKey(c, 4)] = { raw: v }; });
  const vals2 = ['2026-12-29', 'FZ 1402', 'FZ', 'TAS', '15:00', '16:07', 'C39', '', 'WILL ARRIVE', '', '', ''];
  vals2.forEach((v, c) => { if (v) sheet.cells[cellKey(c, 5)] = { raw: v }; });

  assert(isArrivalSyncSheet(sheet), 'sync sheet is detected');

  const html = buildArrivalSyncPrintHtml(sheet, 'DXB OPS Workbook');
  assert(html !== null, 'print html is generated');
  assert(html!.includes('EK 395'), 'print html includes first flight');
  assert(html!.includes('FZ 1402'), 'print html includes second flight');
  assert(html!.includes('ARRIVED'), 'print html includes status');
  assert(html!.includes('TOTAL'), 'print html includes summary label');
  assert(html!.includes('2 row'), 'print html includes row count');

  console.log('[Test] Arrival Sync print helper passed');
}

runArrivalSyncPrintTests();
