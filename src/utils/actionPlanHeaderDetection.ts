/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ACTION_PLAN_FIELDS,
  ActionPlanColumnMap,
  ActionPlanField,
} from '../types/actionPlanImport';

export interface ActionPlanHeaderDetection {
  /** 0-based grid index of the header row that holds the labels. */
  headerRowIndex: number;
  /** 0-based grid index of the last row in the header band. */
  lastHeaderRowIndex: number;
  columns: ActionPlanColumnMap;
  ambiguousFields: ActionPlanField[];
  leafTotalColumn?: number;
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

export function countHeaderTokens(row: string[]): number {
  let count = 0;
  for (const cell of row) {
    if (isRecognizedHeaderToken(cell)) count++;
  }
  return count;
}

function emptyColumnMap(): ActionPlanColumnMap {
  const map = {} as ActionPlanColumnMap;
  for (const field of ACTION_PLAN_FIELDS) map[field] = -1;
  return map;
}

/**
 * Run-length collapse: merged labels copied across columns collapse to the first
 * column of each run. Clipboard text has no merge info, so the copies arrive as
 * repeated cells.
 */
function collapseRowRuns(row: string[]): string[] {
  const out = row.slice();
  for (let c = 1; c < out.length; c++) {
    const label = normalizeHeaderLabel(row[c] || '');
    if (!label) continue;
    const previous = normalizeHeaderLabel(row[c - 1] || '');
    if (label === previous) out[c] = '';
  }
  return out;
}

/**
 * Finds the header band in a grid (merged cells already filled or clipboard text)
 * and maps Action Plan fields to 0-based columns. Never guesses a cabin column.
 */
export function detectActionPlanColumns(
  rows: string[][],
  options?: { collapseAdjacentDuplicates?: boolean }
): ActionPlanHeaderDetection | null {
  const grid = options?.collapseAdjacentDuplicates
    ? rows.map((row) => collapseRowRuns(row || []))
    : rows;

  const scanLimit = Math.min(grid.length, 30);
  let bestIndex = -1;
  let bestCount = 0;
  for (let r = 0; r < scanLimit; r++) {
    const count = countHeaderTokens(grid[r] || []);
    if (count > bestCount) {
      bestCount = count;
      bestIndex = r;
    }
  }
  if (bestIndex < 0 || bestCount < 5) return null;

  // Header band: the label row, then up to 4 rows below that still carry header tokens.
  const headerRows: string[][] = [grid[bestIndex] || []];
  let lastHeaderRowIndex = bestIndex;
  for (let r = bestIndex + 1; r <= Math.min(bestIndex + 4, grid.length - 1); r++) {
    const row = grid[r] || [];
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
  if (fltCols.length >= 2) {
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
  };
}
