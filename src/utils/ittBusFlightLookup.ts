/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus flight lookup (pure helpers).
 * Finds an arrival or departure flight in the live flight feed from a typed
 * flight number and builds the full detail rows shown in the ITT Bus screen.
 */
import type { DxbRawFlight } from '../types/flight';
import {
  formatDxbDate,
  formatDxbTime,
  formatFlightNumber,
  getCurrentDxbDateString,
  getDxbDateKey,
  parseDxbFlightDateTime,
} from './flightUtils';

export type IttFlightDirection = 'A' | 'D';

export interface IttFlightLookupResult {
  /** Matched live flight, or null when nothing matches. */
  flight: DxbRawFlight | null;
  /** Cleaned query that was searched. */
  query: string;
  /** True when the flight exists only in the opposite direction feed. */
  mismatch: boolean;
}

export interface IttFlightDetailField {
  label: string;
  value: string;
}

export interface IttFlightDetails {
  flightLabel: string;
  airline: string;
  directionLabel: 'Arrival' | 'Departure';
  route: string;
  status: string;
  fields: IttFlightDetailField[];
}

/** Uppercase, remove spaces and separators: " ek 150 " -> "EK150". */
export function normalizeIttFlightQuery(value?: string): string {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

/** True when the flight number is a flydubai (FZ) flight, for example "FZ 102" or "fz102". */
export function isFlydubaiFlight(flightNumber: string): boolean {
  return /^FZ\d+$/.test(normalizeIttFlightQuery(flightNumber));
}

/** Compares "EK0583" and "EK583" as the same flight. */
function flightDigitKey(normalized: string): string {
  const m = normalized.match(/^([A-Z0-9]{2})(\d+)$/);
  if (!m) return normalized;
  return `${m[1]}${m[2].replace(/^0+(?=\d)/, '')}`;
}

function flightKeys(flight: DxbRawFlight): string[] {
  const raw = normalizeIttFlightQuery(flight.flightNumber);
  const keys = new Set<string>();
  if (!raw) return [];
  keys.add(raw);
  keys.add(raw.replace(/Z$/, ''));
  if (flight.airlineCode_iata) {
    const code = normalizeIttFlightQuery(flight.airlineCode_iata);
    const digitsOnly = raw.replace(/^[A-Z0-9]{2}/, '');
    if (digitsOnly) {
      keys.add(flightDigitKey(`${code}${digitsOnly}`));
    }
  }
  return Array.from(keys).map(flightDigitKey).filter(Boolean);
}

function isArrivalFlight(flight: DxbRawFlight): boolean {
  return flight.arrivalDepartureFlag === 'A' || flight.aviation === 'arrival';
}

function scheduledIsoOf(flight: DxbRawFlight): string | undefined {
  return isArrivalFlight(flight)
    ? flight.scheduledOnblockTime || flight.scheduledoffblockTime
    : flight.scheduledoffblockTime || flight.scheduledOnblockTime;
}

/** Prefer today's flight, then the one closest to now. */
function pickBestFlight(candidates: DxbRawFlight[]): DxbRawFlight | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  const today = getCurrentDxbDateString();
  const now = Date.now();
  const score = (f: DxbRawFlight) => {
    const iso = scheduledIsoOf(f);
    const isToday = iso && getDxbDateKey(iso) === today ? 0 : 1;
    const time = parseDxbFlightDateTime(iso)?.getTime();
    const distance = time ? Math.abs(time - now) : Number.MAX_SAFE_INTEGER;
    return { isToday, distance };
  };
  return [...candidates].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    if (sa.isToday !== sb.isToday) return sa.isToday - sb.isToday;
    return sa.distance - sb.distance;
  })[0];
}

/**
 * Find a flight by number. Same-direction flights win; if only the opposite
 * direction exists, it is returned with mismatch = true.
 */
export function findIttBusFlight(
  flights: DxbRawFlight[] | null | undefined,
  query: string,
  direction: IttFlightDirection
): IttFlightLookupResult {
  const cleaned = normalizeIttFlightQuery(query);
  if (!cleaned) return { flight: null, query: '', mismatch: false };
  const wanted = flightDigitKey(cleaned.replace(/Z$/, ''));
  const list = Array.isArray(flights) ? flights : [];
  const matches = list.filter((f) => f && flightKeys(f).includes(wanted));
  if (matches.length === 0) return { flight: null, query: cleaned, mismatch: false };

  const sameDirection = matches.filter((f) =>
    direction === 'A' ? isArrivalFlight(f) : !isArrivalFlight(f)
  );
  if (sameDirection.length > 0) {
    return { flight: pickBestFlight(sameDirection), query: cleaned, mismatch: false };
  }
  return { flight: pickBestFlight(matches), query: cleaned, mismatch: true };
}

function timeWithDate(iso?: string): string {
  if (!iso) return '—';
  const time = formatDxbTime(iso);
  if (time === '—') return '—';
  const date = formatDxbDate(iso);
  return date ? `${time} · ${date}` : time;
}

