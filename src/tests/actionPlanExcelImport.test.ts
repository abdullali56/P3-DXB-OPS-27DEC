/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ExcelJS from 'exceljs';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';
import { ActionPlanExcelImport } from '../components/operations/ActionPlanExcelImport';
import {
  detectHeaderInGrid,
  detectWorkbookReferenceDate,
  isSupportedExcelFileName,
  readActionPlanWorkbook,
} from '../utils/actionPlanWorkbookReader';
import {
  mapActionPlanStatus,
  normalizeExcelConnTime,
  parseActionPlanSheet,
} from '../utils/actionPlanExcelParser';
import { detectActionPlanColumns } from '../utils/actionPlanHeaderDetection';
import {
  parseActionPlanPastedText,
  shouldUseDetectedPasteLayout,
  splitDelimitedText,
} from '../utils/actionPlanDelimitedText';
import { ActionPlanSheet } from '../types/actionPlanImport';
import { ActionPlanRecord } from '../types/eccOperations';
import { computeImportFingerprint, planActionPlanImport } from '../utils/actionPlanImportPlanner';
import { ECCOperationsService, parseRawActionPlanText } from '../services/eccOperationsService';

function makePlan(overrides: Partial<ActionPlanRecord>): ActionPlanRecord {
  return {
    id: 'AP-TEST',
    inboundFlight: 'EK0222',
    outboundFlight: 'EK0502',
    destination: 'BOM',
    classF: 0,
    classJ: 2,
    classW: 0,
    classY: 9,
    paxCount: 11,
    bags: 18,
    connTime: '01:15',
    rushPax: 0,
    specialAssistance: 'CIP',
    isIttEligible: false,
    isEscortEligible: false,
    status: 'VALID',
    source: 'ACTION_PLAN',
    date: '2026-12-29',
    updatedAtGst: '2026-12-29 10:00:00 GST',
    createdAtGst: '2026-12-29 10:00:00 GST',
    sta: '12:15/29',
    etaAta: '12:00/29',
    inboundBayGate: 'D05/A12',
    inboundStand: 'D05',
    inboundGate: 'A12',
    origin: 'DFW',
    std: '13:15/29',
    etdCtd: '13:15/29',
    outboundBayGate: 'D07/A14',
    outboundStand: 'D07',
    outboundGate: 'A14',
    statusText: 'CONNECT',
    remarks: '',
    ...overrides,
  };
}

function makeSheet(header: string[], dataRows: CellInput[][]): ActionPlanSheet {
  const grid = [header, ...dataRows.map((row) => row.map((cell) => String(cell ?? '')))];
  const detected = detectHeaderInGrid(grid)!;
  return {
    name: 'Sheet',
    headerRowIndex: 0,
    headerRows: [grid[0]],
    rows: grid.slice(1),
    rowNumbers: dataRows.map((_, i) => i + 2),
    columns: detected.columns,
    ambiguousFields: detected.ambiguousFields,
    leafTotalColumn: detected.leafTotalColumn,
    score: 1,
  };
}

let passed = 0;
let failed = 0;

function assert(name: string, condition: boolean, detail?: string): void {
  if (condition) {
    console.log(`  PASS: ${name}`);
    passed++;
  } else {
    console.error(`  FAIL: ${name}${detail ? ` -> ${detail}` : ''}`);
    failed++;
  }
}

// ---------------------------------------------------------------------------
// Fixture builders (copy the shapes of the 29 Dec workbooks; no real file is committed)
// ---------------------------------------------------------------------------

type CellInput = string | number | null | undefined;

interface SheetFixture {
  name: string;
  rows: CellInput[][];
  merges?: string[];
}

async function buildWorkbook(sheets: SheetFixture[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name);
    for (const row of sheet.rows) {
      ws.addRow(row.map((cell) => (cell === undefined ? null : cell)));
    }
    for (const range of sheet.merges || []) {
      ws.mergeCells(range);
    }
  }
  const data: any = await wb.xlsx.writeBuffer();
  if (data instanceof ArrayBuffer) return data;
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}

const OFFICIAL_HEADERS = [
  'InboundFlt', 'STA', 'ETA/ATA', 'Bay/Gate', 'Origin', 'OutboundFlt', 'STD', 'ETD/ATD',
  'Bay/Gate', 'Destination', 'F', 'J', 'W', 'Y', 'Bags', 'Conn Time', 'Status', 'Remarks',
];

async function buildOfficial18ColWorkbook(): Promise<ArrayBuffer> {
  const rows: CellInput[][] = [
    ['', '', '', '', '', 'EK Action Plan 29Dec (1100 - 1659) Part 1'],
    [],
    OFFICIAL_HEADERS,
    ['EK0222', '12:15/29', '12:00/29', 'D05/A12', 'DFW', 'EK0502', '13:15/29', '13:15/29', 'D07/A14', 'BOM', 0, 2, 0, 9, 18, '01:15', 'CONNECT', ''],
    ['', '', '', '', '', 'EK0330', '13:25/29', '13:25/29', 'F09/C17', 'MNL', 0, 0, 0, 1, 1, '01:25', 'CONNECT', ''],
    ['EK0505', '12:10/29', '12:19/29', 'D03/A10', 'BOM', 'EK0041', '13:45/29', '13:45/29', 'B17/B12', 'LHR', 0, 1, 0, 1, 3, '01:26', 'CONNECT', ''],
    ['Downloaded by : S381677'],
    ['Generated Date : 29-12-2026 09:05'],
  ];
  return buildWorkbook([{ name: 'Action Plan', rows, merges: ['F1:I1'] }]);
}

async function buildEkFz17ColWorkbook(): Promise<ArrayBuffer> {
  const headers = [
    'InboundFlt', 'STA', 'ETA/ATA', 'Bay/Gate', 'Origin', 'OutboundFlt', 'STD', 'ETD/ATD',
    'Bay/Gate', 'Destination', 'F', 'J', 'W', 'Y', 'Bags', 'Conn Time', 'Status',
  ];
  const rows: CellInput[][] = [
    ['', '', '', '', '', 'EK-FZ Action Plan 29DEC (1200-1800) PART 1'],
    [],
    headers,
    ['EK0305', '12:05/29', '12:07/29', 'B27/B31', 'PVG', 'FZ1715', '14:10/29', '14:10/29', 'C32/C15a', 'MSQ', 0, 0, 0, 1, 2, '02:03', 'CONNECT'],
  ];
  return buildWorkbook([{ name: 'Action Plan', rows, merges: ['F1:J1'] }]);
}

