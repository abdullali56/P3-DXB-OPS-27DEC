/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Plain-text Teams update for one ITT bus trip. No emoji, no HTML.
 */
import type { IttBusTrip } from './ittBusTrips';
import {
  formatDuration,
  gstHmFromIso,
  journeyDurationMinutes,
  routeLabel,
  tripCabinBreakdown,
} from './ittBusTrips';

const val = (s?: string): string => {
  const v = String(s || '').trim();
  return v || '-';
};

export function buildIttBusTeamsUpdate(trip: IttBusTrip): string {
  const cabins = tripCabinBreakdown(trip);
  const totalLine = cabins
    ? `Total Passengers: ${trip.passengerCount} (F ${cabins.firstClass} J ${cabins.businessClass} W ${cabins.premiumEconomy} Y ${cabins.economyClass})`
    : `Total Passengers: ${trip.passengerCount}`;

  const lines: string[] = [
    'ITT BUS CONNECTION UPDATE',
    `Direction: ${routeLabel(trip.fromArea)} -> ${routeLabel(trip.toArea)}`,
    `Trip: ${trip.tripId} | Bus: ${val(trip.busNumber)}`,
    `Inbound Flight: ${val(trip.inboundFlight)}`,
    `Outbound Flight: ${val(trip.outboundFlight)} | Dest: ${val(trip.destination)} | Gate: ${val(trip.gate)}`,
    totalLine,
    `Released At: ${gstHmFromIso(trip.releaseTimestamp) || '-'} by ${val(trip.releasedBy)}`,
  ];

  if (trip.status === 'Arrived' && trip.arrivalTimestamp) {
    const duration = formatDuration(journeyDurationMinutes(trip.releaseTimestamp, trip.arrivalTimestamp));
    lines.push(`Arrived At: ${gstHmFromIso(trip.arrivalTimestamp)} by ${val(trip.receivedBy)} | Duration: ${duration}`);
    if (trip.escortedBy && trip.escortedBy.trim()) lines.push(`Escorted By: ${trip.escortedBy.trim()}`);
    if (trip.arrivalNote && trip.arrivalNote.trim()) lines.push(`Note: ${trip.arrivalNote.trim()}`);
  } else {
    lines.push('Arrived At: Pending');
  }

  lines.push(`Status: ${trip.status}`);
  return lines.join('\n');
}

export async function copyIttBusTeamsText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Clipboard is blocked in this browser context.
  }
  return false;
}