function cleanValue(value?: string): string {
  const v = String(value || '').trim();
  return v && v !== '—' ? v : '';
}

/** Full detail block for one live flight. */
export function getIttFlightDetails(flight: DxbRawFlight): IttFlightDetails {
  const arrival = isArrivalFlight(flight);
  const directionLabel = arrival ? 'Arrival' : 'Departure';
  const flightLabel = formatFlightNumber(flight.flightNumber);
  const airline = cleanValue(flight.airlineName) || cleanValue(flight.airlineCode_iata) || '—';

  const placeCode = arrival
    ? cleanValue(flight.origin_iata) || cleanValue(flight.originName)
    : cleanValue(flight.destination_iata) || cleanValue(flight.destinationName);
  const placeName = arrival ? cleanValue(flight.originName) : cleanValue(flight.destinationName);
  const placeLabel = placeName && placeName.toUpperCase() !== placeCode.toUpperCase()
    ? `${placeCode} · ${placeName}`
    : placeCode;
  const route = arrival
    ? `${placeLabel || '—'} → DXB`
    : `DXB → ${placeLabel || '—'}`;

  const scheduled = timeWithDate(scheduledIsoOf(flight));
  const estimated = timeWithDate(
    arrival ? flight.estimatedOnBlockTime : flight.estimatedOffBlockTime
  );
  const actual = timeWithDate(
    arrival
      ? flight.actualLandingTime || flight.actualOnBlockTime
      : flight.actualTakeOffTime || flight.actualOffBlockTime
  );

  const gate = cleanValue(flight.gateNumber);
  const stand = cleanValue(flight.aircraftParkingPosition);
  const terminal = cleanValue(flight.aircraftTerminal);
  const belt = arrival ? cleanValue(flight.baggageBeltNumber) : '';
  const status = cleanValue(flight.flightStatus) || cleanValue(flight.flightStatusTextA) || '—';

  const fields: IttFlightDetailField[] = [
    { label: 'Airline', value: airline },
    { label: 'Route', value: route },
    { label: arrival ? 'STA (scheduled)' : 'STD (scheduled)', value: scheduled },
    { label: arrival ? 'ETA (estimated)' : 'ETD (estimated)', value: estimated },
    { label: arrival ? 'ATA (actual)' : 'ATD (actual)', value: actual },
    { label: 'Status', value: status },
    { label: 'Gate', value: gate || '—' },
    { label: 'Stand', value: stand || '—' },
    { label: 'Terminal', value: terminal ? `T${terminal}` : '—' },
  ];
  if (belt) fields.push({ label: 'Baggage belt', value: belt });

  return { flightLabel, airline, directionLabel, route, status, fields };
}

function flightTimeMs(iso?: string): number | null {
  if (!iso) return null;
  const d = parseDxbFlightDateTime(iso);
  const ms = d ? d.getTime() : Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Connecting time in minutes: inbound arrival to outbound departure.
 * Arrival uses actual, then estimated, then scheduled on-block time.
 * Departure uses estimated, then scheduled off-block time.
 * Returns null when either flight or its time is missing.
 */
export function ittConnectingMinutes(
  inbound: DxbRawFlight | null | undefined,
  outbound: DxbRawFlight | null | undefined
): number | null {
  if (!inbound || !outbound) return null;
  const arrival = flightTimeMs(
    inbound.actualLandingTime || inbound.actualOnBlockTime || inbound.estimatedOnBlockTime || inbound.scheduledOnblockTime
  );
  const departure = flightTimeMs(
    outbound.estimatedOffBlockTime || outbound.scheduledoffblockTime
  );
  if (arrival === null || departure === null) return null;
  return Math.round((departure - arrival) / 60000);
}

/** Destination text used to pre-fill the dispatch Dest field. */
export function ittFlightDestination(flight: DxbRawFlight | null): string {
  if (!flight) return '';
  return cleanValue(flight.destinationName) || cleanValue(flight.destination_iata);
}

/** Gate text used to pre-fill the dispatch Gate field. */
export function ittFlightGate(flight: DxbRawFlight | null): string {
  if (!flight) return '';
  return cleanValue(flight.gateNumber);
}

/** Clean one-line flight / destination / gate label for a trip row. */
export function tripFlightsLabel(trip: {
  inboundFlight?: string;
  outboundFlight?: string;
  destination?: string;
  gate?: string;
}): string {
  const inbound = cleanValue(trip.inboundFlight);
  const outbound = cleanValue(trip.outboundFlight);
  const destination = cleanValue(trip.destination);
  const gate = cleanValue(trip.gate);

  let flightPart = '';
  if (inbound && outbound) flightPart = `${inbound} / ${outbound}`;
  else if (inbound) flightPart = `I/B ${inbound}`;
  else if (outbound) flightPart = `O/B ${outbound}`;

  const extras: string[] = [];
  if (destination) extras.push(destination);
  if (gate) extras.push(destination ? `(${gate})` : `Gate ${gate}`);

  if (!flightPart) return extras.join(' · ') || '—';
  return extras.length > 0 ? `${flightPart} · ${extras.join(' ')}` : flightPart;
}
