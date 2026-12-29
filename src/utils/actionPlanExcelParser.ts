/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ActionPlanRecord } from '../types/eccOperations';
import {
  ActionPlanField,
  ActionPlanSheet,
  ActionPlanSourceFormat,
  ActionPlanStagingRecord,
} from '../types/actionPlanImport';
import { FlightNormalizationLookupService } from '../services/FlightNormalizationLookupService';
import { normalizeHeaderLabel } from './actionPlanHeaderDetection';
import { parseConnTimeMinutes } from '../services/eccOperationsService';

export interface ParseActionPlanSheetOptions {
  /** YYYY-MM-DD used for the year and month of day suffixes like "/29". */
  referenceDate: string;
  sheetName?: string;
}

const FLIGHT_PATTERN = /^[A-Z0-9]{2,3}\s*\d/;

function pad2(value: string | number): string {
  return String(value).padStart(2, '0');
}

/**
 * Normalizes one time cell.
 * - "12:15/29", "9:05/29" -> "12:15/29", "09:05/29" (time with day stays)
 * - ISO strings from date cells, and 1899 time cells -> "HH:mm"
 * - anything else -> null
 */
export function normalizeExcelTime(raw: string): { time: string; warning?: string } | null {
  const input = (raw || '').trim();
  if (!input) return null;

  // HH:mm or H:mm with optional /day
  const simple = input.match(/^(\d{1,2}):(\d{2})(?:\/(\d{1,2}))?$/);
  if (simple) {
    const hour = parseInt(simple[1], 10);
    const minute = parseInt(simple[2], 10);
    if (hour > 23 || minute > 59) return null;
    const time = `${pad2(hour)}:${pad2(minute)}`;
    return { time: simple[3] !== undefined ? `${time}/${pad2(simple[3])}` : time };
  }

  // ISO date-time or Date string (including "Sat Dec 30 1899 01:37:00 GMT+0000 ...")
  const looksLikeDate = /^\d{4}-\d{2}-\d{2}T/.test(input) || / GMT[+-]\d{4}/.test(input) || /^\w{3} \w{3} \d{2} \d{4}/.test(input);
  if (looksLikeDate) {
    const date = new Date(input);
    if (!isNaN(date.getTime())) {
      return { time: `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}` };
    }
  }
  return null;
}

/** Connection time: like normalizeExcelTime, plus negative "-0:06" kept with a warning. */
export function normalizeExcelConnTime(
  raw: string
): { connTime: string; connectionMinutes?: number; warning?: string } | null {
  const input = (raw || '').trim();
  if (!input) return null;

  const negative = input.match(/^-(\d{1,2}):(\d{2})$/);
  if (negative) {
    const hour = parseInt(negative[1], 10);
    const minute = parseInt(negative[2], 10);
    if (hour > 23 || minute > 59) return null;
    return {
      connTime: `-${pad2(hour)}:${pad2(minute)}`,
      connectionMinutes: -(hour * 60 + minute),
      warning: 'Departure is before arrival.',
    };
  }

  const parsed = normalizeExcelTime(input);
  if (!parsed) return null;
  const connTime = parsed.time.split('/')[0];
  return { connTime, connectionMinutes: parseConnTimeMinutes(connTime) };
}

/** Maps cut or long Excel status texts to the Action Plan status vocabulary. */
export function mapActionPlanStatus(raw: string): string {
  const value = (raw || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!value) return 'CONNECT';
  switch (value) {
    case 'CONNECT':
    case 'CONNECTED':
      return 'CONNECT';
    case 'MISCON':
    case 'MISCONNECT':
    case 'MISCONNECTED':
      return 'MISCONNECT';
    case 'RUSH':
      return 'RUSH';
    case 'RUSHCON':
    case 'RUSH CON':
    case 'RUSHCONNECT':
      return 'RUSH CON';
    case 'REINSTATE':
    case 'REINSTATED':
      return 'REINSTATE';
    case 'TBA':
      return 'TBA';
    default:
      return value;
  }
}

const KNOWN_STATUSES = new Set(['CONNECT', 'MISCONNECT', 'RUSH', 'RUSH CON', 'REINSTATE', 'TBA']);

function splitGate(raw: string): { stand?: string; gate: string } {
  const clean = (raw || '').trim();
  if (!clean) return { gate: '' };
  if (clean.includes('/')) {
    const [stand, gate] = clean.split('/');
    return { stand: (stand || '').trim(), gate: (gate || '').trim() };
  }
  return { gate: clean };
}

function toInt(raw: string): number {
  const clean = (raw || '').trim().replace(/,/g, '');
  if (!clean) return 0;
  const value = parseInt(clean, 10);
  return isNaN(value) ? 0 : value;
}

function formatFor(inboundAirline: string, outboundAirline: string): ActionPlanSourceFormat {
  const known = (code: string) => code === 'EK' || code === 'FZ';
  if (known(inboundAirline) && known(outboundAirline)) {
    return `${inboundAirline} → ${outboundAirline}` as ActionPlanSourceFormat;
  }
  return 'OTHER';
}

