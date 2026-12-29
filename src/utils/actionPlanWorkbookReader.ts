/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import ExcelJS from 'exceljs';
import {
  ACTION_PLAN_FIELDS,
  ActionPlanColumnMap,
  ActionPlanField,
  ActionPlanSheet,
  ActionPlanWorkbookReadResult,
} from '../types/actionPlanImport';

export const MAX_EXCEL_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_EXCEL_DATA_ROWS = 5000;

const SUPPORTED_EXTENSIONS = ['.xlsx', '.xlsm'];
const LEGACY_MESSAGE = 'Legacy .xls is not supported. Save as .xlsx and try again.';

export function isSupportedExcelFileName(name: string): boolean {
  const lower = (name || '').trim().toLowerCase();
  return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Normalize a header cell label for comparison. */
export function normalizeHeaderLabel(raw: string): string {
  return (raw || '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .toUpperCase()
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .replace(/[.:]+$/g, '');
}

type TokenKind =
  | { kind: 'field'; field: ActionPlanField }
  | { kind: 'fltHash' }
  | { kind: 'bayGate' }
  | { kind: 'ignored' };

const TOKEN_TABLE: Record<string, TokenKind> = {
  INBOUNDFLT: { kind: 'field', field: 'inboundFlight' },
  'INBOUND FLT': { kind: 'field', field: 'inboundFlight' },
  'INBOUND FLIGHT': { kind: 'field', field: 'inboundFlight' },
  OUTBOUNDFLT: { kind: 'field', field: 'outboundFlight' },
  'OUTBOUND FLT': { kind: 'field', field: 'outboundFlight' },
  'OUTBOUND FLIGHT': { kind: 'field', field: 'outboundFlight' },
  'FLT#': { kind: 'fltHash' },
  'FLT #': { kind: 'fltHash' },
  'FLIGHT#': { kind: 'fltHash' },
  STA: { kind: 'field', field: 'sta' },
  'ETA/ATA': { kind: 'field', field: 'etaAta' },
  ETA: { kind: 'field', field: 'etaAta' },
  ATA: { kind: 'field', field: 'etaAta' },
  LTA: { kind: 'ignored' },
  'BAY/GATE': { kind: 'bayGate' },
  ORIGIN: { kind: 'field', field: 'origin' },
  ORG: { kind: 'field', field: 'origin' },
  STD: { kind: 'field', field: 'std' },
  'ETD/ATD': { kind: 'field', field: 'etdCtd' },
  ETD: { kind: 'field', field: 'etdCtd' },
  ATD: { kind: 'field', field: 'etdCtd' },
  AIRBORNE: { kind: 'ignored' },
  DEST: { kind: 'field', field: 'destination' },
  DESTINATION: { kind: 'field', field: 'destination' },
  F: { kind: 'field', field: 'classF' },
  J: { kind: 'field', field: 'classJ' },
  W: { kind: 'field', field: 'classW' },
  Y: { kind: 'field', field: 'classY' },
  BAGS: { kind: 'field', field: 'bags' },
  BAG: { kind: 'field', field: 'bags' },
  'CONN TIME': { kind: 'field', field: 'connTime' },
  'CONNECTION TIME': { kind: 'field', field: 'connTime' },
  'CONNECT TIME': { kind: 'field', field: 'connTime' },
  STATUS: { kind: 'field', field: 'statusText' },
  REMARKS: { kind: 'field', field: 'remarks' },
  REMARK: { kind: 'field', field: 'remarks' },
  // "PAX" is a merged group heading (Pax -> F/J/W/Y). It counts as a header token
  // so the header band is detected, but it is never mapped to a field.
  PAX: { kind: 'ignored' },
  'PAX TOTAL': { kind: 'ignored' },
  TOTAL: { kind: 'ignored' },
};

function tokenFor(label: string): TokenKind | null {
  if (!label) return null;
  return TOKEN_TABLE[label] || null;
}

export function isRecognizedHeaderToken(label: string): boolean {
  return tokenFor(normalizeHeaderLabel(label)) !== null;
}

function countHeaderTokens(row: string[]): number {
  let count = 0;
  for (const cell of row) {
    if (isRecognizedHeaderToken(cell)) count++;
  }
  return count;
}

/** Cell value to plain text. Formula cells use only their cached result. */
function cellText(value: any): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) {
      return value.richText.map((rt: any) => rt?.text || '').join('');
    }
    if (value.formula !== undefined || value.sharedFormula !== undefined) {
      return cellText(value.result);
    }
    if (value.text !== undefined) return String(value.text);
    if (value.error !== undefined) return '';
    return '';
  }
  return String(value);
}

