/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ConnectionAlertRecord } from '../types/flight';
import { resolveArrivalMapping, resolveDepartureMapping } from './standGateMapping';
import { cleanGateOrStand } from './flightUtils';
import { normalizeFlightNumber } from '../services/eccOperationsService';

export interface AlertLocation {
  stand?: string;
  gate?: string;
  isRemote: boolean;
}

export type AlertCountdownTone = 'unknown' | 'past' | 'now' | 'soon' | 'later';

export interface AlertCountdown {
  label: string;
  minutes: number | null;
  tone: AlertCountdownTone;
}

export interface ConnectionAlertReportRow {
  direction: 'Arrival' | 'Departure';
  flightNumber: string;
  airline: string;
  alertType: string;
  severity: 'critical' | 'warning' | 'info';
  stand: string;
  gate: string;
  detail: string;
  afterShift: string;
  scheduled: string;
  countdown: string;
  countdownTone: AlertCountdownTone;
}

export interface ConnectionAlertReport {
  generatedAtGst: string;
  filterSummary: string;
  total: number;
  rows: ConnectionAlertReportRow[];
}

const DXB_OFFSET_MS = 4 * 60 * 60 * 1000;
const DXB_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Resolve BOTH Stand and Gate from Control Settings mappings when the alert lacks one. */
export function resolveAlertLocation(alert: ConnectionAlertRecord): AlertLocation {
  let stand = alert.parkingStand?.trim();
  let gate = alert.gateNumber?.trim();

  if (!gate) {
    if (alert.mappedGate) {
      gate = alert.mappedGate;
    } else if (stand) {
      if (alert.direction === 'Arrival') {
        const mapping = resolveArrivalMapping(stand, undefined);
        gate = mapping.mappedGate || mapping.gate;
      } else {
        const mapping = resolveDepartureMapping(undefined, stand);
        gate = mapping.mappedGate || mapping.gate;
      }
    }
  }

  if (!stand) {
    if (alert.mappedStand) {
      stand = alert.mappedStand;
    } else if (gate) {
      if (alert.direction === 'Arrival') {
        const mapping = resolveArrivalMapping(undefined, gate);
        stand = mapping.mappedStand || mapping.stand;
      } else {
        const mapping = resolveDepartureMapping(gate, undefined);
        stand = mapping.mappedStand || mapping.stand;
      }
    }
  }

  const isRemote = alert.isRemote || gate === 'Remote' || stand === 'Remote';

  return { stand, gate, isRemote };
}

function formatDuration(totalMinutes: number): string {
  const d = Math.abs(totalMinutes);
  if (d < 60) return `${d}m`;
  return `${Math.floor(d / 60)}h ${String(d % 60).padStart(2, '0')}m`;
}

/**
 * Countdown to an alert's scheduled HH:mm (Dubai GST) time.
 * Uses the current Dubai calendar date so a 23:55 alert and a 00:05 clock work.
 */
export function formatAlertCountdown(scheduledTime: string, nowMs: number = Date.now()): AlertCountdown {
  const raw = (scheduledTime || '').trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(raw);
  if (!match) {
    return { label: '--', minutes: null, tone: 'unknown' };
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return { label: '--', minutes: null, tone: 'unknown' };
  }

  const dxbNow = new Date(nowMs + DXB_OFFSET_MS);
  const targetMs =
    Date.UTC(dxbNow.getUTCFullYear(), dxbNow.getUTCMonth(), dxbNow.getUTCDate(), hours, minutes, 0, 0) -
    DXB_OFFSET_MS;
  const diffMin = Math.round((targetMs - nowMs) / 60000);

  if (diffMin <= -1) {
    return { label: `Past ${formatDuration(diffMin)}`, minutes: diffMin, tone: 'past' };
  }
  if (diffMin === 0) {
    return { label: 'Now', minutes: 0, tone: 'now' };
  }
  const tone: AlertCountdownTone = diffMin <= 30 ? 'soon' : 'later';
  return { label: `in ${formatDuration(diffMin)}`, minutes: diffMin, tone };
}

/** Dubai (GST, UTC+4) date/time parts for a timestamp. */
export function getDxbDateTimeParts(nowMs: number = Date.now()): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
} {
  const parts = DXB_TIME_FORMATTER.formatToParts(new Date(nowMs));
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: pick('hour'),
    minute: pick('minute'),
  };
}

function formatLocationText(alert: ConnectionAlertRecord): { stand: string; gate: string } {
  const { stand, gate } = resolveAlertLocation(alert);
  const standText = stand ? (stand === 'Remote' ? 'Remote Stand' : `Stand ${cleanGateOrStand(stand)}`) : '';
  const gateText = gate ? (gate === 'Remote' ? 'Remote Gate' : `Gate ${cleanGateOrStand(gate)}`) : '';
  return { stand: standText, gate: gateText };
}

export function buildConnectionAlertReport(
  alerts: ConnectionAlertRecord[],
  options: {
    nowMs?: number;
    showCountdown: boolean;
    filterSummary: string;
    afterShiftClockByFlight?: Map<string, string> | Record<string, string>;
  }
): ConnectionAlertReport {
  const nowMs = options.nowMs ?? Date.now();
  const parts = getDxbDateTimeParts(nowMs);
  const afterShiftSource = options.afterShiftClockByFlight;
  const lookupAfterShiftClock = (flightNumber: string): string => {
    if (!afterShiftSource) return '';
    const key = normalizeFlightNumber(flightNumber);
    if (afterShiftSource instanceof Map) return afterShiftSource.get(key) || '';
    return afterShiftSource[key] || '';
  };
  const rows: ConnectionAlertReportRow[] = alerts.map((alert) => {
    const location = formatLocationText(alert);
    const clock = lookupAfterShiftClock(alert.flightNumber || '');
    const afterShift = clock
      ? `${alert.direction === 'Departure' ? 'Departs' : 'Arrives'} after ${clock}`
      : '';
    const countdown = options.showCountdown
      ? formatAlertCountdown(alert.time, nowMs)
      : { label: '', minutes: null, tone: 'unknown' as AlertCountdownTone };
    return {
      direction: alert.direction,
      flightNumber: alert.flightNumber || '',
      airline: alert.airline || '',
      alertType: alert.alertType || '',
      severity: alert.severity,
      stand: location.stand,
      gate: location.gate,
      detail: alert.detail || '',
      afterShift,
      scheduled: alert.time || '',
      countdown: countdown.label,
      countdownTone: countdown.tone,
    };
  });
  return {
    generatedAtGst: `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute} GST`,
    filterSummary: options.filterSummary,
    total: rows.length,
    rows,
  };
}
