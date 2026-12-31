/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure ITT Bus control-center calculations: dashboard metrics, rush level,
 * congestion warning. No React, no fetch, no Date.now().
 */
import type { IttBusRouteArea, IttBusTrip } from './ittBusTrips';
import { gstDateFromIso } from './ittBusTrips';

export interface IttBusThresholds {
  rushWarningMinutes: number | null;
  rushCriticalMinutes: number | null;
  congestionWindowMinutes: number;
  /** Minutes past the due time before a transfer shows as overdue. 0 = right at due time. */
  overdueGraceMinutes: number;
}

export const DEFAULT_ITT_BUS_THRESHOLDS: IttBusThresholds = {
  rushWarningMinutes: null,
  rushCriticalMinutes: null,
  congestionWindowMinutes: 20,
  overdueGraceMinutes: 0,
};

export type IttRushLevel = 'Normal' | 'Rush' | 'Critical' | 'NotSet' | 'NoFlight';

/**
 * Rush level from minutes left until the outbound flight departs.
 * Unset limits never classify a trip. A missing departure time gives NoFlight.
 */
export function classifyIttRush(
  minutesRemaining: number | null,
  thresholds: Pick<IttBusThresholds, 'rushWarningMinutes' | 'rushCriticalMinutes'>,
): IttRushLevel {
  const warn = thresholds.rushWarningMinutes;
  const crit = thresholds.rushCriticalMinutes;
  if (typeof warn !== 'number' || !Number.isFinite(warn) || typeof crit !== 'number' || !Number.isFinite(crit)) {
    return 'NotSet';
  }
  if (minutesRemaining === null || !Number.isFinite(minutesRemaining)) return 'NoFlight';
  if (minutesRemaining <= crit) return 'Critical';
  if (minutesRemaining <= warn) return 'Rush';
  return 'Normal';
}

export interface IttBusMetrics {
  activeBuses: number;
  busesReleasedToday: number;
  busesArrivedToday: number;
  completedTransfersToday: number;
  totalPassengersToday: number;
  /** null until rush limits are set. */
  rushConnections: number | null;
  /** null until a maximum transfer duration is configured. */
  delayedTransfers: number | null;
  /** Today's Terminal 2 transfers (either side is T2). */
  t2TransfersToday: number;
  /** null: no passenger-assignment data source yet. */
  pendingTransfers: number | null;
}

export function computeIttBusMetrics(
  trips: IttBusTrip[],
  nowIso: string,
  thresholds: IttBusThresholds,
  rushCount?: number | null,
): IttBusMetrics {
  const list = Array.isArray(trips) ? trips : [];
  const today = gstDateFromIso(nowIso);
  const active = list.filter((t) => t.status === 'In Transit');
  const todayTrips = list.filter(
    (t) =>
      t.status !== 'Pending' &&
      t.status !== 'Assigned' &&
      t.status !== 'Cancelled' &&
      gstDateFromIso(t.releaseTimestamp || t.createdAt || '') === today,
  );
  const releasedToday = todayTrips;
  const arrivedToday = todayTrips.filter((t) => t.status === 'Arrived');
  const confirmed = arrivedToday.filter((t) => t.handoverStatus === 'Confirmed');
  const t2Today = todayTrips.filter((t) => t.fromArea === 'T2' || t.toArea === 'T2');
  const rushLimitsSet =
    typeof thresholds?.rushWarningMinutes === 'number' && typeof thresholds?.rushCriticalMinutes === 'number';

  return {
    activeBuses: active.length,
    busesReleasedToday: releasedToday.length,
    busesArrivedToday: arrivedToday.length,
    completedTransfersToday: confirmed.length,
    totalPassengersToday: todayTrips.reduce((sum, t) => sum + (Number.isFinite(Number(t.passengerCount)) ? Number(t.passengerCount) : 0), 0),
    rushConnections: rushLimitsSet && typeof rushCount === 'number' && Number.isFinite(rushCount) ? rushCount : null,
    delayedTransfers: null,
    t2TransfersToday: t2Today.length,
    pendingTransfers: null,
  };
}

export interface IttBusCongestionArea {
  area: IttBusRouteArea;
  inTransit: IttBusTrip[];
  warning: boolean;
}

/**
 * In Transit trips released within the last windowMinutes of nowIso, grouped by
 * destination area. An area warns when two or more buses are due at once.
 */
export function computeIttBusCongestion(
  trips: IttBusTrip[],
  nowIso: string,
  windowMinutes: number,
): IttBusCongestionArea[] {
  const now = Date.parse(nowIso);
  if (!Number.isFinite(now)) return [];
  const windowMs = Math.max(0, Number(windowMinutes) || 0) * 60000;
  const byArea = new Map<IttBusRouteArea, IttBusTrip[]>();
  for (const t of Array.isArray(trips) ? trips : []) {
    if (t.status !== 'In Transit') continue;
    const released = Date.parse(t.releaseTimestamp || '');
    if (!Number.isFinite(released)) continue;
    if (released > now || now - released > windowMs) continue;
    const list = byArea.get(t.toArea) || [];
    list.push(t);
    byArea.set(t.toArea, list);
  }
  return Array.from(byArea.entries())
    .map(([area, inTransit]) => ({ area, inTransit, warning: inTransit.length >= 2 }))
    .sort((a, b) => b.inTransit.length - a.inTransit.length);
}