interface FzFixtureOptions {
  dropLeafLabel?: 'F' | 'J' | 'W' | 'Y';
  leafTotalColumn?: number;
  splitF?: boolean;
  noTitle?: boolean;
}

// 0-based columns of the 52-column FZ layout.
const FZ_COLS = {
  inbound: 0,
  sta: 2,
  eta: 4,
  lta: 9,
  inboundBayGate: 12,
  origin: 14,
  outbound: 16,
  std: 18,
  etd: 20,
  airborne: 22,
  outboundBayGate: 25,
  destination: 27,
  paxGroup: 29,
  classF: 29,
  classJ: 31,
  classW: 32,
  classY: 33,
  bags: 36,
  connTime: 40,
  status: 44,
  remarks: 47,
};

async function buildFzGroupedWorkbook(options: FzFixtureOptions = {}): Promise<ArrayBuffer> {
  const width = 52;
  const blank = (): CellInput[] => new Array(width).fill('');
  const set = (row: CellInput[], col: number, value: CellInput) => {
    row[col] = value;
  };

  const rows: CellInput[][] = [];
  const merges: string[] = [];

  // Row 1: 'Zeus' banner
  const zeus = blank();
  if (!options.noTitle) set(zeus, 8, 'Zeus');
  rows.push(zeus);
  if (!options.noTitle) merges.push('I1:P1');

  // Rows 2-3: repeated title rows
  for (let i = 0; i < 2; i++) {
    const title = blank();
    if (!options.noTitle) set(title, 8, 'FZ1XXX Action Plan 29Dec (1200-1800) Part 1');
    rows.push(title);
    if (!options.noTitle) merges.push(`I${rows.length}:AO${rows.length}`);
  }

  // Row 4: LTA band
  const lta = blank();
  set(lta, 0, 'LTA: From 29/12/2026 12:48:00 To 29/12/2026 14:04:00 & ETD Difference 180Mins');
  rows.push(lta);
  merges.push(`A${rows.length}:AZ${rows.length}`);

  // Row 5: Pax group heading
  const paxGroup = blank();
  set(paxGroup, FZ_COLS.paxGroup, 'Pax');
  rows.push(paxGroup);
  merges.push(`AD${rows.length}:AH${rows.length}`);

  // Row 6: main header labels
  const headers = blank();
  set(headers, 0, 'Flt#');
  set(headers, 2, 'STA');
  set(headers, 4, 'ETA');
  set(headers, 9, 'LTA');
  set(headers, 12, 'Bay/Gate');
  set(headers, 14, 'Org');
  set(headers, 16, 'Flt#');
  set(headers, 18, 'STD');
  set(headers, 20, 'ETD');
  set(headers, 22, 'AIRBORNE');
  set(headers, 25, 'BAY/GATE');
  set(headers, 27, 'Dest');
  set(headers, 40, 'Conn Time');
  set(headers, 44, 'Status');
  if (!options.noTitle) set(headers, 47, 'Remarks');
  if (options.leafTotalColumn !== undefined) set(headers, options.leafTotalColumn, 'TOTAL');
  rows.push(headers);
  const h = rows.length;
  merges.push(`A${h}:B${h}`, `E${h}:G${h}`, `J${h}:L${h}`, `M${h}:N${h}`, `O${h}:P${h}`, `Q${h}:R${h}`, `U${h}:V${h}`, `W${h}:X${h}`, `Z${h}:AA${h}`, `AO${h}:AR${h}`, `AS${h}:AT${h}`, `AV${h}:AX${h}`);

  // Row 7: leaf labels F / J / W / Y
  const leaves = blank();
  if (options.dropLeafLabel !== 'F') set(leaves, FZ_COLS.classF, 'F');
  if (options.dropLeafLabel !== 'J') set(leaves, FZ_COLS.classJ, 'J');
  if (options.dropLeafLabel !== 'W') set(leaves, FZ_COLS.classW, 'W');
  if (options.dropLeafLabel !== 'Y') set(leaves, FZ_COLS.classY, 'Y');
  if (options.splitF) set(leaves, 35, 'F');
  rows.push(leaves);
  const l = rows.length;
  if (options.dropLeafLabel !== 'F') merges.push(`AD${l}:AE${l}`);

  // Data row 1: FZ1686 -> EK0019
  const d1 = blank();
  set(d1, FZ_COLS.inbound, 'FZ1686');
  set(d1, FZ_COLS.sta, '12:20/29');
  set(d1, FZ_COLS.eta, '12:48/29');
  set(d1, FZ_COLS.inboundBayGate, 'C31/');
  set(d1, FZ_COLS.origin, 'ZNZ');
  set(d1, FZ_COLS.outbound, 'EK0019');
  set(d1, FZ_COLS.std, '14:25/29');
  set(d1, FZ_COLS.etd, '14:25/29');
  set(d1, FZ_COLS.outboundBayGate, 'D09/A16');
  set(d1, FZ_COLS.destination, 'MAN');
  set(d1, FZ_COLS.classF, 0);
  set(d1, FZ_COLS.classJ, 0);
  set(d1, FZ_COLS.classW, 0);
  set(d1, FZ_COLS.classY, 3);
  set(d1, FZ_COLS.bags, 3);
  set(d1, FZ_COLS.connTime, 'Sat Dec 30 1899 01:37:00 GMT+0000 (Coordinated Universal Time)');
  set(d1, FZ_COLS.status, 'CONNECT');
  rows.push(d1);

  // Data row 2: blank inbound (inherits FZ1686) -> FZ1839
  const d2 = blank();
  set(d2, FZ_COLS.outbound, 'FZ1839');
  set(d2, FZ_COLS.std, '15:45/29');
  set(d2, FZ_COLS.etd, '15:45/29');
  set(d2, FZ_COLS.outboundBayGate, 'C32/C15a');
  set(d2, FZ_COLS.destination, 'WAW');
  set(d2, FZ_COLS.classF, 0);
  set(d2, FZ_COLS.classJ, 0);
  set(d2, FZ_COLS.classW, 0);
  set(d2, FZ_COLS.classY, 7);
  set(d2, FZ_COLS.bags, 7);
  set(d2, FZ_COLS.connTime, '0:47');
  set(d2, FZ_COLS.status, 'MISCON');
  set(d2, FZ_COLS.remarks, 'EK191/30DEC');
  rows.push(d2);

  return buildWorkbook([{ name: 'Action Plan', rows, merges }]);
}