function emptyColumnMap(): ActionPlanColumnMap {
  const map = {} as ActionPlanColumnMap;
  for (const field of ACTION_PLAN_FIELDS) map[field] = -1;
  return map;
}

export interface DetectedHeader {
  headerRowIndex: number;
  lastHeaderRowIndex: number;
  columns: ActionPlanColumnMap;
  ambiguousFields: ActionPlanField[];
  leafTotalColumn?: number;
  tokenCount: number;
}

/**
 * Finds the header band in a grid (merged cells already filled) and maps
 * Action Plan fields to 0-based columns. Never guesses a cabin column.
 */
export function detectHeaderInGrid(rows: string[][]): DetectedHeader | null {
  const scanLimit = Math.min(rows.length, 30);
  let bestIndex = -1;
  let bestCount = 0;
  for (let r = 0; r < scanLimit; r++) {
    const count = countHeaderTokens(rows[r] || []);
    if (count > bestCount) {
      bestCount = count;
      bestIndex = r;
    }
  }
  if (bestIndex < 0 || bestCount < 5) return null;

  // Header band: the label row, then up to 4 rows below that still carry header tokens.
  const headerRows: string[][] = [rows[bestIndex] || []];
  let lastHeaderRowIndex = bestIndex;
  for (let r = bestIndex + 1; r <= Math.min(bestIndex + 4, rows.length - 1); r++) {
    const row = rows[r] || [];
    if (countHeaderTokens(row) >= 2) {
      headerRows.push(row);
      lastHeaderRowIndex = r;
    } else {
      break;
    }
  }

  const width = Math.max(...headerRows.map((row) => row.length), 0);
  const columns = emptyColumnMap();
  const claims: Partial<Record<ActionPlanField, number[]>> = {};
  const fltCols: number[] = [];
  const bayCols: number[] = [];
  let leafTotalColumn: number | undefined;

  const claim = (field: ActionPlanField, col: number) => {
    if (!claims[field]) claims[field] = [];
    if (!claims[field]!.includes(col)) claims[field]!.push(col);
  };

  // A merged heading repeats across its range. Only the first column of a run of
  // identical labels in a header row can claim a field; the copies are ignored.
  const runStarts: boolean[][] = headerRows.map((row) => {
    const starts: boolean[] = [];
    let previous = '';
    for (let c = 0; c < width; c++) {
      const label = normalizeHeaderLabel(row[c] || '');
      starts[c] = label.length > 0 && label !== previous;
      previous = label;
    }
    return starts;
  });

  const leafTokenAt = (c: number): TokenKind | null => {
    for (let h = 0; h < headerRows.length; h++) {
      if (!runStarts[h][c]) continue;
      const candidate = tokenFor(normalizeHeaderLabel(headerRows[h][c] || ''));
      if (!candidate) continue;
      if (candidate.kind === 'ignored') continue;
      return candidate;
    }
    return null;
  };

  for (let c = 0; c < width; c++) {
    // Leaf label: first header-band label that identifies a concrete field.
    // Group headings (PAX) and ignored tokens (LTA, AIRBORNE) are skipped.
    const token = leafTokenAt(c);
    if (!token) continue;
    if (token.kind === 'field') {
      claim(token.field, c);
    } else if (token.kind === 'fltHash') {
      fltCols.push(c);
    } else if (token.kind === 'bayGate') {
      bayCols.push(c);
    }
  }

  // Optional leaf total column: own top label is PAX/TOTAL and no F/J/W/Y leaf sits in it.
  for (let c = 0; c < width; c++) {
    if (leafTotalColumn !== undefined) break;
    let own = '';
    for (let h = 0; h < headerRows.length; h++) {
      if (!runStarts[h][c]) continue;
      const label = normalizeHeaderLabel(headerRows[h][c] || '');
      if (label) {
        own = label;
        break;
      }
    }
    if (own === 'TOTAL' || own === 'PAX TOTAL') {
      leafTotalColumn = c;
    }
  }

  // FLT# columns: first is inbound, second is outbound.
  if (fltCols.length > 2) {
    claim('inboundFlight', fltCols[0]);
    claim('outboundFlight', fltCols[1]);
  } else if (fltCols.length === 2) {
    claim('inboundFlight', fltCols[0]);
    claim('outboundFlight', fltCols[1]);
  } else if (fltCols.length === 1) {
    claim('outboundFlight', fltCols[0]);
  }
  // BAY/GATE columns: first is inbound, second is outbound.
  if (bayCols.length >= 2) {
    claim('inboundBayGate', bayCols[0]);
    claim('outboundBayGate', bayCols[1]);
  } else if (bayCols.length === 1) {
    claim('outboundBayGate', bayCols[0]);
  }

  const ambiguousFields: ActionPlanField[] = [];
  for (const field of ACTION_PLAN_FIELDS) {
    const cols = claims[field] || [];
    const unique = Array.from(new Set(cols));
    if (unique.length === 0) {
      columns[field] = -1;
      continue;
    }
    if (unique.length > 1) {
      columns[field] = -1;
      ambiguousFields.push(field);
    } else {
      columns[field] = unique[0];
    }
  }
  if (fltCols.length > 2) {
    if (!ambiguousFields.includes('inboundFlight')) ambiguousFields.push('inboundFlight');
    if (!ambiguousFields.includes('outboundFlight')) ambiguousFields.push('outboundFlight');
    columns.inboundFlight = -1;
    columns.outboundFlight = -1;
  }
  if (bayCols.length > 2) {
    if (!ambiguousFields.includes('inboundBayGate')) ambiguousFields.push('inboundBayGate');
    if (!ambiguousFields.includes('outboundBayGate')) ambiguousFields.push('outboundBayGate');
    columns.inboundBayGate = -1;
    columns.outboundBayGate = -1;
  }
  // Two separate F (or J/W/Y) leaf ranges: claim() already collected both columns.
  for (const cabin of ['classF', 'classJ', 'classW', 'classY'] as ActionPlanField[]) {
    if (columns[cabin] === -1 && (claims[cabin] || []).length > 1 && !ambiguousFields.includes(cabin)) {
      ambiguousFields.push(cabin);
    }
  }
  // A missing required field (no inbound/outbound flight or no single leaf cabin
  // label) is never guessed. It needs the operator's choice.
  const REQUIRED_FIELDS: ActionPlanField[] = [
    'inboundFlight',
    'outboundFlight',
    'classF',
    'classJ',
    'classW',
    'classY',
  ];
  for (const field of REQUIRED_FIELDS) {
    if (columns[field] === -1 && !ambiguousFields.includes(field)) {
      ambiguousFields.push(field);
    }
  }

  return {
    headerRowIndex: bestIndex,
    lastHeaderRowIndex,
    columns,
    ambiguousFields,
    leafTotalColumn,
    tokenCount: bestCount,
  };
}

