/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Rush level per In Transit trip, using the live departure flight and the
 * supervisor-set thresholds.
 */
import type { DxbRawFlight } from '../types/flight';
import type { IttBusTrip } from './ittBusTrips';
import { findIttBusFlight } from './ittBusFlightLookup';
import { classifyIttRush, type IttBusThresholds, type IttRushLevel } from './ittBusMetrics';

export interface IttTripRushInfo {
  trip: IttBusTrip;
  level: IttRushLevel;
  minutesRemaining: number | null;
  flightFound: boolean;
}

const LEVEL_ORDER: Record<IttRushLevel, number> = {
  Critical: 0,
  Rush: 1,
  Normal: 2,
  NoFlight: 3,
  NotSet: 4,
};

export function ittTripRushInfo(
  trip: IttBusTrip,
  flights: DxbRawFlight[],
  thresholds: IttBusThresholds,
  nowMs: number,
): IttTripRushInfo {
  const lookup = findIttBusFlight(flights || [], trip.outboundFlight || '', 'D');
  const flight = lookup.mismatch ? null : lookup.flight;
  let minutesRemaining: number | null = null;
  if (flight) {
    const iso = flight.estimatedOffBlockTime || flight.scheduledoffblockTime || '';
    const depMs = iso ? Date.parse(iso) : NaN;
    if (Number.isFinite(depMs)) minutesRemaining = Math.round((depMs - nowMs) / 60000);
  }
  const level = classifyIttRush(minutesRemaining, thresholds);
  return { trip, level, minutesRemaining, flightFound: Boolean(flight) && minutesRemaining !== null };
}

/** In Transit trips that have an outbound flight, most urgent first. */
export function ittBusRushList(
  trips: IttBusTrip[],
  flights: DxbRawFlight[],
  thresholds: IttBusThresholds,
  nowMs: number,
): IttTripRushInfo[] {
  return (Array.isArray(trips) ? trips : [])
    .filter((t) => t.status === 'In Transit' && String(t.outboundFlight || '').trim())
    .map((t) => ittTripRushInfo(t, flights, thresholds, nowMs))
    .sort((a, b) => {
      const d = LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level];
      if (d !== 0) return d;
      const am = a.minutesRemaining ?? Number.MAX_SAFE_INTEGER;
      const bm = b.minutesRemaining ?? Number.MAX_SAFE_INTEGER;
      return am - bm;
    });
}
