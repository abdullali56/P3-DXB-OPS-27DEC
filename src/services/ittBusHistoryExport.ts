/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Excel export for ITT Bus Movement History (Completed Trips).
 */
import type { IttBusTrip } from '../utils/ittBusTrips';
import { gstHmFromIso, journeyDurationMinutes, formatDuration, routeLabel } from '../utils/ittBusTrips';
import { buildIttBusSheetRows } from '../utils/ittBusSheetRows';
import type { IttSheetPlanRow } from '../utils/ittBusSheetRows';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getDxbParts(nowMs: number): { year: string; month: string; day: string; hour: string; minute: string } {
  const d = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { year: String(d.getFullYear()), month: pad(d.getMonth() + 1), day: pad(d.getDate()), hour: pad(d.getHours()), minute: pad(d.getMinutes()) };
}

export function buildIttBusHistoryExportFilename(nowMs: number = Date.now()): string {
  const p = getDxbParts(nowMs);
  return `DXB_ITT_Bus_History_${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}.xlsx`;
}

const HISTORY_COLUMNS: { header: string; width: number }[] = [
  { header: 'Trip ID', width: 12 },
  { header: 'Bus', width: 10 },
  { header: 'Route', width: 12 },
  { header: 'PAX', width: 8 },
  { header: 'Status', width: 10 },
  { header: 'Release Time', width: 12 },
  { header: 'Arrival Time', width: 12 },
  { header: 'Duration', width: 10 },
  { header: 'Receiving Staff', width: 16 },
  { header: 'Handover', width: 20 },
  { header: 'Escorted By', width: 14 },
  { header: 'Note', width: 30 },
];

function handoverText(t: IttBusTrip): string {
  if (t.handoverStatus === 'Confirmed') return `Confirmed · ${t.handedOverBy || '-'} · ${gstHmFromIso(t.handedOverAt || '') || '-'}`;
  if (t.status === 'Arrived') return 'Pending';
  return '—';
}

export async function exportIttBusHistoryExcel(trips: IttBusTrip[], nowMs: number = Date.now()): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DXB OPS';
  workbook.created = new Date(nowMs);

  // Sheet 1: Movement History
  const historySheet = workbook.addWorksheet('Movement History');
  const hHeader = historySheet.getRow(1);
  HISTORY_COLUMNS.forEach((col, idx) => {
    const cell = hHeader.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    historySheet.getColumn(idx + 1).width = col.width;
  });
  hHeader.height = 20;

  trips.forEach((t, rowIdx) => {
    const row = historySheet.getRow(2 + rowIdx);
    const zebra = rowIdx % 2 === 1;
    const values = [
      t.tripId,
      t.busNumber,
      `${routeLabel(t.fromArea)} → ${routeLabel(t.toArea)}`,
      t.passengerCount,
      t.status,
      gstHmFromIso(t.releaseTimestamp),
      t.arrivalTimestamp ? gstHmFromIso(t.arrivalTimestamp) : '-',
      formatDuration(journeyDurationMinutes(t.releaseTimestamp, t.arrivalTimestamp)),
      t.receivedBy || t.releasedBy || '-',
      handoverText(t),
      t.escortedBy || '-',
      t.arrivalNote || '-',
    ];
    values.forEach((v, idx) => {
      const cell = row.getCell(idx + 1);
      cell.value = v as string | number;
      cell.font = { size: 10 };
      cell.alignment = { vertical: 'top' };
      if (zebra) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    });
  });
  if (trips.length > 0) {
    historySheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: trips.length + 1, column: HISTORY_COLUMNS.length } };
  }
  historySheet.views = [{ state: 'frozen', ySplit: 1 }];

  // Sheet 2: ITT BUS (completed trips as movements, no plan data)
  const ittSheet = workbook.addWorksheet('ITT BUS');
  const ITT_COLS = ['Bus No.', 'Release Time', 'Destination', 'Flight', 'Conn (min)', 'Arr Gate', 'Dep Gate', 'Route', 'PAX', 'STA/ETD', 'Escorted By', 'Note', 'Arrival Area', 'ETD', 'Status', 'RTT (min)', 'Arrival Time', 'Remaining (min)'];
  const iHeader = ittSheet.getRow(1);
  ITT_COLS.forEach((h, idx) => {
    const cell = iHeader.getCell(idx + 1);
    cell.value = h;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    ittSheet.getColumn(idx + 1).width = 12;
  });
  iHeader.height = 20;

  // Build movements from completed trips
  const movements = trips.map((t) => ({
    flightKey: t.tripId,
    outboundFlight: t.outboundFlight || '',
    gate: t.gate || '',
    area: (t.fromArea === 'A' ? 'A' : 'C') as 'A' | 'C',
    destination: t.destination || '',
    departureTime: t.outboundFlight ? '' : '',
    totalPax: t.passengerCount || 0,
    operationalDate: '',
    movementStatus: 'ARRIVED' as const,
    releasedAt: gstHmFromIso(t.releaseTimestamp),
    arrivedAt: t.arrivalTimestamp ? gstHmFromIso(t.arrivalTimestamp) : '',
    releasedAtIso: t.releaseTimestamp,
    arrivedAtIso: t.arrivalTimestamp,
    routeFrom: t.fromArea,
    routeTo: t.toArea,
    releasedBy: t.releasedBy,
    arrivedBy: t.receivedBy,
    escortedBy: t.escortedBy,
    updatedBy: t.releasedBy || '',
    updatedAt: t.arrivalTimestamp ? Date.parse(t.arrivalTimestamp) : Date.parse(t.releaseTimestamp),
    revision: t.recordVersion,
  }));

  // Use buildIttBusSheetRows with empty plans to produce rows from movements
  const rows = buildIttBusSheetRows({ movements: movements as any, plans: [], busNo: '' });
  rows.forEach((r, rowIdx) => {
    const row = ittSheet.getRow(2 + rowIdx);
    const zebra = rowIdx % 2 === 1;
    r.cells.forEach((v, idx) => {
      const cell = row.getCell(idx + 1);
      cell.value = v;
      cell.font = { size: 10 };
      cell.alignment = { vertical: 'top' };
      if (zebra) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    });
  });
  if (rows.length > 0) {
    ittSheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: ITT_COLS.length } };
  }
  ittSheet.views = [{ state: 'frozen', ySplit: 1 }];

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, buildIttBusHistoryExportFilename(nowMs));
}