function normalizeFlightCell(raw: string, label: 'Inbound' | 'Outbound', rowNumber: number, errors: string[]): { canonical: string; airline: string } {
  const value = (raw || '').trim();
  if (!value) {
    errors.push(`${label} flight is missing (row ${rowNumber}).`);
    return { canonical: '', airline: '' };
  }
  if (!/[A-Za-z]/.test(value)) {
    errors.push(`${label} flight has no airline code (row ${rowNumber}).`);
    return { canonical: '', airline: '' };
  }
  const result = FlightNormalizationLookupService.normalizeAndValidateFlight(value, { allowBareDigits: false });
  if (!result.isValid || !result.canonicalFlightKey) {
    errors.push(`${label} flight "${value}" is not a valid flight number (row ${rowNumber}).`);
    return { canonical: '', airline: '' };
  }
  return { canonical: result.canonicalFlightKey, airline: result.airlineCode || result.canonicalFlightKey.slice(0, 2) };
}

function isRowNoise(joined: string, outboundRaw: string): boolean {
  const text = joined.trim();
  if (!text) return true;
  if (!outboundRaw.trim()) return true;
  if (/^LTA:/i.test(text)) return true;
  if (/^Downloaded\s+by/i.test(text)) return true;
  if (/^Generated\s+Date/i.test(text)) return true;
  if (/ACTION\s*PLAN/i.test(text)) return true;
  if (/^Zeus$/i.test(outboundRaw.trim()) || /^Zeus$/i.test(text)) return true;
  return false;
}