/**
 * Turn a workbook into clipboard-like TSV: merged ranges repeat their master value
 * in every column of the range, rows join with tabs, lines join with CRLF.
 */
async function toClipboardTsv(buffer: ArrayBuffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  const ws = wb.worksheets[0];
  const colCount = ws.columnCount || 0;
  const lines: string[] = [];
  for (let r = 1; r <= (ws.rowCount || 0); r++) {
    const row = ws.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      const source = cell.isMerged && cell.master ? (cell.master as any) : cell;
      const v: any = source.value;
      cells.push(v === null || v === undefined ? '' : String(v));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\r\n');
}

async function main() {
  console.log('=== ACTION PLAN EXCEL IMPORT TESTS ===');

  const ek18 = await buildOfficial18ColWorkbook();
  const fz52 = await buildFzGroupedWorkbook();
  const ekFz17 = await buildEkFz17ColWorkbook();

  const ekResult = await readActionPlanWorkbook(ek18, 'EK Action Plan 29Dec (1100 - 1659) Part 1.xlsx');
  const fzResult = await readActionPlanWorkbook(fz52, 'FZ1XXX Action Plan 29Dec (1200-1800) Part 1.xlsx');
  const ekFzResult = await readActionPlanWorkbook(ekFz17, 'EK-FZ Action Plan 29DEC (1200-1800) PART 1.xlsx');

  // --- Task 1: workbook reader ---
  assert('18-col workbook has one candidate sheet', ekResult.sheets.length === 1 && ekResult.sheets[0].name === 'Action Plan');
  const ekSheet = ekResult.sheets[0];
  assert('18-col columns map inbound to col 0 and outbound to col 5', ekSheet.columns.inboundFlight === 0 && ekSheet.columns.outboundFlight === 5, JSON.stringify(ekSheet.columns));
  assert('18-col remarks maps to col 17', ekSheet.columns.remarks === 17);
  assert('18-col rows start after the header row and include footer rows', ekSheet.rows.length === 5 && ekSheet.rowNumbers[0] === 4);
  assert('18-col workbook reference date comes from Generated Date', ekResult.referenceDate === '2026-12-29', String(ekResult.referenceDate));

  const fzSheet = fzResult.sheets[0];
  assert('FZ grouped sheet is read', !!fzSheet && fzResult.error === undefined, String(fzResult.error));
  assert('FZ grouped sheet maps outbound Flt# to the second Flt# column (16)', fzSheet.columns.outboundFlight === FZ_COLS.outbound, JSON.stringify(fzSheet.columns));
  assert('FZ grouped sheet maps Remarks after Status (47) and Dest (27)', fzSheet.columns.remarks === FZ_COLS.remarks && fzSheet.columns.destination === FZ_COLS.destination, JSON.stringify(fzSheet.columns));
  assert('FZ grouped sheet maps inbound gate/outbound gate by order', fzSheet.columns.inboundBayGate === FZ_COLS.inboundBayGate && fzSheet.columns.outboundBayGate === FZ_COLS.outboundBayGate, JSON.stringify(fzSheet.columns));
  assert('FZ grouped sheet maps FZ workbook reference date from the title', fzResult.referenceDate === '2026-12-29', String(fzResult.referenceDate));
  assert('Merged header copies collapse to one field (no duplicate claims)', fzSheet.ambiguousFields.length === 0, fzSheet.ambiguousFields.join(','));
  assert('FZ Pax group heading is not mapped to any field', fzSheet.columns.classF === FZ_COLS.classF && fzSheet.columns.classJ === FZ_COLS.classJ && fzSheet.columns.classW === FZ_COLS.classW && fzSheet.columns.classY === FZ_COLS.classY, JSON.stringify(fzSheet.columns));
  assert('FZ merged F (cols 29-30) collapses to its master column 29', fzSheet.columns.classF !== 30);
  assert('No field points at the repeated F copy in column 30', !Object.values(fzSheet.columns).includes(30));
  assert('No field points at the Pax group or a total column', !Object.values(fzSheet.columns).includes(34));
  assert('FZ data rows start below the header band (first row is data 8, Excel row 8)', fzSheet.rowNumbers[0] === 8, `rowNumbers=${fzSheet.rowNumbers.slice(0, 3).join(',')}`);

  const ekFzSheet = ekFzResult.sheets[0];
  assert('EK-FZ 17-col sheet maps remarks to -1', ekFzSheet.columns.remarks === -1, JSON.stringify(ekFzSheet.columns));
  assert('EK-FZ 17-col sheet maps FZ1715 gate column', ekFzSheet.columns.outboundBayGate === 8 && ekFzSheet.columns.destination === 9);

  const noLeafY = await readActionPlanWorkbook(await buildFzGroupedWorkbook({ dropLeafLabel: 'Y' }), 'fz.xlsx');
  const noLeafYSheet = noLeafY.sheets[0];
  assert('Missing leaf label Y makes classY ambiguous, not guessed', noLeafYSheet.ambiguousFields.includes('classY') && noLeafYSheet.columns.classY === -1, JSON.stringify(noLeafYSheet.columns));

  const leafTotal = await readActionPlanWorkbook(await buildFzGroupedWorkbook({ leafTotalColumn: 34 }), 'fz.xlsx');
  const leafTotalSheet = leafTotal.sheets[0];
  assert('A leaf PAX/Total column is not mapped to any cabin', leafTotalSheet.columns.classF === FZ_COLS.classF && leafTotalSheet.columns.classY === FZ_COLS.classY && !Object.values(leafTotalSheet.columns).includes(34));
  assert('A leaf total column is kept only as optional cross-check', leafTotalSheet.leafTotalColumn === 34, String(leafTotalSheet.leafTotalColumn));

  const duplicateF = await readActionPlanWorkbook(await buildFzGroupedWorkbook({ splitF: true }), 'fz.xlsx');
  assert('Two separate F leaf ranges make classF ambiguous', duplicateF.sheets[0].ambiguousFields.includes('classF') && duplicateF.sheets[0].columns.classF === -1, JSON.stringify(duplicateF.sheets[0].ambiguousFields));

  const xlsResult = await readActionPlanWorkbook(new ArrayBuffer(8), 'old.xls');
  assert('.xls is rejected', xlsResult.error?.includes('Legacy .xls') === true, String(xlsResult.error));
  assert('Empty buffer gives an error, not a throw', (await readActionPlanWorkbook(new ArrayBuffer(0), 'a.xlsx')).error !== undefined);
  assert('Corrupted buffer gives an error, not a throw', (await readActionPlanWorkbook(new ArrayBuffer(64), 'broken.xlsx')).error !== undefined);
  assert('Unsupported extension is rejected', isSupportedExcelFileName('a.csv') === false && isSupportedExcelFileName('A.XLSM') === true && isSupportedExcelFileName('a.xlsx') === true);
  assert('Reference date from title without year uses current GST year', /^\d{4}-12-29$/.test(detectWorkbookReferenceDate([], 'FZ1690 Action Plan 29DEC') || ''));

  // --- Task 2: record extraction ---
  const ekStaging = parseActionPlanSheet(ekSheet, { referenceDate: '2026-12-29' });
  assert('EK 18-col yields 3 records and skips footer rows', ekStaging.length === 3, `len=${ekStaging.length}`);
  assert('Blank inbound row inherits inbound flight EK0222', ekStaging[1].record.inboundFlight === 'EK0222' && ekStaging[1].record.outboundFlight === 'EK0330', JSON.stringify(ekStaging[1].record));
  assert('Inherited inbound keeps STA, ETA, gate and origin', ekStaging[1].record.sta === '12:15/29' && ekStaging[1].record.origin === 'DFW' && ekStaging[1].record.inboundBayGate === 'D05/A12');
  assert('Date comes from day suffix with reference year and month', ekStaging[0].record.date === '2026-12-29', String(ekStaging[0].record.date));
  assert('EK → EK label and flights kept', ekStaging[0].formatLabel === 'EK → EK' && ekStaging[0].record.inboundFlight === 'EK0222' && ekStaging[0].record.outboundFlight === 'EK0502');
  assert('EK 18-col rows have no errors and footer rows are not parsed', ekStaging.every((s) => s.errors.length === 0) && ekStaging.every((s) => !/ACTION PLAN|Downloaded|Generated|LTA|Zeus/i.test(String(s.record.outboundFlight))), ekStaging.map((s) => s.errors.join(';')).join(' | '));

  const fzStaging = parseActionPlanSheet(fzSheet, { referenceDate: '2026-12-29' });
  assert('FZ 52-col yields 2 records (title, Zeus, LTA rows skipped)', fzStaging.length === 2, `len=${fzStaging.length}`);
  assert('FZ inbound with EK outbound is labelled FZ → EK', fzStaging[0].formatLabel === 'FZ → EK' && fzStaging[0].record.inboundFlight === 'FZ1686' && fzStaging[0].record.outboundFlight === 'EK0019', JSON.stringify(fzStaging[0].record));
  assert('FZ inbound with FZ outbound is labelled FZ → FZ and inherits FZ1686', fzStaging[1].formatLabel === 'FZ → FZ' && fzStaging[1].record.inboundFlight === 'FZ1686' && fzStaging[1].record.outboundFlight === 'FZ1839');
  assert('Gate case and suffix C32/C15a are preserved', fzStaging[1].record.outboundBayGate === 'C32/C15a' && fzStaging[1].record.outboundGate === 'C15a' && fzStaging[1].record.outboundStand === 'C32', JSON.stringify(fzStaging[1].record));
  assert('FZ pax come from leaf cabin columns: 0+0+0+3 = 3', fzStaging[0].record.classF === 0 && fzStaging[0].record.classY === 3 && fzStaging[0].record.paxCount === 3, JSON.stringify(fzStaging[0].record));
  assert('FZ Date-string conn time becomes 01:37 and minutes 97', fzStaging[0].record.connTime === '01:37' && fzStaging[0].record.connectionMinutes === 97, `${fzStaging[0].record.connTime} ${fzStaging[0].record.connectionMinutes}`);
  assert('Short conn time 0:47 becomes 00:47', fzStaging[1].record.connTime === '00:47');
  assert('Status MISCON maps to MISCONNECT and remarks are kept', fzStaging[1].record.statusText === 'MISCONNECT' && fzStaging[1].record.remarks === 'EK191/30DEC', `${fzStaging[1].record.statusText} ${fzStaging[1].record.remarks}`);
  assert('Inbound gate C31/ warns that the gate is missing', fzStaging[0].record.inboundBayGate === 'C31/' && fzStaging[0].warnings.some((w) => /Inbound gate is missing/.test(w)));
  assert('FZ rows keep destinations and pax mix', fzStaging[0].record.destination === 'MAN' && fzStaging[1].record.destination === 'WAW' && fzStaging[1].record.paxCount === 7);

  assert('1899 Date string conn time becomes 01:37', normalizeExcelConnTime('Sat Dec 30 1899 01:37:00 GMT+0000 (Coordinated Universal Time)')?.connTime === '01:37');
  assert('Short conn time 0:32 becomes 00:32', normalizeExcelConnTime('0:32')?.connTime === '00:32');
  assert('Negative conn time -0:06 is flagged', normalizeExcelConnTime('-0:06')?.warning !== undefined && normalizeExcelConnTime('-0:06')?.connTime === '-00:06');
  assert('Status MISCON maps to MISCONNECT and RUSHCON to RUSH CON', mapActionPlanStatus('MISCON') === 'MISCONNECT' && mapActionPlanStatus('RUSHCON') === 'RUSH CON' && mapActionPlanStatus('CONNECT') === 'CONNECT');

  const ekFzStaging = parseActionPlanSheet(ekFzSheet, { referenceDate: '2026-12-29' });
  assert('EK-FZ 17-col parses EK0305 → FZ1715 with gate C32/C15a', ekFzStaging.length === 1 && ekFzStaging[0].formatLabel === 'EK → FZ' && ekFzStaging[0].record.outboundFlight === 'FZ1715' && ekFzStaging[0].record.outboundBayGate === 'C32/C15a', JSON.stringify(ekFzStaging[0]?.record));

  const bareDigitsSheet = makeSheet(OFFICIAL_HEADERS, [
    ['0022', '12:15/29', '12:00/29', 'D05/A12', 'DFW', 'EK0502', '13:15/29', '13:15/29', 'D07/A14', 'BOM', 0, 2, 0, 9, 18, '01:15', 'CONNECT', ''],
  ]);
  const bareStaging = parseActionPlanSheet(bareDigitsSheet, { referenceDate: '2026-12-29' });
  assert('Outbound/inbound with no airline is rejected, not changed to EK', bareStaging[0].errors.some((e) => /no airline code/i.test(e)) && bareStaging[0].record.inboundFlight === '', JSON.stringify(bareStaging[0].errors));

  const zeroCabinsSheet = makeSheet([...OFFICIAL_HEADERS, 'TOTAL'], [
    ['EK0222', '12:15/29', '12:00/29', 'D05/A12', 'DFW', 'EK0502', '13:15/29', '13:15/29', 'D07/A14', 'BOM', 0, 0, 0, 0, 5, '01:15', 'CONNECT', '', 99],
  ]);
  const zeroCabins = parseActionPlanSheet(zeroCabinsSheet, { referenceDate: '2026-12-29' })[0];
  assert('Row with zero in all four cabins stays paxCount 0 and gets an invalid reason', zeroCabins.record.paxCount === 0 && zeroCabins.errors.some((r) => /Missing passenger count/i.test(r)), JSON.stringify(zeroCabins));
  assert('A total column never fills paxCount', zeroCabins.record.classY === 0 && zeroCabins.record.bags === 5);

  const mismatchedSheet = makeSheet([...OFFICIAL_HEADERS, 'TOTAL'], [
    ['EK0222', '12:15/29', '12:00/29', 'D05/A12', 'DFW', 'EK0502', '13:15/29', '13:15/29', 'D07/A14', 'BOM', 0, 0, 0, 3, 5, '01:15', 'CONNECT', '', 99],
  ]);
  const mismatched = parseActionPlanSheet(mismatchedSheet, { referenceDate: '2026-12-29' })[0];
  assert('Leaf total that differs from F+J+W+Y only adds a warning', mismatched.record.paxCount === 3 && mismatched.record.classY === 3 && mismatched.warnings.some((w) => /total/i.test(w)), JSON.stringify(mismatched.warnings));

  // --- Task 3: planner ---
  const existingPlan = [makePlan({ id: 'AP-1', classF: 0, classJ: 2, classW: 0, classY: 9, paxCount: 11 })];
  const plan1 = planActionPlanImport(ekStaging, existingPlan, { liveFlights: [], mode: 'confirmed', includeUpdates: false });
  assert('Unchanged existing connection is DUPLICATE', plan1.items.find((i) => i.existingRecordId === 'AP-1')?.outcome === 'DUPLICATE' && plan1.counts.duplicates === 1, JSON.stringify(plan1.items.map((i) => [i.outcome, i.existingRecordId, i.changedFields, i.reasons])));
  assert('New connections count as NEW', plan1.counts.new === 2, JSON.stringify(plan1.counts));

  const plan2 = planActionPlanImport(ekStaging, [], { liveFlights: [], mode: 'confirmed', includeUpdates: false });
  assert('First import plans 3 NEW records', plan2.counts.new === 3 && plan2.nextPlans.length === 3, JSON.stringify(plan2.counts));
  const again = planActionPlanImport(ekStaging, plan2.nextPlans, { liveFlights: [], mode: 'confirmed', includeUpdates: false });
  assert('Re-import of same file creates zero new records', again.counts.new === 0 && again.nextPlans.length === plan2.nextPlans.length && again.counts.duplicates === 3, JSON.stringify(again.counts));

  const changed = [{ ...ekStaging[0], record: { ...ekStaging[0].record, classY: 40, paxCount: 40, bags: 44 } }];
  const noConfirm = planActionPlanImport(changed, plan2.nextPlans, { liveFlights: [], mode: 'confirmed', includeUpdates: false });
  assert('Changed existing record waits for confirmation', noConfirm.items[0].outcome === 'UPDATE' && noConfirm.counts.updates === 1 && noConfirm.items[0].changedFields.includes('classY') && noConfirm.items[0].changedFields.includes('bags'), JSON.stringify(noConfirm.items[0]));
  assert('Unconfirmed update is not applied to nextPlans', noConfirm.nextPlans[0].classY === 9 && noConfirm.nextPlans[0].bags === 18, JSON.stringify({ y: noConfirm.nextPlans[0].classY, bags: noConfirm.nextPlans[0].bags }));
  const confirmedUpdate = planActionPlanImport(changed, plan2.nextPlans, { liveFlights: [], mode: 'confirmed', includeUpdates: true });
  assert('Confirmed update applies to nextPlans', confirmedUpdate.nextPlans[0].classY === 40 && confirmedUpdate.nextPlans[0].bags === 44 && confirmedUpdate.nextPlans[0].id === plan2.nextPlans[0].id, JSON.stringify(confirmedUpdate.nextPlans[0]));
  assert('Update keeps lifecycle and history fields', confirmedUpdate.nextPlans[0].createdAtGst === plan2.nextPlans[0].createdAtGst && confirmedUpdate.nextPlans[0].lifecycleStatus === plan2.nextPlans[0].lifecycleStatus);

  const gateChanged = [{ ...ekStaging[0], record: { ...ekStaging[0].record, outboundBayGate: 'A01/A1', outboundGate: 'A1', outboundStand: 'A01' } }];
  const liveFlights: any[] = [{ flightNumber: 'EK0502', gateNumber: 'A09/A21', scheduledoffblockTime: '2026-12-29T09:15:00.000Z' }];
  const conflict = planActionPlanImport(gateChanged, plan2.nextPlans, { liveFlights, mode: 'confirmed', includeUpdates: true });
  assert('Live gate difference is a CONFLICT', conflict.items[0].outcome === 'CONFLICT' && conflict.items[0].reasons.some((r) => /Live gate for EK0502/.test(r)), JSON.stringify(conflict.items[0]));
  assert('Conflicting record is not applied', conflict.nextPlans[0].outboundBayGate === 'D07/A14');
  const noLive = planActionPlanImport(gateChanged, plan2.nextPlans, { liveFlights: [], mode: 'confirmed', includeUpdates: true });
  assert('Gate change without a live gate is an UPDATE', noLive.items[0].outcome === 'UPDATE' && noLive.nextPlans[0].outboundGate === 'A1', JSON.stringify({ outcome: noLive.items[0].outcome, reasons: noLive.items[0].reasons, changed: noLive.items[0].changedFields, gate: noLive.nextPlans[0].outboundGate }));

  const completedExisting = [{ ...plan2.nextPlans[0], id: 'AP-COMP', lifecycleStatus: 'COMPLETED' as const }];
  const completedConflict = planActionPlanImport(changed, completedExisting, { liveFlights: [], mode: 'confirmed', includeUpdates: true });
  assert('Completed record is a CONFLICT when values change', completedConflict.items[0].outcome === 'CONFLICT' && completedConflict.items[0].reasons.some((r) => /COMPLETED/.test(r)), JSON.stringify(completedConflict.items[0]));

  const dupInFile = [ekStaging[2], { ...ekStaging[2], rowNumber: 99, record: { ...ekStaging[2].record, classY: 9, paxCount: 12 } }];
  const dupFilePlan = planActionPlanImport(dupInFile, [], { liveFlights: [], mode: 'confirmed', includeUpdates: true });
  assert('Same key twice in one file with different values is a CONFLICT', dupFilePlan.items[0].outcome === 'NEW' && dupFilePlan.items[1].outcome === 'CONFLICT' && dupFilePlan.items[1].reasons.some((r) => /twice in this file/.test(r)), JSON.stringify(dupFilePlan.items.map((i) => [i.outcome, i.reasons])));
  const identicalInFile = [ekStaging[2], { ...ekStaging[2], rowNumber: 98 }];
  const identicalPlan = planActionPlanImport(identicalInFile, [], { liveFlights: [], mode: 'confirmed', includeUpdates: true });
  assert('Identical repeated row in one file is a DUPLICATE', identicalPlan.counts.new === 1 && identicalPlan.counts.duplicates === 1, JSON.stringify(identicalPlan.counts));

  const bareStagingPlan = planActionPlanImport(bareStaging, [], { liveFlights: [], mode: 'confirmed', includeUpdates: true });
  assert('Invalid staged row is excluded from Import Valid', bareStagingPlan.items[0].outcome === 'INVALID' && bareStagingPlan.counts.new === 0 && bareStagingPlan.nextPlans.length === 0, JSON.stringify(bareStagingPlan.items[0]));

  const pasteDuplicate = planActionPlanImport(ekStaging.slice(0, 1), existingPlan, { liveFlights: [], mode: 'always', includeUpdates: true });
  assert('Paste mode keeps duplicate-key updates', pasteDuplicate.items[0].outcome === 'UPDATE' && pasteDuplicate.counts.updates === 1 && pasteDuplicate.duplicateKeys.length === 1 && pasteDuplicate.nextPlans[0].classY === 9);

  const fp1 = computeImportFingerprint(plan2, 'ap-v5');
  const fp2 = computeImportFingerprint(plan2, 'ap-v6');
  assert('Fingerprint changes with base version and with outcomes', fp1 !== fp2 && computeImportFingerprint(plan2, 'ap-v5') === fp1 && computeImportFingerprint(again, 'ap-v5') !== fp1);
  assert('Service exposes previewActionPlanImport and importActionPlan', typeof (ECCOperationsService as any).previewActionPlanImport === 'function' && typeof ECCOperationsService.importActionPlan === 'function');

  // --- Task 4: staged shared import with server recheck ---
  const originalFetch = globalThis.fetch;
  try {
    let calls: Array<{ method: string; url: string; body?: any }> = [];
    const installFetch = (handler: (method: string, url: string, body?: any) => { status: number; body: any }) => {
      calls = [];
      (globalThis as any).fetch = async (url: any, init: any = {}) => {
        const method = String(init.method || 'GET').toUpperCase();
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method, url: String(url), body });
        const out = handler(method, String(url), body);
        return { ok: out.status >= 200 && out.status < 300, status: out.status, json: async () => out.body } as any;
      };
    };

    ECCOperationsService.resetSyncForTesting();
    ECCOperationsService.applyServerSnapshot({ actionPlanVersion: 'ap-v7', initialized: true, clearedByUser: false, actionPlans: [], auditLogs: [] });
    const oneRecord = ekStaging.slice(0, 1);
    const previewEmpty = planActionPlanImport(oneRecord, [], { liveFlights: [], mode: 'confirmed', includeUpdates: true });
    const fpEmpty = computeImportFingerprint(previewEmpty, 'ap-v7');

    installFetch((method, url) => {
      if (method === 'GET' && url.includes('/api/action-plans')) {
        return {
          status: 200,
          body: {
            success: true,
            actionPlanVersion: 'ap-v9',
            initialized: true,
            clearedByUser: false,
            actionPlans: [makePlan({ id: 'AP-9', classY: 50, paxCount: 52, bags: 44 })],
          },
        };
      }
      throw new Error(`unexpected ${method} ${url}`);
    });
    const stale = await ECCOperationsService.importActionPlanStagedShared(oneRecord, [], { includeUpdates: true, expectedVersion: 'ap-v7', expectedFingerprint: fpEmpty });
    assert('Changed server snapshot blocks the commit as stale', stale.stale === true && calls.some((c) => c.method === 'GET'), JSON.stringify(calls.map((c) => c.method)));
    assert('No commit POST is sent when stale', calls.every((c) => !(c.method === 'POST' && c.url.includes('/api/action-plans/commit'))));

    ECCOperationsService.resetSyncForTesting();
    ECCOperationsService.applyServerSnapshot({ actionPlanVersion: 'ap-v7', initialized: true, clearedByUser: false, actionPlans: [], auditLogs: [] });
    const iso = new Date().toISOString();
    let postBody: any = null;
    installFetch((method, url, body) => {
      if (method === 'GET' && url.includes('/api/action-plans')) {
        return { status: 200, body: { success: true, actionPlanVersion: 'ap-v7', initialized: true, clearedByUser: false, actionPlans: [] } };
      }
      if (method === 'POST' && url.includes('/api/action-plans/commit')) {
        postBody = body;
        return {
          status: 200,
          body: {
            success: true,
            actionPlanVersion: 'ap-v8',
            updatedAt: iso,
            updatedBy: 'tester',
            snapshot: { actionPlanVersion: 'ap-v8', initialized: true, clearedByUser: false, updatedAt: iso, updatedBy: 'tester', actionPlans: body.actionPlans, auditLogs: [] },
          },
        };
      }
      throw new Error(`unexpected ${method} ${url}`);
    });
    const ok = await ECCOperationsService.importActionPlanStagedShared(oneRecord, [], { includeUpdates: true, expectedVersion: 'ap-v7', expectedFingerprint: fpEmpty, updatedBy: 'tester' });
    assert('Matching snapshot commits and reports counts', ok.stale === false && ok.actionPlanVersion === 'ap-v8' && ok.importedCount === 1 && ok.updatedCount === 0, JSON.stringify(ok));
    assert('Commit POST sends the freshly fetched version as baseVersion', postBody?.baseVersion === 'ap-v7' && postBody?.actionPlans?.length === 1, JSON.stringify(postBody && { baseVersion: postBody.baseVersion, n: postBody.actionPlans?.length }));
    assert('Local plans show the committed record', ECCOperationsService.getActionPlans().length === 1);

    ECCOperationsService.resetSyncForTesting();
    ECCOperationsService.applyServerSnapshot({ actionPlanVersion: 'ap-v7', initialized: true, clearedByUser: false, actionPlans: [], auditLogs: [] });
    const conflictSnapshot = { actionPlanVersion: 'ap-v9', initialized: true, clearedByUser: false, updatedAt: iso, updatedBy: 'other', actionPlans: [makePlan({ id: 'AP-X' })], auditLogs: [] };
    installFetch((method) => {
      if (method === 'GET') {
        return { status: 200, body: { success: true, actionPlanVersion: 'ap-v7', initialized: true, clearedByUser: false, actionPlans: [] } };
      }
      return { status: 409, body: { success: false, conflict: true, snapshot: conflictSnapshot } };
    });
    const racy = await ECCOperationsService.importActionPlanStagedShared(oneRecord, [], { includeUpdates: true, expectedVersion: 'ap-v7', expectedFingerprint: fpEmpty });
    assert('A 409 response is returned as stale, not saved', racy.stale === true && racy.snapshot.actionPlanVersion === 'ap-v9', JSON.stringify(racy));
    assert('After a conflict the local snapshot is the server one', ECCOperationsService.getActionPlanVersion() === 'ap-v9' && ECCOperationsService.getActionPlans().some((p) => p.id === 'AP-X'));
  } finally {
    globalThis.fetch = originalFetch;
  }

  // --- Task 5: modal UI ---
  const html = renderToStaticMarkup(
    React.createElement(ActionPlanExcelImport, { liveFlights: [], onImported: () => {}, onClose: () => {} })
  );
  const followUpSource = fs.readFileSync(path.resolve(process.cwd(), 'src/components/operations/OperationsFollowUpCenter.tsx'), 'utf-8');
  const excelImportSource = fs.readFileSync(path.resolve(process.cwd(), 'src/components/operations/ActionPlanExcelImport.tsx'), 'utf-8');
  assert('Excel tab shows both drop prompt and browse control', html.includes('Drag &amp; Drop Excel File') && html.includes('Browse Files'), html.slice(0, 200));
  assert('Accept list is .xlsx and .xlsm only', html.includes('accept=".xlsx,.xlsm"'));
  assert('Modal offers Paste and Excel tabs', followUpSource.includes('Paste Action Plan') && followUpSource.includes('Drag & Drop Excel'));
  assert('Existing paste handler and buttons are still present', followUpSource.includes('handleImportActionPlan') && followUpSource.includes('Run ECC Import & Validate') && followUpSource.includes('handleLoadSampleActionPlan'));
  assert('Preview actions exist', excelImportSource.includes('Import Valid') && excelImportSource.includes('Replace File') && excelImportSource.includes('Update existing records') && excelImportSource.includes('Clear'));
  assert('Excel import uses the staged shared commit with recheck', excelImportSource.includes('importActionPlanStagedShared') && excelImportSource.includes('computeImportFingerprint') && excelImportSource.includes('planActionPlanImport'));
  const excelViolations = ThemeComplianceScanner.scanFileContent('src/components/operations/ActionPlanExcelImport.tsx', excelImportSource);
  assert('Excel import component passes ThemeComplianceScanner', excelViolations.violations.length === 0, JSON.stringify(excelViolations.violations.slice(0, 3)));
  const followUpViolations = ThemeComplianceScanner.scanFileContent('src/components/operations/OperationsFollowUpCenter.tsx', followUpSource);
  assert('OperationsFollowUpCenter still passes ThemeComplianceScanner', followUpViolations.violations.length === 0, JSON.stringify(followUpViolations.violations.slice(0, 3)));

  // --- Task 7: shared header detection and pasted-text reader ---
  const fzTsv = await toClipboardTsv(await buildFzGroupedWorkbook());
  const fzRows = splitDelimitedText(fzTsv);
  const fzDetection = detectActionPlanColumns(fzRows, { collapseAdjacentDuplicates: true })!;
  const fzPasted = parseActionPlanPastedText(fzTsv);
  const ek18Tsv = await toClipboardTsv(await buildOfficial18ColWorkbook());
  assert(
    'Pasted FZ text finds the header band and outbound Flt# column',
    !!fzDetection && fzDetection.headerRowIndex === 5 && fzDetection.columns.outboundFlight === 16,
    fzDetection ? `headerRowIndex=${fzDetection.headerRowIndex} outbound=${fzDetection.columns.outboundFlight} ambiguous=${fzDetection.ambiguousFields.join(',')}` : 'null'
  );
  assert(
    'Adjacent repeated F header (F F) collapses to column 29',
    fzDetection.columns.classF === 29 && fzDetection.columns.classJ === 31 && fzDetection.columns.classY === 33,
    `F=${fzDetection.columns.classF} J=${fzDetection.columns.classJ} W=${fzDetection.columns.classW} Y=${fzDetection.columns.classY}`
  );
  assert('No field points at the repeated F copy in column 30', !Object.values(fzDetection.columns).includes(30), JSON.stringify(fzDetection.columns));
  assert('No field points at the Pax group or a total column', !Object.values(fzDetection.columns).includes(34), JSON.stringify(fzDetection.columns));
  assert(
    'Pasted FZ text yields FZ → EK and FZ → FZ records',
    !!fzPasted && fzPasted.length === 2 && fzPasted.some((s) => s.formatLabel === 'FZ → EK') && fzPasted.some((s) => s.formatLabel === 'FZ → FZ'),
    JSON.stringify((fzPasted || []).map((s) => [s.formatLabel, s.record.inboundFlight, s.record.outboundFlight]))
  );
  assert(
    'Pasted FZ records skip title, Zeus, LTA and footer rows',
    !!fzPasted && fzPasted.every((s) => !/ACTION PLAN|Zeus|LTA|Downloaded|Generated/i.test(String(s.record.outboundFlight))),
    JSON.stringify((fzPasted || []).map((s) => s.record.outboundFlight))
  );
  assert('Pasted FZ Date-string conn time becomes 01:37', fzPasted !== null && fzPasted[0].record.connTime === '01:37', String(fzPasted?.[0]?.record.connTime));
  assert('Pasted FZ rows carry date 2026-12-29 and status MISCONNECT', fzPasted !== null && fzPasted[0].record.date === '2026-12-29' && fzPasted[1].record.statusText === 'MISCONNECT', JSON.stringify(fzPasted && fzPasted.map((s) => [s.record.date, s.record.statusText])));
  const ekPasted = parseActionPlanPastedText(ek18Tsv);
  assert('Pasted 18-column EK text still reads 3 rows', ekPasted !== null && ekPasted.length === 3 && ekPasted[0].record.inboundFlight === 'EK0222' && ekPasted[0].record.outboundFlight === 'EK0502', String(ekPasted?.length));
  assert(
    'Plain 18-column TSV keeps the old layout decision',
    shouldUseDetectedPasteLayout(detectActionPlanColumns(splitDelimitedText(ek18Tsv)), 3, 3) === false
  );
  assert('FZ TSV chooses the detected layout', shouldUseDetectedPasteLayout(fzDetection, 6, 6) === true);
  assert('Shorthand paste (no header) returns null', parseActionPlanPastedText('EK001,EK414,SYD,32,A14,WCHR') === null);
  assert('Quoted cell with a tab inside stays one cell', splitDelimitedText('a\t"b\tc"\r\nd\te\r\n')[0][1] === 'b\tc', JSON.stringify(splitDelimitedText('a\t"b\tc"\r\nd\te\r\n')));
  assert('Doubled quotes inside a quoted cell decode to one quote', splitDelimitedText('a,"b""c"\r\n1,2')[0][1] === 'b"c', JSON.stringify(splitDelimitedText('a,"b""c"\r\n1,2')));
  assert('Trailing empty pasted row is dropped', splitDelimitedText('a,b\r\n1,2\r\n\r\n').length === 2);
  const fzSplitTsv = await toClipboardTsv(await buildFzGroupedWorkbook({ splitF: true }));
  const fzSplitDetection = detectActionPlanColumns(splitDelimitedText(fzSplitTsv), { collapseAdjacentDuplicates: true })!;
  assert('New header overlap blocks reading, never guesses', fzSplitDetection.ambiguousFields.includes('classF') && parseActionPlanPastedText(fzSplitTsv) === null, JSON.stringify(fzSplitDetection.ambiguousFields));

  // Real FZ sheets put the destination in the second cell of the merged Dest header range.
  const destHeader = OFFICIAL_HEADERS.flatMap((h) => (h === 'Destination' ? ['Dest', 'Dest'] : [h]));
  const destDataRow: CellInput[] = ['EK0700', '12:00/29', '12:05/29', 'D05/A12', 'DFW', 'EK0701', '14:00/29', '14:00/29', 'D07/A14', '', 'BOM', 0, 0, 0, 5, 5, '02:00', 'CONNECT', ''];
  const destSheet = makeSheet(destHeader, [destDataRow]);
  const destParsed = parseActionPlanSheet(destSheet, { referenceDate: '2026-12-29' });
  assert('Destination in the second cell of the Dest header range is read (sheet)', destParsed.length === 1 && destParsed[0].record.destination === 'BOM', JSON.stringify(destParsed[0]?.record.destination));
  const destTsv = `${destHeader.join('\t')}\r\n${destDataRow.map((c) => String(c ?? '')).join('\t')}`;
  const destPasted = parseActionPlanPastedText(destTsv, { referenceDate: '2026-12-29' });
  assert('Destination in the second cell of the Dest header range is read (paste)', destPasted !== null && destPasted.length === 1 && destPasted[0].record.destination === 'BOM', JSON.stringify(destPasted?.[0]?.record.destination));

  // EK 18-column paste keeps the old parser, but footer lines are not flight rows.
  const legacyEkRows = parseRawActionPlanText(ek18Tsv);
  assert('Legacy EK 18-col parser returns 3 rows and skips Downloaded by / Generated Date footers', legacyEkRows.length === 3 && legacyEkRows.every((r) => !!r.outboundFlight), JSON.stringify(legacyEkRows.map((r) => [r.inboundFlight, r.outboundFlight])));
  const legacyShorthandRows = parseRawActionPlanText('EK001,EK414,SYD,32,A14,WCHR\nEK001,EK077,NCE,16,C28,VIP');
  assert('Legacy shorthand parser counts are unchanged', legacyShorthandRows.length === 2 && legacyShorthandRows[0].inboundFlight === 'EK001' && legacyShorthandRows[0].outboundFlight === 'EK414');

  // --- Task 8: FZ paste routed through the shared reader ---
  const oldParserSource = fs.readFileSync(path.resolve(process.cwd(), 'src/services/eccOperationsService.ts'), 'utf-8');
  assert('Paste handler uses the shared pasted-text reader before the old parser result', followUpSource.includes('parseActionPlanPastedText(importText') && followUpSource.includes('shouldUseDetectedPasteLayout('));
  assert('Old parser call and its code remain', followUpSource.includes('parseRawActionPlanText(importText)') && oldParserSource.includes('export function parseRawActionPlanText'));
  assert('Paste UI text and buttons are unchanged', followUpSource.includes('Run ECC Import & Validate') && followUpSource.includes('handleLoadSampleActionPlan') && followUpSource.includes('placeholder="InboundFlt'));

  console.log(`=== ACTION PLAN EXCEL IMPORT TESTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Test crashed:', err);
  process.exit(1);
});
