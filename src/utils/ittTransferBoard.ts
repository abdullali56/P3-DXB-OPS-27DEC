/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * T-Desk Dispatch Board (pure helpers).
 *
 * Turns ITT Bus trips and Action Plan connections into board cards grouped
 * by stage. No React, no fetch, no Date.now().
 */
import type { DxbRawFlight } from '../types/flight';
import type { IttBusTrip, IttTripCabins, IttTripStatus } from './ittBusTrips';
import { gstDateFromIso, gstHmFromIso, paxShortLabel, tripCabinBreakdown } from './ittBusTrips';
import { findIttBusFlight } from './ittBusFlightLookup';

export type IttBoardStage = 'pending' | 'assigned' | 'intransit' | 'overdue' | 'closed';

export const ITT_BOARD_COLUMNS: { id: Exclude<IttBoardStage, 'closed'>; label: string }[] = [
  { id: 'pending', label: 'Pending Bus' },
  { id: 'assigned', label: 'Bus Assigned' },
  { id: 'intransit', label: 'In Transit' },
  { id: 'overdue', label: 'Overdue / Closed' },
];

export interface IttTransferCard {
  key: string;
  tripId: string;
  recordVersion?: number;
  source: 'action-plan' | 'manual' | 'trip';
  sourceKey?: string;
  city: string;
  inboundFlight: string;
  outboundFlight: string;
  inboundGate: string;
  gate: string;
  fromArea: string;
  toArea: string;
  dueAt: string;
  dueLabel: string;
  paxShort: string;
  busNumber: string;
  stage: IttBoardStage;
  statusLine: string;
  overdueMinutes: number | null;
  cabins: IttTripCabins | null;
  releaseTimestamp: string;
}

/** Whole minutes past due + grace, or null when the date is empty/invalid or not reached. */
export function overdueMinutes(dueAtIso: string, nowMs: number, graceMinutes: number): number | null {
  if (!dueAtIso) return null;
  const due = Date.parse(dueAtIso);
  if (!Number.isFinite(due)) return null;
  const grace = Math.max(0, Number(graceMinutes) || 0) * 60000;
  const over = nowMs - (due + grace);
  if (!Number.isFinite(over) || over <= 0) return null;
  return Math.floor(over / 60000);
}

export function transferStage(status: IttTripStatus, dueAtIso: string, nowMs: number, graceMinutes: number): IttBoardStage {
  if (status === 'Pending') return 'pending';
  if (status === 'Arrived' || status === 'Cancelled') return 'closed';
  if (overdueMinutes(dueAtIso, nowMs, graceMinutes) !== null) return 'overdue';
  return status === 'Assigned' ? 'assigned' : 'intransit';
}

/** Stored due time, else the live outbound flight ETD/STD when it matches. */
export function resolveTripDueAt(trip: IttBusTrip, liveFlights: DxbRawFlight[]): string {
  if (trip.dueAt) return trip.dueAt;
  const lookup = findIttBusFlight(liveFlights || [], trip.outboundFlight || '', 'D');
  const flight = lookup.mismatch ? null : lookup.flight;
  if (!flight) return '';
  return flight.estimatedOffBlockTime || flight.scheduledoffblockTime || '';
}

/** True when a closed trip closed today (GST). */
export function closedOnGstDate(trip: IttBusTrip, todayGst: string): boolean {
  if (trip.status === 'Arrived') return gstDateFromIso(trip.arrivalTimestamp) === todayGst;
  if (trip.status === 'Cancelled') {
    const cancels = (trip.exceptions || []).filter((e) => e.code === 'CANCELLED');
    const last = cancels[cancels.length - 1];
    const at = last?.at || trip.updatedAt || '';
    return gstDateFromIso(at) === todayGst;
  }
  return false;
}

/** Board flights line: compact uppercase, joined with '+'. */
export function compactFlights(inbound: string, outbound: string): string {
  const a = String(inbound || '').toUpperCase().replace(/\s+/g, '');
  const b = String(outbound || '').toUpperCase().replace(/\s+/g, '');
  if (a && b) return `${a}+${b}`;
  return a || b;
}

