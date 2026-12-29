/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ActionPlanSheet,
  ActionPlanStagingRecord,
} from '../types/actionPlanImport';
import {
  ActionPlanHeaderDetection,
  detectActionPlanColumns,
} from './actionPlanHeaderDetection';
import { parseActionPlanSheet } from './actionPlanExcelParser';
import { detectWorkbookReferenceDate } from './actionPlanWorkbookReader';

function parseDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' && current.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Splits pasted delimited text into a grid. Tab wins when the first line holds a
 * tab, else comma. Handles "..." quoting and doubled "" quotes. Drops trailing
 * empty rows.
 */
export function splitDelimitedText(text: string): string[][] {
  const normalized = (text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) return [];
  const lines = normalized.split('\n');
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  return lines.map((line) => parseDelimitedLine(line, delimiter));
}

function gstTodayIso(now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dubai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/**
 * Reads pasted Action Plan text (18-column EK layout, 52-column FZ grouped layout,
 * TSV or CSV) with the same header detection as the Excel reader. Returns null when
 * no header row is found or when the header band is ambiguous (paste has no mapping
 * panel, so the old parser path is then used).
 */
export function parseActionPlanPastedText(
  text: string,
  options?: { referenceDate?: string; now?: Date }
): ActionPlanStagingRecord[] | null {
  const rows = splitDelimitedText(text);
  if (rows.length === 0) return null;
  const detection = detectActionPlanColumns(rows, { collapseAdjacentDuplicates: true });
  if (!detection || detection.ambiguousFields.length > 0) return null;

  const referenceDate =
    options?.referenceDate ??
    detectWorkbookReferenceDate([], text) ??
    gstTodayIso(options?.now);

  const headerRows = rows.slice(detection.headerRowIndex, detection.lastHeaderRowIndex + 1);
  const dataRows = rows.slice(detection.lastHeaderRowIndex + 1);
  const sheetName = 'Pasted Text';
  const sheet: ActionPlanSheet = {
    name: sheetName,
    headerRowIndex: detection.headerRowIndex,
    headerRows,
    rows: dataRows,
    rowNumbers: dataRows.map((_, i) => detection.lastHeaderRowIndex + 2 + i),
    columns: detection.columns,
    ambiguousFields: detection.ambiguousFields,
    leafTotalColumn: detection.leafTotalColumn,
    score: 1,
  };

  return parseActionPlanSheet(sheet, { referenceDate, sheetName }).map((staging) => ({
    ...staging,
    origin: 'PASTE',
  }));
}

/**
 * Chooses the detected layout over the old fixed-position parser when the header
 * band places the flights somewhere else (FZ grouped layout), or when the old parser
 * found nothing and the detected reader found rows.
 */
export function shouldUseDetectedPasteLayout(
  detection: ActionPlanHeaderDetection | null,
  oldParserRowCount: number,
  detectedRowCount: number
): boolean {
  if (!detection) return false;
  if (detection.columns.inboundFlight !== 0 || detection.columns.outboundFlight !== 5) return true;
  return oldParserRowCount === 0 && detectedRowCount > 0;
}
