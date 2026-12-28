/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import { ConnectionAlertRecord } from '../types/flight';
import {
  buildConnectionAlertReport,
  formatAlertCountdown,
  resolveAlertLocation,
} from '../utils/connectionAlertReport';
import { buildConnectionAlertReportFilename } from '../services/connectionAlertReportExport';
import { normalizeFlightNumber } from '../services/eccOperationsService';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    throw new Error(message);
  }
  console.log(`✅ ${message}`);
}

console.log('\n======================================================');
console.log('DXB OPS — CONNECTION ALERT CENTER TESTS');
console.log('======================================================\n');

// 1. Countdown formatting (now = 2026-12-28T10:00:00Z = 14:00 GST)
const now = Date.parse('2026-12-28T10:00:00Z');
assert(formatAlertCountdown('14:42', now).label === 'in 42m', 'Countdown shows in 42m for a later alert');
assert(formatAlertCountdown('14:42', now).tone === 'later', 'Countdown tone is later beyond 30 min');
assert(formatAlertCountdown('14:20', now).tone === 'soon', 'Countdown tone is soon within 30 min');
assert(formatAlertCountdown('14:20', now).label === 'in 20m', 'Countdown shows in 20m within 30 min');
assert(formatAlertCountdown('14:00', now).label === 'Now', 'Countdown shows Now at the scheduled minute');
assert(formatAlertCountdown('14:00', now).tone === 'now', 'Countdown tone is now at the scheduled minute');
assert(formatAlertCountdown('13:05', now).label === 'Past 55m', 'Countdown shows Past 55m for an earlier alert');
assert(formatAlertCountdown('13:05', now).tone === 'past', 'Countdown tone is past for an earlier alert');
assert(formatAlertCountdown('', now).tone === 'unknown' && formatAlertCountdown('', now).label === '--', 'Countdown is -- for an empty time');
assert(formatAlertCountdown('bad', now).tone === 'unknown', 'Countdown is unknown for an unparsable time');
assert(formatAlertCountdown('25:00', now).tone === 'unknown', 'Countdown is unknown for an out-of-range hour');
assert(formatAlertCountdown('15:35', now).label === 'in 1h 35m', 'Countdown uses h/m for 90 min or more');
assert(formatAlertCountdown('9:05', now).label === 'Past 4h 55m', 'Countdown accepts a single-digit hour');

// 2. Location resolver
const baseAlert: ConnectionAlertRecord = {
  id: 'alert-1',
  flightNumber: 'EK123',
  airline: 'Emirates',
  terminal: '3',
  alertType: 'MCT Risk',
  severity: 'warning',
  time: '14:42',
  direction: 'Arrival',
  detail: 'Tight connection',
  parkingStand: '',
  gateNumber: '',
};

const standOnly = resolveAlertLocation({ ...baseAlert, parkingStand: 'A02' });
assert(!!standOnly.gate && standOnly.stand === 'A02', 'Stand-only arrival resolves a gate from mappings');
assert(resolveAlertLocation({ ...baseAlert, mappedGate: 'A4' }).gate === 'A4', 'mappedGate fills a missing gate');
assert(resolveAlertLocation({ ...baseAlert, mappedStand: 'A06' }).stand === 'A06', 'mappedStand fills a missing stand');
assert(resolveAlertLocation({ ...baseAlert, direction: 'Departure', gateNumber: 'A12', mappedStand: 'A06' }).stand === 'A06', 'Gate-only departure resolves stand from mappedStand');
assert(resolveAlertLocation({ ...baseAlert, parkingStand: 'Remote', gateNumber: '' }).isRemote === true, 'Remote stand marks isRemote');
assert(resolveAlertLocation({ ...baseAlert, parkingStand: 'A02', gateNumber: 'A4' }).gate === 'A4', 'Existing gate is kept');

// 3. Report builder
const alertA: ConnectionAlertRecord = {
  ...baseAlert,
  id: 'alert-a',
  parkingStand: 'A02',
  gateNumber: 'A4',
};
const alertB: ConnectionAlertRecord = {
  ...baseAlert,
  id: 'alert-b',
  flightNumber: 'FZ501',
  airline: 'flydubai',
  direction: 'Departure',
  severity: 'critical',
  alertType: 'Gate Conflict',
  time: '13:05',
  parkingStand: '',
  gateNumber: 'B12',
  detail: 'Overlap with EK999',
};

const report = buildConnectionAlertReport([alertA, alertB], {
  nowMs: now,
  showCountdown: true,
  filterSummary: 'All directions',
});
assert(report.rows.length === 2 && report.total === 2, 'Report includes every filtered alert');
assert(report.rows[0].countdown === 'in 42m', 'Report row includes countdown when shown');
assert(report.rows[1].countdown === 'Past 55m', 'Report row shows past countdown');
assert(report.rows[0].stand === 'Stand A02' && report.rows[0].gate === 'Gate A4', 'Report row formats stand and gate text');
assert(report.rows[1].stand.startsWith('Stand ') && report.rows[1].gate === 'Gate B12', 'Report row resolves stand and formats gate');
assert(report.generatedAtGst.endsWith(' GST'), 'Report timestamp is labeled GST');
assert(report.generatedAtGst.includes('28/12/2026 14:00'), 'Report timestamp uses Dubai GST time');

