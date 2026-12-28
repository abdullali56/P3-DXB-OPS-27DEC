/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';
import {
  filterAuditLogs,
  formatAuditEventLabel,
  getAuditLogSeverityCounts,
} from '../utils/eccAuditLogFilters';
import type { ECCAuditLog } from '../types/eccOperations';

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

const source = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/operations/OperationsFollowUpCenter.tsx'),
  'utf-8'
);
const helperSource = fs.readFileSync(
  path.resolve(process.cwd(), 'src/utils/eccAuditLogFilters.ts'),
  'utf-8'
);

// --- Source checks: every sub-tab has a render block ---
['dashboard', 'action_plan', 'ti_data', 'validation_reports', 'logs', 'ai_assistant'].forEach((tab) => {
  assert(
    `Follow-Up sub-tab "${tab}" has a render block`,
    source.includes(`activeSubTab === '${tab}' && (`)
  );
});
assert(
  'Logs tab renders the audit log table and mobile cards',
  source.includes('data-ecc-audit-logs') && source.includes('ECC GST Audit Logs')
);

// --- Header / toolbar ---
const headerStart = source.indexOf('Top Banner & Control Center Header');
const headerEnd = source.indexOf('Notification Toast', headerStart);
const headerBlock = headerStart >= 0 && headerEnd > headerStart ? source.slice(headerStart, headerEnd) : '';
assert(
  'ECC Audit Engine toggle sits in the page header row',
  headerBlock.includes('ECC Audit Engine:') && headerBlock.includes('setShowAuditActions')
);
assert(
  'Old separate audit toolbar row is gone',
  !source.includes('ECC Audit Buttons Toolbar')
);
assert(
  'Audit actions panel keeps all 7 audit buttons',
  ['Run Action Plan Audit', 'Run TI Audit', 'Run Duplicate Audit', 'Run Connection Audit', 'Run ITT Audit', 'Run Escort Audit', 'Run Full Audit']
    .every((label) => source.includes(label))
);
assert(
  'Audit actions panel stays hidden for standalone Action Plan',
  source.includes("hideActionPlanHeaders || !showAuditActions ? 'hidden' : ''")
);

// --- Validation Reports empty state ---
assert(
  'Validation Reports empty state has a Run Full Audit button',
  source.includes('No validation report yet') &&
    source.includes("Run an audit to evaluate live operational records.") &&
    source.includes("onClick={() => handleRunAudit('FULL')}")
);

// --- Dashboard ---
assert(
  'Connection store diagnostic panel has an empty state with Open Action Plan',
  source.includes('No Action Plan manifests loaded.') &&
    source.includes("setActiveSubTab('action_plan')") &&
    source.includes('Open Action Plan')
);
assert(
  'Last lifecycle tile and last passenger tile span both columns on mobile',
  source.includes('col-span-2 sm:col-span-1 p-3.5 rounded-xl bg-[var(--theme-card)]/80 border') &&
    source.includes('col-span-2 sm:col-span-1 p-3 bg-[var(--theme-card)] rounded-xl border')
);

// --- Action Plan sub-tab ---
assert('Orphan RECORDS label is removed', !source.includes('>Records</h3>'));
assert(
  'Record count shows in the control bar',
  source.includes('Showing {filteredPlanItems.length} of {enrichedActionPlans.length}')
);

// --- Logs helpers wired into the component ---
assert(
  'Component imports and uses the audit log filter helper',
  source.includes("from '../../utils/eccAuditLogFilters'") &&
    source.includes('filterAuditLogs(auditLogs') &&
    source.includes('getAuditLogSeverityCounts(auditLogs)')
);

