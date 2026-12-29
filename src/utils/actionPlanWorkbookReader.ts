/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import ExcelJS from 'exceljs';
import {
  ActionPlanColumnMap,
  ActionPlanField,
  ActionPlanSheet,
  ActionPlanWorkbookReadResult,
} from '../types/actionPlanImport';
import {
  ActionPlanHeaderDetection,
  countHeaderTokens,
  detectActionPlanColumns,
  isRecognizedHeaderToken,
  normalizeHeaderLabel,
} from './actionPlanHeaderDetection';

export { isRecognizedHeaderToken, normalizeHeaderLabel };

export const MAX_EXCEL_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_EXCEL_DATA_ROWS = 5000;

const SUPPORTED_EXTENSIONS = ['.xlsx', '.xlsm'];
const LEGACY_MESSAGE = 'Legacy .xls is not supported. Save as .xlsx and try again.';

export function isSupportedExcelFileName(name: string): boolean {
  const lower = (name || '').trim().toLowerCase();
  return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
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

export interface DetectedHeader extends ActionPlanHeaderDetection {
  tokenCount: number;
}

/**
 * Finds the header band in a grid (merged cells already filled) and maps
 * Action Plan fields to 0-based columns. Never guesses a cabin column.
 * The scoring and mapping rules live in the shared detector.
 */
export function detectHeaderInGrid(rows: string[][]): DetectedHeader | null {
  const detection = detectActionPlanColumns(rows);
  if (!detection) return null;
  const headerRow = rows[detection.headerRowIndex] || [];
  return {
    ...detection,
    tokenCount: countHeaderTokens(headerRow),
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

  const columns: ActionPlanColumnMap = detected.columns;
  const ambiguousFields: ActionPlanField[] = detected.ambiguousFields;

  return {
    name,
    headerRowIndex: detected.headerRowIndex,
    headerRows,
    rows,
    rowNumbers,
    columns,
    ambiguousFields,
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