function statusLineFor(
  trip: IttBusTrip,
  stage: IttBoardStage,
  overdue: number | null,
): string {
  if (stage === 'pending') return 'Awaiting bus';
  if (stage === 'assigned') return trip.inboundGate ? `Staged at ${trip.inboundGate}` : 'Bus assigned';
  if (stage === 'overdue') return `+${overdue ?? 0}m overdue`;
  if (stage === 'intransit') return `Released ${gstHmFromIso(trip.releaseTimestamp)} GST`;
  return trip.status === 'Cancelled'
    ? 'Cancelled'
    : `Arrived ${gstHmFromIso(trip.arrivalTimestamp)} GST`;
}

export function buildTripCards(
  trips: IttBusTrip[],
  liveFlights: DxbRawFlight[],
  nowMs: number,
  graceMinutes: number,
  todayGst: string,
): IttTransferCard[] {
  const out: IttTransferCard[] = [];
  for (const trip of Array.isArray(trips) ? trips : []) {
    if (!trip || !trip.tripId) continue;
    const dueAt = resolveTripDueAt(trip, liveFlights);
    const stage = transferStage(trip.status, dueAt, nowMs, graceMinutes);
    if (stage === 'closed' && !closedOnGstDate(trip, todayGst)) continue;
    const overdue = stage === 'overdue' ? overdueMinutes(dueAt, nowMs, graceMinutes) : null;
    const cabins = tripCabinBreakdown(trip);
    out.push({
      key: `trip:${trip.tripId}`,
      tripId: trip.tripId,
      recordVersion: trip.recordVersion,
      source: trip.source ?? 'trip',
      sourceKey: trip.sourceKey,
      city: (trip.destination || '—').toUpperCase(),
      inboundFlight: trip.inboundFlight || '',
      outboundFlight: trip.outboundFlight || '',
      inboundGate: trip.inboundGate || '',
      gate: trip.gate || '',
      fromArea: trip.fromArea,
      toArea: trip.toArea,
      dueAt,
      dueLabel: gstHmFromIso(dueAt) || '—',
      paxShort: paxShortLabel(cabins),
      busNumber: trip.busNumber || '',
      stage,
      statusLine: statusLineFor(trip, stage, overdue),
      overdueMinutes: overdue,
      cabins,
      releaseTimestamp: trip.releaseTimestamp || '',
    });
  }
  return out;
}

/** Earliest due first, no due last, tie by tripId. */
export function sortCards(cards: IttTransferCard[]): IttTransferCard[] {
  const dueMs = (c: IttTransferCard): number => {
    const ms = c.dueAt ? Date.parse(c.dueAt) : NaN;
    return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER;
  };
  return [...cards].sort((a, b) => {
    const da = dueMs(a);
    const db = dueMs(b);
    if (da !== db) return da - db;
    return String(a.tripId || '').localeCompare(String(b.tripId || ''));
  });
}

export function mergeBoardColumns(
  actionPlanCards: IttTransferCard[],
  tripCards: IttTransferCard[],
): Record<Exclude<IttBoardStage, 'closed'>, IttTransferCard[]> {
  const all = [...(actionPlanCards || []), ...(tripCards || [])];
  const grouped: Record<Exclude<IttBoardStage, 'closed'>, IttTransferCard[]> = {
    pending: [],
    assigned: [],
    intransit: [],
    overdue: [],
  };
  for (const card of all) {
    if (card.stage === 'pending') grouped.pending.push(card);
    else if (card.stage === 'assigned') grouped.assigned.push(card);
    else if (card.stage === 'intransit') grouped.intransit.push(card);
    else grouped.overdue.push(card);
  }
  grouped.pending = sortCards(grouped.pending);
  grouped.assigned = sortCards(grouped.assigned);
  grouped.intransit = sortCards(grouped.intransit);
  grouped.overdue = sortCards(grouped.overdue);
  return grouped;
}

export function filterBoardCards(cards: IttTransferCard[], query: string): IttTransferCard[] {
  const raw = String(query || '').trim().toLowerCase();
  if (!raw) return [...(cards || [])];
  const compact = raw.replace(/\s+/g, '');
  return (cards || []).filter((c) => {
    const hay = [
      c.city, c.inboundFlight, c.outboundFlight, compactFlights(c.inboundFlight, c.outboundFlight),
      c.inboundGate, c.gate, c.busNumber, c.tripId, c.fromArea, c.toArea, c.sourceKey || '',
    ].join(' ').toLowerCase();
    const compactHay = hay.replace(/\s+/g, '');
    return hay.includes(raw) || compactHay.includes(compact);
  });
}
