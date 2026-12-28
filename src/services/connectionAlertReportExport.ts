/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ConnectionAlertReport, getDxbDateTimeParts } from '../utils/connectionAlertReport';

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

export function buildConnectionAlertReportFilename(ext: 'xlsx' | 'pdf', nowMs: number = Date.now()): string {
  const p = getDxbDateTimeParts(nowMs);
  return `DXB_Connection_Alerts_${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}.${ext}`;
}

function severityArgb(severity: string): string {
  if (severity === 'critical') return 'FFE11D48';
  if (severity === 'warning') return 'FFD97706';
  return 'FF0284C7';
}

function severityRgb(severity: string): [number, number, number] {
  if (severity === 'critical') return [225, 29, 72];
  if (severity === 'warning') return [217, 119, 6];
  return [2, 132, 199];
}

export async function exportConnectionAlertsExcel(
  report: ConnectionAlertReport,
  nowMs: number = Date.now()
): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DXB OPS';
  workbook.created = new Date(nowMs);
  const sheet = workbook.addWorksheet('Connection Alerts');

  const hasCountdown = report.rows.some((r) => r.countdown !== '');
  const columns: { header: string; key: keyof ConnectionAlertReport['rows'][number]; width: number }[] = [
    { header: 'Direction', key: 'direction', width: 11 },
    { header: 'Flight', key: 'flightNumber', width: 12 },
    { header: 'Airline', key: 'airline', width: 20 },
    { header: 'Alert Type', key: 'alertType', width: 22 },
    { header: 'Severity', key: 'severity', width: 10 },
    { header: 'Stand', key: 'stand', width: 14 },
    { header: 'Gate', key: 'gate', width: 14 },
    { header: 'Impact / Detail', key: 'detail', width: 62 },
    { header: 'Scheduled (GST)', key: 'scheduled', width: 15 },
  ];
  if (hasCountdown) {
    columns.push({ header: 'Countdown', key: 'countdown', width: 15 });
  }
  const lastCol = String.fromCharCode(64 + columns.length);
  const lastColIndex = columns.length;

  sheet.mergeCells(`A1:${lastCol}1`);
  sheet.getCell('A1').value = 'DXB OPS — Connection Alert Center';
  sheet.getCell('A1').font = { bold: true, size: 14 };
  sheet.mergeCells(`A2:${lastCol}2`);
  sheet.getCell('A2').value = `Generated: ${report.generatedAtGst}  ·  Filters: ${report.filterSummary}  ·  Total: ${report.total}`;
  sheet.getCell('A2').font = { size: 10, color: { argb: 'FF475569' } };
  sheet.getRow(3).height = 6;

  const headerRow = sheet.getRow(4);
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    sheet.getColumn(idx + 1).width = col.width;
  });
  headerRow.height = 20;

  report.rows.forEach((row, rowIdx) => {
    const excelRow = sheet.getRow(5 + rowIdx);
    columns.forEach((col, idx) => {
      const cell = excelRow.getCell(idx + 1);
      cell.value = String(row[col.key] ?? '');
      cell.font = { size: 10 };
      cell.alignment = { vertical: 'top', wrapText: col.key === 'detail' };
      if (col.key === 'severity') {
        cell.font = { size: 10, bold: true, color: { argb: severityArgb(row.severity) } };
      }
    });
  });

  const lastRow = 4 + report.rows.length;
  sheet.views = [{ state: 'frozen', ySplit: 4 }];
  if (report.rows.length > 0) {
    sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: lastRow, column: lastColIndex } };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, buildConnectionAlertReportFilename('xlsx', nowMs));
}

export async function exportConnectionAlertsPdf(
  report: ConnectionAlertReport,
  nowMs: number = Date.now()
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('DXB OPS — Connection Alert Center', 10, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Generated: ${report.generatedAtGst}`, 10, 18);
  doc.text(`Filters: ${report.filterSummary}  ·  Total alerts: ${report.total}`, 10, 23);

  const hasCountdown = report.rows.some((r) => r.countdown !== '');
  const head = [
    [
      'Direction',
      'Flight',
      'Airline',
      'Alert Type',
      'Severity',
      'Stand',
      'Gate',
      'Impact / Detail',
      'Scheduled (GST)',
      ...(hasCountdown ? ['Countdown'] : []),
    ],
  ];
  const body = report.rows.map((r) => [
    r.direction,
    r.flightNumber,
    r.airline,
    r.alertType,
    r.severity,
    r.stand,
    r.gate,
    r.detail,
    r.scheduled,
    ...(hasCountdown ? [r.countdown] : []),
  ]);

  autoTable(doc, {
    head,
    body,
    startY: 28,
    margin: { left: 10, right: 10, top: 28, bottom: 14 },
    styles: { fontSize: 7.5, cellPadding: 1.6, overflow: 'linebreak', valign: 'top', textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.5 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 15 },
      1: { cellWidth: 16 },
      2: { cellWidth: 28 },
      3: { cellWidth: 30 },
      4: { cellWidth: 15 },
      5: { cellWidth: 20 },
      6: { cellWidth: 20 },
      7: { cellWidth: hasCountdown ? 90 : 108 },
      8: { cellWidth: 18 },
      ...(hasCountdown ? { 9: { cellWidth: 18 } } : {}),
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 4) {
        const severity = String(data.cell.raw || '');
        data.cell.styles.textColor = severityRgb(severity);
        data.cell.styles.fontStyle = 'bold';
      }
    },
    didDrawPage: () => {
      const pageNumber = doc.getCurrentPageInfo().pageNumber;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(`DXB OPS · Connection Alert Center · ${report.generatedAtGst}`, 10, pageHeight - 6);
      doc.text(`Page ${pageNumber}`, pageWidth - 10, pageHeight - 6, { align: 'right' });
    },
  });

  const blob = doc.output('blob');
  triggerDownload(blob, buildConnectionAlertReportFilename('pdf', nowMs));
}
