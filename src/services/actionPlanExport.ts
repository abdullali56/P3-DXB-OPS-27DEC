/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ActionPlanRecord } from '../types/eccOperations';
import { getDxbDateTimeParts } from '../utils/connectionAlertReport';

export type ActionPlanExportScope = 'all' | 'filtered';

export interface ActionPlanExportColumn {
  header: string;
  key: keyof ActionPlanRecord | string;
  width: number;
}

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

export function buildActionPlanExportColumns(): ActionPlanExportColumn[] {
  return [
    { header: 'InboundFlt', key: 'inboundFlight', width: 14 },
    { header: 'Origin', key: 'origin', width: 8 },
    { header: 'OutboundFlt', key: 'outboundFlight', width: 14 },
    { header: 'Destination', key: 'destination', width: 12 },
    { header: 'F', key: 'classF', width: 6 },
    { header: 'J', key: 'classJ', width: 6 },
    { header: 'W', key: 'classW', width: 6 },
    { header: 'Y', key: 'classY', width: 6 },
    { header: 'Bags', key: 'bags', width: 6 },
    { header: 'Conn Time', key: 'connTime', width: 10 },
    { header: 'Status', key: 'statusText', width: 12 },
    { header: 'HCC Action', key: 'hccAction', width: 16 },
    { header: 'HCC Remarks', key: 'hccRemarks', width: 20 },
    { header: 'TCC Action', key: 'tccAction', width: 16 },
    { header: 'TCC Remarks', key: 'tccRemarks', width: 20 },
    { header: 'Remarks', key: 'remarks', width: 20 },
    { header: 'Follow Up By', key: 'staffAssigned', width: 16 },
    { header: 'Date', key: 'date', width: 12 },
  ];
}

function getCellValue(record: ActionPlanRecord, key: string): string | number {
  switch (key) {
    case 'classY':
      return record.classY ?? record.paxCount ?? 0;
    case 'statusText':
      return record.statusText || record.status || '';
    default: {
      const value = (record as unknown as Record<string, unknown>)[key];
      if (value === null || value === undefined) return '';
      if (typeof value === 'boolean') return value ? 'Yes' : 'No';
      return value as string | number;
    }
  }
}

export function buildActionPlanExportFilename(
  scope: ActionPlanExportScope,
  nowMs: number = Date.now()
): string {
  const p = getDxbDateTimeParts(nowMs);
  const scopeLabel = scope === 'filtered' ? 'Filtered' : 'All';
  return `DXB_Action_Plan_${scopeLabel}_${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}.xlsx`;
}

export function buildActionPlanTsv(records: ActionPlanRecord[]): string {
  const columns = buildActionPlanExportColumns();
  const escape = (value: unknown): string => {
    if (value === null || value === undefined) return '';
    return String(value).replace(/\t/g, ' ').replace(/\r?\n/g, ' ').trim();
  };
  const header = columns.map((c) => c.header).join('\t');
  const rows = records.map((record) =>
    columns
      .map((c) => escape(getCellValue(record, String(c.key))))
      .join('\t')
  );
  return [header, ...rows].join('\n');
}

export async function exportActionPlanExcel(
  records: ActionPlanRecord[],
  scope: ActionPlanExportScope = 'all',
  nowMs: number = Date.now()
): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DXB OPS';
  workbook.created = new Date(nowMs);
  const sheet = workbook.addWorksheet('Action Plan');

  const columns = buildActionPlanExportColumns();

  const headerRow = sheet.getRow(1);
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    sheet.getColumn(idx + 1).width = col.width;
  });
  headerRow.height = 20;

  records.forEach((record, rowIdx) => {
    const excelRow = sheet.getRow(2 + rowIdx);
    const zebra = rowIdx % 2 === 1;
    columns.forEach((col, idx) => {
      const cell = excelRow.getCell(idx + 1);
      cell.value = getCellValue(record, String(col.key));
      cell.font = { size: 10 };
      cell.alignment = { vertical: 'top' };
      if (zebra) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    });
  });

  if (records.length > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: records.length + 1, column: columns.length },
    };
  }
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, buildActionPlanExportFilename(scope, nowMs));
}