const MONTHS: Record<string, string> = {
  JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
};

function currentGstYear(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric' }).format(new Date());
  } catch {
    return String(new Date().getFullYear());
  }
}

/**
 * Reference date (YYYY-MM-DD) from a Generated Date row or from a title like "29Dec".
 * Falls back to undefined; the caller then uses the current GST date.
 */
export function detectWorkbookReferenceDate(sheetNames: string[], allText: string): string | undefined {
  const haystack = `${sheetNames.join('\n')}\n${allText}`;

  const generated = haystack.match(/Generated\s*Date\s*:\s*(\d{1,2})[-/](\d{1,2})[-/](\d{4})/i);
  if (generated) {
    const day = generated[1].padStart(2, '0');
    const month = generated[2].padStart(2, '0');
    return `${generated[3]}-${month}-${day}`;
  }

  const titled = haystack.match(/(\d{1,2})\s*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\b/i);
  if (titled) {
    const day = titled[1].padStart(2, '0');
    const month = MONTHS[titled[2].toUpperCase()];
    if (month) return `${currentGstYear()}-${month}-${day}`;
  }
  return undefined;
}

function buildSheet(name: string, grid: string[][]): ActionPlanSheet | null {
  const detected = detectHeaderInGrid(grid);
  if (!detected) return null;

  const titleScan = grid.slice(0, 30).some((row) => row.some((cell) => /ACTION\s*PLAN/i.test(cell)));
  const score = detected.tokenCount + (titleScan ? 10 : 0);

  const headerRows: string[][] = [];
  for (let r = detected.headerRowIndex; r <= detected.lastHeaderRowIndex; r++) {
    headerRows.push(grid[r] || []);
  }
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  for (let r = detected.lastHeaderRowIndex + 1; r < grid.length; r++) {
    if (rows.length >= MAX_EXCEL_DATA_ROWS) break;
    rows.push(grid[r] || []);
    rowNumbers.push(r + 1);
  }

  return {
    name,
    headerRowIndex: detected.headerRowIndex,
    headerRows,
    rows,
    rowNumbers,
    columns: detected.columns,
    ambiguousFields: detected.ambiguousFields,
    leafTotalColumn: detected.leafTotalColumn,
    score,
  };
}

