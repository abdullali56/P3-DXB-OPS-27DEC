/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Plain-text Teams update for one ITT bus trip. No emoji, no HTML.
 */
import type { IttBusTrip } from './ittBusTrips';
import {
  formatDuration,
  gstDateFromIso,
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

const paxLine = (trip: IttBusTrip, label: string): string => {
  const cabins = tripCabinBreakdown(trip);
  return cabins
    ? `${label}: ${trip.passengerCount} (F ${cabins.firstClass} J ${cabins.businessClass} W ${cabins.premiumEconomy} Y ${cabins.economyClass})`
    : `${label}: ${trip.passengerCount}`;
};

/** Rush or Critical alert text for one trip. Plain text, never auto-posted. */
export function buildIttRushAlert(
  trip: IttBusTrip,
  level: 'Rush' | 'Critical' | 'Normal',
  minutesRemaining: number | null,
): string {
  const header =
    level === 'Critical' ? 'CRITICAL ITT CONNECTION' : level === 'Rush' ? 'ITT RUSH CONNECTION' : 'ITT CONNECTION UPDATE';
  const remaining =
    minutesRemaining === null || minutesRemaining === undefined || !Number.isFinite(Number(minutesRemaining))
      ? 'Unknown'
      : `${Math.max(0, Math.round(Number(minutesRemaining)))} min`;
  return [
    header,
    `Trip: ${trip.tripId}`,
    `Inbound: ${val(trip.inboundFlight)}`,
    `Outbound: ${val(trip.outboundFlight)}`,
    `Direction: ${routeLabel(trip.fromArea)} -> ${routeLabel(trip.toArea)}`,
    paxLine(trip, 'Passengers'),
    `Bus: ${val(trip.busNumber)}`,
    `Released: ${gstHmFromIso(trip.releaseTimestamp) || '-'}`,
    `Remaining Connection: ${remaining}`,
    `Status: ${trip.status}`,
  ].join('\n');
}

/** Terminal 2 transfer update for one trip. Escort and note stay out of this message. */
export function buildIttT2Update(trip: IttBusTrip): string {
  const lines: string[] = [
    'ITT TERMINAL 2 TRANSFER UPDATE',
    `Trip: ${trip.tripId} | Bus: ${val(trip.busNumber)}`,
    `Direction: ${routeLabel(trip.fromArea)} -> ${routeLabel(trip.toArea)}`,
    `Inbound: ${val(trip.inboundFlight)}`,
    `Outbound (FZ): ${val(trip.outboundFlight)}`,
    `Dest/Gate: ${val(trip.destination)} | Gate: ${val(trip.gate)}`,
    paxLine(trip, 'PAX'),
    `Bus: ${val(trip.busNumber)}`,
    `Released: ${gstHmFromIso(trip.releaseTimestamp) || '-'} by ${val(trip.releasedBy)}`,
  ];
  if (trip.status === 'Arrived' && trip.arrivalTimestamp) {
    const duration = formatDuration(journeyDurationMinutes(trip.releaseTimestamp, trip.arrivalTimestamp));
    lines.push(`Arrived: ${gstHmFromIso(trip.arrivalTimestamp)} by ${val(trip.receivedBy)} | Duration: ${duration}`);
  } else {
    lines.push('Arrived: Pending');
  }
  lines.push(`Status: ${trip.status}`);
  return lines.join('\n');
}

/** Shift handover block for the trips visible in a filter. Plain text. */
export function buildIttShiftHandover(trips: IttBusTrip[], operatorName: string, nowIso: string): string {
  const list = Array.isArray(trips) ? trips : [];
  const released = list.length;
  const arrived = list.filter((t) => t.status === 'Arrived').length;
  const cancelled = list.filter((t) => t.status === 'Cancelled').length;
  const inTransit = list.filter((t) => t.status === 'In Transit').length;
  const now = new Date(nowIso);
  const h = Number.isNaN(now.getTime()) ? 0 : (now.getUTCHours() + 4) % 24;
  const shift = h >= 5 && h < 17 ? 'Morning (05:00-17:00)' : 'Night (17:00-05:00)';
  const lines: string[] = [
    'ITT BUS SHIFT HANDOVER',
    `Date: ${gstDateFromIso(nowIso) || '-'} (GST) | Shift: ${shift}`,
    `Operator: ${val(operatorName)}`,
    `Released: ${released}`,
    `Arrived: ${arrived}`,
    `Cancelled: ${cancelled}`,
    `In Transit: ${inTransit}`,
    'Trips:',
  ];
  if (list.length === 0) lines.push('No trips');
  for (const t of list) {
    const flights = `${val(t.inboundFlight)} / ${val(t.outboundFlight)}`;
    lines.push(
      `${t.tripId} | ${val(t.busNumber)} | ${routeLabel(t.fromArea)} -> ${routeLabel(t.toArea)} | ${flights} | ${t.passengerCount} PAX | ${t.status}`,
    );
  }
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
