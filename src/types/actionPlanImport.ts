/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ActionPlanRecord, ECCValidationReport } from './eccOperations';

export type ActionPlanField =
  | 'inboundFlight'
  | 'sta'
  | 'etaAta'
  | 'inboundBayGate'
  | 'origin'
  | 'outboundFlight'
  | 'std'
  | 'etdCtd'
  | 'outboundBayGate'
  | 'destination'
  | 'classF'
  | 'classJ'
  | 'classW'
  | 'classY'
  | 'bags'
  | 'connTime'
  | 'statusText'
  | 'remarks';

export const ACTION_PLAN_FIELDS: ActionPlanField[] = [
  'inboundFlight',
  'sta',
  'etaAta',
  'inboundBayGate',
  'origin',
  'outboundFlight',
  'std',
  'etdCtd',
  'outboundBayGate',
  'destination',
  'classF',
  'classJ',
  'classW',
  'classY',
  'bags',
  'connTime',
  'statusText',
  'remarks',
];

/** Column index per Action Plan field, 0-based. -1 means "not mapped". */
export type ActionPlanColumnMap = Record<ActionPlanField, number>;

export interface ActionPlanSheet {
  name: string;
  /** 0-based grid index of the header row that holds the labels. */
  headerRowIndex: number;
  /** Header band rows (label row first, then any extra header rows below it). */
  headerRows: string[][];
  /** Data rows (raw cell text), starting below the header band. */
  rows: string[][];
  /** 1-based Excel row number for each entry in `rows`. */
  rowNumbers: number[];
  columns: ActionPlanColumnMap;
  ambiguousFields: ActionPlanField[];
  /** Leaf PAX / TOTAL column, used only as a cross-check. */
  leafTotalColumn?: number;
  score: number;
}

export interface ActionPlanWorkbookReadResult {
  sheets: ActionPlanSheet[];
  /** YYYY-MM-DD taken from the title or the Generated Date row. */
  referenceDate?: string;
  warnings: string[];
  error?: string;
}

export type ActionPlanSourceFormat = 'EK → EK' | 'EK → FZ' | 'FZ → EK' | 'FZ → FZ' | 'OTHER';

export type ActionPlanImportOrigin = 'EXCEL' | 'PASTE';

export interface ActionPlanStagingRecord {
  origin: ActionPlanImportOrigin;
  sheetName: string;
  /** 1-based source row number. 0 for pasted/unstructured input. */
  rowNumber: number;
  record: Partial<ActionPlanRecord>;
  errors: string[];
  warnings: string[];
  formatLabel: ActionPlanSourceFormat;
}

export type ActionPlanImportOutcome = 'NEW' | 'UPDATE' | 'DUPLICATE' | 'CONFLICT' | 'INVALID';

export interface ActionPlanImportItem {
  staging: ActionPlanStagingRecord;
  outcome: ActionPlanImportOutcome;
  reasons: string[];
  existingRecordId?: string;
  changedFields: string[];
}

export interface ActionPlanImportCounts {
  total: number;
  new: number;
  updates: number;
  duplicates: number;
  conflicts: number;
  invalid: number;
}

export interface ActionPlanImportPlan {
  items: ActionPlanImportItem[];
  counts: ActionPlanImportCounts;
  nextPlans: ActionPlanRecord[];
  validationReport: ECCValidationReport;
  /** Keys of duplicate matches that were updated (paste counts). */
  duplicateKeys: Array<{ key: string; existingRecordId: string; inbound: string; outbound: string; date: string; destination: string }>;
}

export type ActionPlanStagedImportResult =
  | { stale: true; snapshot: any }
  | {
      stale: false;
      importedCount: number;
      updatedCount: number;
      skippedCount: number;
      actionPlanVersion: string;
      updatedAt: string;
    };