export async function readActionPlanWorkbook(
  buffer: ArrayBuffer,
  fileName: string
): Promise<ActionPlanWorkbookReadResult> {
  const warnings: string[] = [];
  const lower = (fileName || '').trim().toLowerCase();

  if (lower.endsWith('.xls')) {
    return { sheets: [], warnings, error: LEGACY_MESSAGE };
  }
  if (!isSupportedExcelFileName(fileName)) {
    return { sheets: [], warnings, error: 'Unsupported file type. Use .xlsx or .xlsm.' };
  }
  if (!buffer || buffer.byteLength === 0) {
    return { sheets: [], warnings, error: 'The file is empty.' };
  }
  if (buffer.byteLength > MAX_EXCEL_FILE_BYTES) {
    return { sheets: [], warnings, error: 'File is larger than 10 MB.' };
  }

  let wb: ExcelJS.Workbook;
  try {
    wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
  } catch {
    return {
      sheets: [],
      warnings,
      error: 'The workbook could not be read. It may be corrupted or password protected.',
    };
  }

  if (!wb.worksheets || wb.worksheets.length === 0) {
    return { sheets: [], warnings, error: 'No readable worksheets found in the file.' };
  }

  const sheets: ActionPlanSheet[] = [];
  const textParts: string[] = [];
  const sheetNames: string[] = [];

  for (const ws of wb.worksheets) {
    sheetNames.push(ws.name);
    const rowCount = Math.min(ws.rowCount || 0, MAX_EXCEL_DATA_ROWS + 40);
    const columnCount = Math.min(ws.columnCount || 0, 80);
    const grid: string[][] = [];
    for (let r = 1; r <= rowCount; r++) {
      const row = ws.getRow(r);
      const cells: string[] = [];
      for (let c = 1; c <= columnCount; c++) {
        const cell = row.getCell(c);
        const source = cell.isMerged && cell.master ? (cell.master as ExcelJS.Cell) : cell;
        const text = cellText(source.value);
        cells.push(text);
        if (c <= 12 && r <= 30 && text) textParts.push(text);
      }
      grid.push(cells);
    }
    const sheet = buildSheet(ws.name, grid);
    if (sheet) {
      if (sheet.rows.length >= MAX_EXCEL_DATA_ROWS) {
        warnings.push(`Only the first ${MAX_EXCEL_DATA_ROWS} rows were read.`);
      }
      sheets.push(sheet);
    }
  }

  sheets.sort((a, b) => b.score - a.score);
  if (sheets.length === 0) {
    return { sheets: [], warnings, error: 'No Action Plan sheet was found in this file.' };
  }

  const referenceDate = detectWorkbookReferenceDate(sheetNames, textParts.join('\n'));
  return { sheets, referenceDate, warnings };
}