// --- Theme compliance ---
const violations = ThemeComplianceScanner.scanFileContent(
  'src/components/operations/OperationsFollowUpCenter.tsx',
  source
);
assert(
  `OperationsFollowUpCenter.tsx passes ThemeComplianceScanner (${violations.violations.length} violations)`,
  violations.violations.length === 0
);
const helperViolations = ThemeComplianceScanner.scanFileContent(
  'src/utils/eccAuditLogFilters.ts',
  helperSource
);
assert(
  `eccAuditLogFilters.ts passes ThemeComplianceScanner (${helperViolations.violations.length} violations)`,
  helperViolations.violations.length === 0
);

// --- Helper tests ---
const logs: ECCAuditLog[] = [
  { id: 'a', eventType: 'Action Plan Imported', details: 'Imported 12 records', flightNumber: 'EK226', recordKey: 'EK226|EK542', timestampGst: '2026-12-28 10:00:00 GST', severity: 'SUCCESS' },
  { id: 'b', eventType: 'TI Imported', details: 'Ignored LH630 terminated', timestampGst: '2026-12-28 12:00:00 GST', severity: 'WARNING' },
  { id: 'c', eventType: 'Audit Executed', details: 'Audit found 0 defects', timestampGst: '2026-12-28 12:00:00 GST', severity: 'INFO' },
  { id: 'd', eventType: 'Diagnostic Warning', details: 'Mismatch on EK414', flightNumber: 'EK414', timestampGst: '2026-12-28 09:00:00 GST', severity: 'CRITICAL' },
];

const all = filterAuditLogs(logs, { query: '', severity: 'ALL', eventType: 'ALL' });
assert('Empty query + ALL returns all logs', all.length === 4);
assert('Newest first by timestampGst', all[0].id === 'b' && all[1].id === 'c' && all[2].id === 'a' && all[3].id === 'd', all.map((l) => l.id).join(','));
assert('Equal timestamps keep stored order', all[0].id === 'b' && all[1].id === 'c');

assert('Search matches details case-insensitively', filterAuditLogs(logs, { query: '12 RECORDS', severity: 'ALL', eventType: 'ALL' }).map((l) => l.id).join(',') === 'a');
assert('Search matches flight number', filterAuditLogs(logs, { query: 'ek414', severity: 'ALL', eventType: 'ALL' }).map((l) => l.id).join(',') === 'd');
assert('Search matches recordKey', filterAuditLogs(logs, { query: 'ek542', severity: 'ALL', eventType: 'ALL' }).map((l) => l.id).join(',') === 'a');
assert('Search matches event type', filterAuditLogs(logs, { query: 'audit executed', severity: 'ALL', eventType: 'ALL' }).map((l) => l.id).join(',') === 'c');
assert('Severity filter keeps only that severity', filterAuditLogs(logs, { query: '', severity: 'WARNING', eventType: 'ALL' }).map((l) => l.id).join(',') === 'b');
assert('Event type filter keeps only that event', filterAuditLogs(logs, { query: '', severity: 'ALL', eventType: 'TI Imported' }).map((l) => l.id).join(',') === 'b');
assert('Combined filters apply together', filterAuditLogs(logs, { query: 'ek', severity: 'SUCCESS', eventType: 'Action Plan Imported' }).map((l) => l.id).join(',') === 'a');
assert('No match returns empty list', filterAuditLogs(logs, { query: 'zzz', severity: 'ALL', eventType: 'ALL' }).length === 0);

const counts = getAuditLogSeverityCounts(logs);
assert('Severity counts total and per severity', counts.ALL === 4 && counts.CRITICAL === 1 && counts.WARNING === 1 && counts.SUCCESS === 1 && counts.INFO === 1);
assert('Severity counts for empty list are zero', getAuditLogSeverityCounts([]).ALL === 0);

assert('Event label formats underscores', formatAuditEventLabel('ACTION_PLAN_IMPORT') === 'ACTION PLAN IMPORT');
assert('Event label handles empty value', formatAuditEventLabel('') === '');

console.log(`=== FOLLOWUP ECC LAYOUT TESTS: ${passed} PASSED, ${failed} FAILED ===`);
if (failed > 0) {
  throw new Error(`${failed} Follow-Up ECC layout tests failed!`);
}