const noCountdown = buildConnectionAlertReport([alertA], { nowMs: now, showCountdown: false, filterSummary: 'Critical' });
assert(noCountdown.rows[0].countdown === '', 'Report row countdown is empty when hidden');
const plainReportHidden = noCountdown;

const emptyReport = buildConnectionAlertReport([], { nowMs: now, showCountdown: true, filterSummary: 'Inbound' });
assert(emptyReport.total === 0 && emptyReport.rows.length === 0, 'Empty alert list makes a 0-row report');

// 3b. After-shift badge and countdown tone in report
const afterShiftClockByFlight = new Map([
  [normalizeFlightNumber('EK123'), '23:15'],
  [normalizeFlightNumber('FZ501'), '01:30'],
]);
const shiftReport = buildConnectionAlertReport([alertA, alertB], {
  nowMs: now,
  showCountdown: true,
  filterSummary: 'All directions',
  afterShiftClockByFlight,
});
assert(shiftReport.rows[0].afterShift === 'Arrives after 23:15', 'Report row shows Arrives after shift text');
assert(shiftReport.rows[1].afterShift === 'Departs after 01:30', 'Report row shows Departs after shift text');
assert(shiftReport.rows[0].countdownTone === 'later', 'Report row keeps later countdown tone');
assert(shiftReport.rows[1].countdownTone === 'past', 'Report row keeps past countdown tone');
const soonReport = buildConnectionAlertReport([{ ...alertA, time: '14:20' }], {
  nowMs: now,
  showCountdown: true,
  filterSummary: 'All directions',
});
assert(soonReport.rows[0].countdownTone === 'soon', 'Report row keeps soon countdown tone');
assert(soonReport.rows[0].afterShift === '', 'Report row has empty after-shift text when no flight matches');
const recordLookupReport = buildConnectionAlertReport([alertA], {
  nowMs: now,
  showCountdown: true,
  filterSummary: 'All directions',
  afterShiftClockByFlight: { [normalizeFlightNumber('EK123')]: '22:00' },
});
assert(recordLookupReport.rows[0].afterShift === 'Arrives after 22:00', 'Report accepts a plain object after-shift lookup');
assert(plainReportHidden.rows[0].countdownTone === 'unknown', 'Hidden countdown has unknown tone');
assert(plainReportHidden.rows[0].afterShift === '', 'Report without after-shift map has no after-shift text');

// 4. Export filenames and source checks
assert(
  buildConnectionAlertReportFilename('xlsx', now) === 'DXB_Connection_Alerts_2026-12-28_1400.xlsx',
  'Excel filename uses GST stamp'
);
assert(
  buildConnectionAlertReportFilename('pdf', now) === 'DXB_Connection_Alerts_2026-12-28_1400.pdf',
  'PDF filename uses GST stamp'
);

const normalizeNewlines = (text: string) => text.replace(/\r\n/g, '\n');
const panelSrc = normalizeNewlines(
  fs.readFileSync(path.resolve(process.cwd(), 'src/components/ConnectionAlertsPanel.tsx'), 'utf-8')
);
const exportSrc = normalizeNewlines(
  fs.readFileSync(path.resolve(process.cwd(), 'src/services/connectionAlertReportExport.ts'), 'utf-8')
);

assert(
  exportSrc.includes("import('exceljs')") && exportSrc.includes("import('jspdf')"),
  'Export libraries load on demand'
);
assert(
  panelSrc.includes('resolveAlertLocation') && !panelSrc.includes('const resolveAlertLocation'),
  'Panel imports resolveAlertLocation instead of defining it'
);
assert(panelSrc.includes('dxb_connection_alerts_countdown'), 'Countdown preference persists in localStorage');
assert(
  panelSrc.includes('exportConnectionAlertsExcel') && panelSrc.includes('exportConnectionAlertsPdf'),
  'Panel has Excel and PDF export actions'
);
assert(
  panelSrc.includes('afterShiftClockByFlight: afterShiftByFlight'),
  'Panel passes after-shift clocks into the report'
);
assert(
  exportSrc.includes("'After Shift'") && exportSrc.includes('countdownToneArgb') && exportSrc.includes('countdownToneRgb'),
  'Excel and PDF exports include After Shift and countdown tone colors'
);
assert(
  exportSrc.includes('printTitlesRow') &&
    exportSrc.includes('fitToWidth: 1') &&
    exportSrc.includes("showHead: 'everyPage'") &&
    exportSrc.includes('Page ${page} of ${pageCount}'),
  'Exports stay readable with many alerts (print setup, repeated header, page numbers)'
);
assert(!panelSrc.includes('hover:scale-105'), 'Alert panel mobile cards do not scale on hover');
assert(!panelSrc.includes('hover:shadow-xl'), 'Alert panel root does not jump shadow on hover');

const panelScan = ThemeComplianceScanner.scanFileContent('src/components/ConnectionAlertsPanel.tsx', panelSrc);
assert(panelScan.violations.length === 0, `ConnectionAlertsPanel passes ThemeComplianceScanner with 0 violations (found ${panelScan.violations.length})`);

console.log('\n🎉 ALL CONNECTION ALERT CENTER TESTS PASSED!\n');