/** Parses the data rows of one detected Action Plan sheet into staging records. */
export function parseActionPlanSheet(
  sheet: ActionPlanSheet,
  options: ParseActionPlanSheetOptions
): ActionPlanStagingRecord[] {
  const results: ActionPlanStagingRecord[] = [];
  const columns = sheet.columns;
  const referenceDate = /^\d{4}-\d{2}-\d{2}$/.test(options.referenceDate || '')
    ? options.referenceDate
    : new Date().toISOString().slice(0, 10);
  const yearMonth = referenceDate.slice(0, 8);
  const sheetName = options.sheetName ?? sheet.name;

  const mappedCols = new Set<number>(
    Object.values(columns).filter((index) => typeof index === 'number' && index >= 0)
  );
  const headerLabelAt = (col: number): string => {
    for (const headerRow of sheet.headerRows) {
      const label = normalizeHeaderLabel(headerRow[col] || '');
      if (label) return label;
    }
    return '';
  };
  const read = (row: string[], field: ActionPlanField): string => {
    const index = columns[field];
    if (index === undefined || index < 0) return '';
    const direct = (row[index] ?? '').toString().trim();
    if (direct) return direct;
    // A merged header range can hold values in any of its columns (the FZ sheets
    // put Dest in the second cell of AB:AC). Read the rest of the same label run,
    // but never step into a column that maps to another field.
    const ownLabel = headerLabelAt(index);
    if (!ownLabel) return '';
    for (let c = index + 1; c < row.length; c++) {
      if (mappedCols.has(c)) break;
      if (headerLabelAt(c) !== ownLabel) break;
      const value = (row[c] ?? '').toString().trim();
      if (value) return value;
    }
    return '';
  };

  let lastInbound = { inboundFlight: '', sta: '', etaAta: '', inboundBayGate: '', origin: '' };

  for (let i = 0; i < sheet.rows.length; i++) {
    const row = sheet.rows[i] || [];
    const rowNumber = sheet.rowNumbers[i] || i + 1;
    const joined = row.filter((cell) => String(cell || '').trim().length > 0).join(' | ');
    const outboundRaw = read(row, 'outboundFlight');
    if (isRowNoise(joined, outboundRaw)) continue;

    const errors: string[] = [];
    const warnings: string[] = [];

    // Inbound block: update when the cell holds a flight, inherit when blank.
    const inboundRaw = read(row, 'inboundFlight');
    if (inboundRaw) {
      if (FLIGHT_PATTERN.test(inboundRaw.toUpperCase())) {
        lastInbound = {
          inboundFlight: inboundRaw,
          sta: read(row, 'sta'),
          etaAta: read(row, 'etaAta'),
          inboundBayGate: read(row, 'inboundBayGate'),
          origin: read(row, 'origin'),
        };
      } else {
        errors.push(`Inbound flight "${inboundRaw}" is not a valid flight number (row ${rowNumber}).`);
        lastInbound = { inboundFlight: '', sta: '', etaAta: '', inboundBayGate: '', origin: '' };
      }
    } else if (!lastInbound.inboundFlight) {
      errors.push(`Inbound flight is missing (row ${rowNumber}).`);
    }

    const inboundFlight = normalizeFlightCell(lastInbound.inboundFlight, 'Inbound', rowNumber, errors);
    const outboundFlight = normalizeFlightCell(outboundRaw, 'Outbound', rowNumber, errors);

    const staRaw = lastInbound.sta;
    const etaRaw = lastInbound.etaAta;
    const stdRaw = read(row, 'std');
    const etdRaw = read(row, 'etdCtd');

    const normalizeLegTime = (raw: string, label: string): string => {
      if (!raw) return '';
      const parsed = normalizeExcelTime(raw);
      if (!parsed) {
        warnings.push(`${label} "${raw}" is not a valid time (row ${rowNumber}).`);
        return '';
      }
      return parsed.time;
    };
    const sta = normalizeLegTime(staRaw, 'STA');
    const etaAta = normalizeLegTime(etaRaw, 'ETA/ATA');
    const std = normalizeLegTime(stdRaw, 'STD');
    const etdCtd = normalizeLegTime(etdRaw, 'ETD/ATD');

    const inboundGateRaw = lastInbound.inboundBayGate;
    const outboundGateRaw = read(row, 'outboundBayGate');
    const inboundGate = splitGate(inboundGateRaw);
    const outboundGate = splitGate(outboundGateRaw);
    if (inboundGateRaw && !inboundGate.gate) warnings.push(`Inbound gate is missing (row ${rowNumber}).`);
    if (outboundGateRaw && !outboundGate.gate) warnings.push(`Outbound gate is missing (row ${rowNumber}).`);

    const connTimeRaw = read(row, 'connTime');
    let connTime = '';
    let connectionMinutes: number | undefined;
    if (connTimeRaw) {
      const conn = normalizeExcelConnTime(connTimeRaw);
      if (!conn) {
        errors.push(`Conn Time "${connTimeRaw}" is not a valid time (row ${rowNumber}).`);
      } else {
        connTime = conn.connTime;
        connectionMinutes = conn.connectionMinutes;
        if (conn.warning) warnings.push(`${conn.warning} (row ${rowNumber}).`);
      }
    }

    const classF = toInt(read(row, 'classF'));
    const classJ = toInt(read(row, 'classJ'));
    const classW = toInt(read(row, 'classW'));
    const classY = toInt(read(row, 'classY'));
    const paxCount = classF + classJ + classW + classY;
    if (paxCount <= 0) {
      errors.push(`Missing passenger count (row ${rowNumber}).`);
    }
    if (sheet.leafTotalColumn !== undefined && sheet.leafTotalColumn >= 0) {
      const totalRaw = (row[sheet.leafTotalColumn] ?? '').toString().trim();
      if (totalRaw) {
        const total = toInt(totalRaw);
        if (total !== paxCount) {
          warnings.push(`Row total (${total}) differs from F+J+W+Y (${paxCount}) (row ${rowNumber}).`);
        }
      }
    }
    const bags = toInt(read(row, 'bags'));

    const rawStatus = read(row, 'statusText');
    const statusText = mapActionPlanStatus(rawStatus);
    if (rawStatus && !KNOWN_STATUSES.has(statusText)) {
      warnings.push(`Status "${rawStatus}" needs review (row ${rowNumber}).`);
    }
    const remarks = read(row, 'remarks');
    const destination = read(row, 'destination');
    const origin = lastInbound.origin;

    // Date: inbound day suffix sets the operational date; year/month come from the reference date.
    const inboundDayMatch = (etaAta || sta).match(/\/(\d{1,2})$/);
    const outboundDayMatch = (etdCtd || std).match(/\/(\d{1,2})$/);
    const inboundDay = inboundDayMatch ? pad2(inboundDayMatch[1]) : '';
    const outboundDay = outboundDayMatch ? pad2(outboundDayMatch[1]) : '';
    const date = inboundDay ? `${yearMonth}${inboundDay}` : referenceDate;
    if (inboundDay && outboundDay && inboundDay !== outboundDay) {
      warnings.push(`Outbound departs on day ${outboundDay} (row ${rowNumber}).`);
    }

    const rushPax =
      (connectionMinutes !== undefined && connectionMinutes < 60) ||
      remarks.toUpperCase().includes('HEAVY')
        ? paxCount
        : 0;
    const specialAssistance = classF > 0 ? 'VIP' : classJ > 0 ? 'CIP' : 'NONE';

    const record: Partial<ActionPlanRecord> = {
      inboundFlight: inboundFlight.canonical,
      sta,
      etaAta,
      inboundBayGate: inboundGateRaw,
      inboundStand: inboundGate.stand,
      inboundGate: inboundGate.gate,
      origin,
      outboundFlight: outboundFlight.canonical,
      std,
      etdCtd,
      outboundBayGate: outboundGateRaw,
      outboundStand: outboundGate.stand,
      outboundGate: outboundGate.gate,
      destination,
      classF,
      classJ,
      classW,
      classY,
      paxCount,
      bags,
      connTime,
      connectionMinutes,
      statusText,
      remarks,
      specialAssistance,
      rushPax,
      date,
    };

    results.push({
      origin: 'EXCEL',
      sheetName,
      rowNumber,
      record,
      errors,
      warnings,
      formatLabel: formatFor(inboundFlight.airline, outboundFlight.airline),
    });
  }

  return results;
}
