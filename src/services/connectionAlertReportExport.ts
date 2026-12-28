/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertCountdownTone,
  ConnectionAlertReport,
  ConnectionAlertReportRow,
  getDxbDateTimeParts,
} from '../utils/connectionAlertReport';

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

/** Same tone colors as the countdown chip on screen. */
function countdownToneArgb(tone: AlertCountdownTone): string {
  if (tone === 'past') return 'FFD97706';
  if (tone === 'now' || tone === 'soon') return 'FFE11D48';
  return 'FF64748B';
}

function countdownToneRgb(tone: AlertCountdownTone): [number, number, number] {
  if (tone === 'past') return [217, 119, 6];
  if (tone === 'now' || tone === 'soon') return [225, 29, 72];
  return [100, 116, 139];
}

type ReportColumnKey = keyof ConnectionAlertReportRow;

interface ReportColumn {
  header: string;
  key: ReportColumnKey;
  width: number;
}

function buildReportColumns(report: ConnectionAlertReport): ReportColumn[] {
  const hasAfterShift = report.rows.some((r) => r.afterShift !== '');
  const hasCountdown = report.rows.some((r) => r.countdown !== '');
  const columns: ReportColumn[] = [
    { header: 'Direction', key: 'direction', width: 11 },
    { header: 'Flight', key: 'flightNumber', width: 12 },
    { header: 'Airline', key: 'airline', width: 20 },
    { header: 'Alert Type', key: 'alertType', width: 22 },
    { header: 'Severity', key: 'severity', width: 10 },
    { header: 'Stand', key: 'stand', width: 14 },
    { header: 'Gate', key: 'gate', width: 14 },
    { header: 'Impact / Detail', key: 'detail', width: 54 },
  ];
  if (hasAfterShift) {
    columns.push({ header: 'After Shift', key: 'afterShift', width: 24 });
  }
  columns.push({ header: 'Scheduled (GST)', key: 'scheduled', width: 15 });
  if (hasCountdown) {
    columns.push({ header: 'Countdown', key: 'countdown', width: 15 });
  }
  return columns;
}

export async function exportConnectionAlertsExcel(
  report: ConnectionAlertReport,
  nowMs: number = Date.now()
): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DXB OPS';
  workbook.created = new Date(nowMs);
  const sheet = workbook.addWorksheet('Connection Alerts', {
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '4:4',
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
  });

  const columns = buildReportColumns(report);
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
    const zebra = rowIdx % 2 === 1;
    columns.forEach((col, idx) => {
      const cell = excelRow.getCell(idx + 1);
      cell.value = String(row[col.key] ?? '');
      cell.font = { size: 10 };
      cell.alignment = { vertical: 'top', wrapText: col.key === 'detail' || col.key === 'afterShift' };
      if (zebra) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      if (col.key === 'severity') {
        cell.font = { size: 10, bold: true, color: { argb: severityArgb(row.severity) } };
      } else if (col.key === 'countdown' && row.countdown !== '') {
        cell.font = { size: 10, bold: true, color: { argb: countdownToneArgb(row.countdownTone) } };
      } else if (col.key === 'afterShift' && row.afterShift !== '') {
        cell.font = { size: 10, bold: true, color: { argb: 'FFD97706' } };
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
  const marginX = 10;
  const usableWidth = pageWidth - marginX * 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('DXB OPS — Connection Alert Center', marginX, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Generated: ${report.generatedAtGst}`, marginX, 18);
  doc.text(`Filters: ${report.filterSummary}  ·  Total alerts: ${report.total}`, marginX, 23);

  const hasAfterShift = report.rows.some((r) => r.afterShift !== '');
  const hasCountdown = report.rows.some((r) => r.countdown !== '');
  const pdfColumns: { header: string; key: ReportColumnKey; width?: number }[] = [
    { header: 'Direction', key: 'direction', width: 12 },
    { header: 'Flight', key: 'flightNumber', width: 14 },
    { header: 'Airline', key: 'airline', width: 24 },
    { header: 'Alert Type', key: 'alertType', width: 25 },
    { header: 'Severity', key: 'severity', width: 13 },
    { header: 'Stand', key: 'stand', width: 17 },
    { header: 'Gate', key: 'gate', width: 17 },
    { header: 'Impact / Detail', key: 'detail' },
  ];
  if (hasAfterShift) {
    pdfColumns.push({ header: 'After Shift', key: 'afterShift', width: 25 });
  }
  pdfColumns.push({ header: 'Scheduled (GST)', key: 'scheduled', width: 16 });
  if (hasCountdown) {
    pdfColumns.push({ header: 'Countdown', key: 'countdown', width: 16 });
  }
  const fixedWidth = pdfColumns.reduce((sum, col) => sum + (col.width || 0), 0);
  const detailWidth = Math.max(50, usableWidth - fixedWidth);

  const head = [pdfColumns.map((c) => c.header)];
  const body = report.rows.map((r) => pdfColumns.map((c) => String(r[c.key] ?? '')));

  const severityIndex = pdfColumns.findIndex((c) => c.key === 'severity');
  const countdownIndex = pdfColumns.findIndex((c) => c.key === 'countdown');
  const afterShiftIndex = pdfColumns.findIndex((c) => c.key === 'afterShift');

  const columnStyles: Record<number, { cellWidth: number }> = {};
  pdfColumns.forEach((col, idx) => {
    columnStyles[idx] = { cellWidth: col.width ?? detailWidth };
  });

  autoTable(doc, {
    head,
    body,
    startY: 28,
    margin: { left: marginX, right: marginX, top: 28, bottom: 14 },
    showHead: 'everyPage',
    styles: { fontSize: 7, cellPadding: 1.5, overflow: 'linebreak', valign: 'top', textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles,
    didParseCell: (data) => {
      if (data.section !== 'body') return;
      if (data.column.index === severityIndex) {
        const severity = String(data.cell.raw || '');
        data.cell.styles.textColor = severityRgb(severity);
        data.cell.styles.fontStyle = 'bold';
      } else if (data.column.index === countdownIndex) {
        const row = report.rows[data.row.index];
        if (row && row.countdown !== '') {
          data.cell.styles.textColor = countdownToneRgb(row.countdownTone);
          data.cell.styles.fontStyle = 'bold';
        }
      } else if (data.column.index === afterShiftIndex) {
        const row = report.rows[data.row.index];
        if (row && row.afterShift !== '') {
          data.cell.styles.textColor = [217, 119, 6];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
    didDrawPage: () => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(`DXB OPS · Connection Alert Center · ${report.generatedAtGst}`, marginX, pageHeight - 6);
    },
  });

  // Add "Page X of Y" once the final page count is known.
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - marginX, pageHeight - 6, { align: 'right' });
  }

  const blob = doc.output('blob');
  triggerDownload(blob, buildConnectionAlertReportFilename('pdf', nowMs));
}
