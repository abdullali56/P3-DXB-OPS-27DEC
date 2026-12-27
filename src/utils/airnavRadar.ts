/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DxbRawFlight } from '../types/flight';
import {
  AirNavCanonicalIdentity,
  AirNavFlightPhase,
  AirNavSyncState,
  AirNavTrackerSnapshot,
  AodbArrivalPhase,
  AodbDeparturePhase,
  ArrivalDiscrepancyAlert,
  ArrivalVerificationResult,
  VerificationOutcome,
} from '../types/airnavVerification';
import {
  formatDxbTime,
  formatFlightNumber,
  formatFlightStatusDisplay,
  getDxbDateKey,
  getFlightCountdown,
  getInboundArrivalClockBreakdown,
  parseDxbFlightDateTime,
  toClockOrPlaceholder,
} from './flightUtils';

export const AIRNAV_MULTI_BASE_URL = 'https://www.airnavradar.com/multi/';
export const DEFAULT_TRACKER_STALE_SECONDS = 600; // 10 minutes
export const DEFAULT_AODB_STALE_SECONDS = 900; // 15 minutes

/** Valid AirNav Radar single-flight identifier: 2-3 char airline IATA/ICAO + 1-5 digits + optional suffix letter */
const AIRNAV_IDENTIFIER_REGEX = /^([A-Z]{2,3}|[A-Z]\d|\d[A-Z])(\d{1,5})([A-Z]?)$/;

/**
 * Normalize an airline + flight number pair into a validated AirNav flight identifier.
 * Preserves exact airline identity (e.g. EK 082 -> EK82, EK 856 Z -> EK856, FZ 1856 A -> FZ1856).
 * Never confuses EK and FZ, and never fabricates missing digits.
 */
export function parseValidatedAirNavFlightNumber(
  rawFlightNumber?: string,
  airlineCodeIata?: string
): {
  airlineCode: string;
  flightDigits: string;
  suffix: string;
  canonical: string;
} | null {
  if (!rawFlightNumber || typeof rawFlightNumber !== 'string') return null;

  // Strip Dubai Airports operational trailing "Z" suffix and standalone trailing " A" flag
  const cleaned = rawFlightNumber
    .replace(/\s*Z$/i, '')
    .replace(/\s+A\s*$/i, '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');

  if (!cleaned) return null;

  const explicitAirline = (airlineCodeIata || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  let match = cleaned.match(AIRNAV_IDENTIFIER_REGEX);
  if (!match && explicitAirline && /^\d{1,5}[A-Z]?$/.test(cleaned)) {
    match = `${explicitAirline}${cleaned}`.match(AIRNAV_IDENTIFIER_REGEX);
  }
  if (!match) return null;

  const parsedAirline = match[1];
  const rawDigits = match[2];
  const suffix = match[3] || '';

  // Reject conflicting explicit airline vs flightNumber prefix (e.g. airlineCode=EK, flightNumber=FZ856)
  if (explicitAirline && explicitAirline.length === parsedAirline.length && explicitAirline !== parsedAirline) {
    return null;
  }

  // Strip leading zeros while keeping at least 1 digit (e.g. "082" -> "82", "004" -> "4")
  const flightDigits = rawDigits.replace(/^0+/, '') || '';
  if (!flightDigits || flightDigits === '0') {
    return null;
  }

  return {
    airlineCode: parsedAirline,
    flightDigits,
    suffix,
    canonical: `${parsedAirline}${flightDigits}${suffix}`,
  };
}

/**
 * Validate and construct an AirNav Radar tracking URL for a single flight.
 * Strict format: https://www.airnavradar.com/multi/{FLIGHT_IDENTIFIER}
 * Returns null if the identifier does not conform to AirNav Radar's supported format.
 */
export function buildAirNavTrackingUrl(identifierOrIdentity?: string | AirNavCanonicalIdentity | null): string | null {
  if (!identifierOrIdentity) return null;

  const raw =
    typeof identifierOrIdentity === 'string'
      ? identifierOrIdentity.trim().toUpperCase()
      : identifierOrIdentity.valid
      ? identifierOrIdentity.canonicalFlightNumber
      : '';

  if (!raw || !AIRNAV_IDENTIFIER_REGEX.test(raw)) {
    return null;
  }

  const parsed = parseValidatedAirNavFlightNumber(raw);
  if (!parsed) return null;

  const url = `${AIRNAV_MULTI_BASE_URL}${encodeURIComponent(parsed.canonical)}`;
  if (!url.startsWith(AIRNAV_MULTI_BASE_URL)) {
    return null;
  }
  return url;
}

/**
 * Build canonical flight identity for exact matching against AirNav Radar records.
 * Requires valid airline code, flight number, operational date (GST), direction, and arrival airport.
 */
export function buildAirNavCanonicalIdentity(flight: DxbRawFlight | null | undefined): AirNavCanonicalIdentity {
  if (!flight) {
    return {
      valid: false,
      matchKey: '',
      rawFlightNumber: '',
      airlineCode: '',
      flightDigits: '',
      canonicalFlightNumber: '',
      displayFlightNumber: '—',
      operationalDate: '',
      direction: 'A',
      arrivalAirport: '',
      errorReason: 'Missing flight record',
    };
  }

  const rawFlightNumber = String(flight.flightNumber || '').trim();
  const displayFlightNumber = formatFlightNumber(rawFlightNumber);
  const direction: 'A' | 'D' = flight.arrivalDepartureFlag === 'D' || flight.aviation === 'departure' ? 'D' : 'A';
  const arrivalAirport = String(
    direction === 'A'
      ? flight.destination_iata || (flight.homePort === 'DXB' ? 'DXB' : '')
      : flight.destination_iata || ''
  )
    .trim()
    .toUpperCase();

  const scheduledIso = direction === 'A' ? flight.scheduledOnblockTime : flight.scheduledoffblockTime;
  const operationalDate = getDxbDateKey(scheduledIso);

  const parsed = parseValidatedAirNavFlightNumber(rawFlightNumber, flight.airlineCode_iata);
  if (!parsed) {
    return {
      valid: false,
      matchKey: '',
      rawFlightNumber,
      airlineCode: (flight.airlineCode_iata || '').trim().toUpperCase(),
      airlineIcao: (flight.airlineCode_icao || '').trim().toUpperCase() || undefined,
      flightDigits: '',
      canonicalFlightNumber: '',
      displayFlightNumber,
      operationalDate,
      direction,
      arrivalAirport,
      errorReason: 'Invalid or ambiguous airline/flight number format',
    };
  }

  if (!operationalDate) {
    return {
      valid: false,
      matchKey: '',
      rawFlightNumber,
      airlineCode: parsed.airlineCode,
      airlineIcao: (flight.airlineCode_icao || '').trim().toUpperCase() || undefined,
      flightDigits: parsed.flightDigits,
      suffix: parsed.suffix || undefined,
      canonicalFlightNumber: parsed.canonical,
      displayFlightNumber,
      operationalDate: '',
      direction,
      arrivalAirport,
      errorReason: 'Missing operational date for exact flight matching',
    };
  }

  // Arrivals tracked for DXB OPS must explicitly resolve to DXB/OMDB (never silently map DWC or unknown airport)
  const destIcao = (flight.destination_icao || '').trim().toUpperCase();
  if (direction === 'A') {
    const isDxb = arrivalAirport === 'DXB' || destIcao === 'OMDB';
    if (!isDxb) {
      return {
        valid: false,
        matchKey: '',
        rawFlightNumber,
        airlineCode: parsed.airlineCode,
        airlineIcao: (flight.airlineCode_icao || '').trim().toUpperCase() || undefined,
        flightDigits: parsed.flightDigits,
        suffix: parsed.suffix || undefined,
        canonicalFlightNumber: parsed.canonical,
        displayFlightNumber,
        operationalDate,
        direction,
        arrivalAirport: arrivalAirport || destIcao || 'UNKNOWN',
        errorReason: `Arrival airport (${arrivalAirport || destIcao || 'unknown'}) is not DXB`,
      };
    }
  }

  const normalizedAirport = direction === 'A' ? 'DXB' : arrivalAirport || 'UNKNOWN';
  const matchKey = `${parsed.canonical}|${operationalDate}|${direction}|${normalizedAirport}`;

  return {
    valid: true,
    matchKey,
    rawFlightNumber,
    airlineCode: parsed.airlineCode,
    airlineIcao: (flight.airlineCode_icao || '').trim().toUpperCase() || undefined,
    flightDigits: parsed.flightDigits,
    suffix: parsed.suffix || undefined,
    canonicalFlightNumber: parsed.canonical,
    displayFlightNumber,
    operationalDate,
    direction,
    arrivalAirport: normalizedAirport,
  };
}

/**
 * Strictly validate that a tracker snapshot matches the exact canonical flight identity.
 * Prevents confusing yesterday's flight with today's, EK with FZ, or arrivals with departures.
 */
export function doesTrackerMatchIdentity(
  identity: AirNavCanonicalIdentity,
  tracker: AirNavTrackerSnapshot | null | undefined
): boolean {
  if (!identity.valid || !tracker) return false;
  const trackerParsed = parseValidatedAirNavFlightNumber(tracker.flightNumber);
  if (!trackerParsed) return false;

  if (trackerParsed.canonical !== identity.canonicalFlightNumber) return false;
  if (tracker.operationalDate !== identity.operationalDate) return false;
  if (tracker.direction !== identity.direction) return false;
  if ((tracker.arrivalAirport || '').trim().toUpperCase() !== identity.arrivalAirport.toUpperCase()) return false;

  return true;
}

/**
 * Determine the exact operational arrival phase from authoritative AODB fields,
 * separating touchdown (LANDED) from on-block arrival at stand (ARRIVED_AT_STAND).
 */
export function extractAodbArrivalPhase(flight: DxbRawFlight): AodbArrivalPhase {
  const status = (flight.flightStatus || '').trim().toLowerCase();
  const remarks = (flight.flightRemarksCode || '').trim().toUpperCase();

  if (status.includes('cancelled') || status.includes('canceled') || remarks === 'CNL') {
    return 'CANCELLED';
  }
  if (flight.actualOnBlockTime || status.includes('arrived') || remarks === 'ARR') {
    return 'ARRIVED_AT_STAND';
  }
  if (flight.actualLandingTime || status.includes('landed') || remarks === 'LND') {
    return 'LANDED';
  }
  if (status.includes('delayed') || status.includes('delay') || status.startsWith('d +') || remarks === 'DLU') {
    return 'DELAYED';
  }
  if (status.includes('early')) {
    return 'EARLY';
  }
  if (status.includes('estimated') || remarks === 'EST') {
    return 'ESTIMATED';
  }
  if (status.includes('scheduled') || remarks === 'SCH') {
    return 'SCHEDULED';
  }
  return 'UNKNOWN';
}

/**
 * Determine the exact operational departure phase from authoritative AODB fields,
 * separating pushback/off-block (ATD) and takeoff (ATOT) from pre-departure states.
 */
export function extractAodbDeparturePhase(flight: DxbRawFlight): AodbDeparturePhase {
  const status = (flight.flightStatus || '').trim().toLowerCase();
  const remarks = (flight.flightRemarksCode || '').trim().toUpperCase();

  if (status.includes('cancelled') || status.includes('canceled') || remarks === 'CNL') {
    return 'CANCELLED';
  }
  if (
    flight.actualTakeOffTime ||
    flight.actualOffBlockTime ||
    status.includes('departed') ||
    status.includes('airborne') ||
    remarks === 'DEP' ||
    remarks === 'AIR'
  ) {
    return 'DEPARTED';
  }
  if (status.includes('gate closed') || remarks === 'GCL' || remarks === 'CLG') {
    return 'GATE_CLOSED';
  }
  if (status.includes('final call') || remarks === 'FCL') {
    return 'FINAL_CALL';
  }
  if (status.includes('boarding') || remarks === 'BRD') {
    return 'BOARDING';
  }
  if (status.includes('delayed') || status.includes('delay') || status.startsWith('d +') || remarks === 'DLU') {
    return 'DELAYED';
  }
  if (status.includes('scheduled') || status.includes('open') || status.includes('go to gate') || remarks === 'SCH') {
    return 'SCHEDULED';
  }
  return 'UNKNOWN';
}

export function formatTrackerPhaseLabel(phase?: AirNavFlightPhase | null): string {
  switch (phase) {
    case 'AIRBORNE':
      return 'Airborne';
    case 'APPROACHING_DXB':
      return 'Approaching DXB';
    case 'DESCENDING':
      return 'Descending';
    case 'ON_FINAL':
      return 'On Final Approach';
    case 'LANDED':
      return 'Landed';
    case 'TAXIING':
      return 'Taxiing to Stand';
    case 'ARRIVED_AT_STAND':
      return 'Arrived at Stand';
    case 'BOARDING':
      return 'At Gate / Boarding';
    case 'PUSHBACK_TAXI':
      return 'Pushback / Taxiing';
    case 'DEPARTED':
      return 'Departed / Takeoff';
    case 'CLIMBING':
      return 'Climbing';
    case 'EN_ROUTE':
      return 'En Route';
    case 'CANCELLED':
      return 'Cancelled';
    case 'UNKNOWN':
    default:
      return 'Unavailable';
  }
}

export function formatVerificationOutcomeLabel(outcome: VerificationOutcome): string {
  switch (outcome) {
    case 'STATUS_MATCHED':
      return 'STATUS MATCHED';
    case 'STATUS_DIFFERENCE_DETECTED':
      return 'STATUS DIFFERENCE DETECTED';
    case 'TRACKER_DATA_STALE':
      return 'TRACKER DATA STALE';
    case 'TRACKING_UNAVAILABLE':
      return 'TRACKING UNAVAILABLE';
    case 'MANUAL_VERIFICATION_REQUIRED':
      return 'MANUAL VERIFICATION REQUIRED';
    case 'TRACKING_FLIGHT_NOT_VERIFIED':
      return 'TRACKING FLIGHT NOT VERIFIED';
  }
}

function parseTimestampMs(raw?: string): number | null {
  if (!raw) return null;
  const parsed = parseDxbFlightDateTime(raw);
  if (parsed && !Number.isNaN(parsed.getTime())) {
    return parsed.getTime();
  }
  const fallback = Date.parse(raw);
  return Number.isNaN(fallback) ? null : fallback;
}

export function formatGstClockAndDate(raw?: string): string {
  if (!raw) return '—';
  const time = formatDxbTime(raw);
  if (!time || time === '—') return '—';
  const dateKey = getDxbDateKey(raw);
  return dateKey ? `${time} GST (${dateKey})` : `${time} GST`;
}

function isAirborneTrackerPhase(phase: AirNavFlightPhase): boolean {
  return (
    phase === 'AIRBORNE' ||
    phase === 'APPROACHING_DXB' ||
    phase === 'DESCENDING' ||
    phase === 'ON_FINAL' ||
    phase === 'CLIMBING' ||
    phase === 'EN_ROUTE'
  );
}

function isDepartureAirborneTrackerPhase(phase: AirNavFlightPhase): boolean {
  return (
    phase === 'DEPARTED' ||
    phase === 'CLIMBING' ||
    phase === 'EN_ROUTE' ||
    phase === 'AIRBORNE' ||
    phase === 'DESCENDING' ||
    phase === 'ON_FINAL' ||
    phase === 'APPROACHING_DXB' ||
    phase === 'LANDED' ||
    phase === 'ARRIVED_AT_STAND'
  );
}

function isGroundedTrackerPhase(phase: AirNavFlightPhase): boolean {
  return phase === 'LANDED' || phase === 'TAXIING' || phase === 'ARRIVED_AT_STAND';
}

export interface EvaluateVerificationOptions {
  authorizedApiAvailable?: boolean;
  trackerStaleSeconds?: number;
  aodbStaleSeconds?: number;
}

/**
 * Compare authoritative DXB OPS AODB arrival status against an independent tracker snapshot.
 * Enforces:
 * - No false STATUS_MATCHED unless both sources are fresh & comparable.
 * - Never treats unavailable or stale tracker data as a discrepancy alert.
 * - Separates touchdown (LANDED) from on-block arrival (ARRIVED_AT_STAND).
 * - Never overrides authorized AODB status.
 */
export function evaluateArrivalVerification(
  flight: DxbRawFlight,
  trackerSnapshot: AirNavTrackerSnapshot | null | undefined,
  nowMs: number = Date.now(),
  options: EvaluateVerificationOptions = {}
): ArrivalVerificationResult {
  const identity = buildAirNavCanonicalIdentity(flight);
  const trackingUrl = identity.valid ? buildAirNavTrackingUrl(identity) : null;

  const clock = getInboundArrivalClockBreakdown(flight);
  const countdown = getFlightCountdown(flight, nowMs);
  const aodbPhase = extractAodbArrivalPhase(flight);
  const aodbStatusLabel = formatFlightStatusDisplay(flight);
  const aodbLastUpdated = flight.lastUpdated;
  const aodbLastUpdatedDisplay = formatGstClockAndDate(aodbLastUpdated);
  const trackerStaleMs = (options.trackerStaleSeconds ?? DEFAULT_TRACKER_STALE_SECONDS) * 1000;
  const aodbStaleMs = (options.aodbStaleSeconds ?? DEFAULT_AODB_STALE_SECONDS) * 1000;

  const ataLandingDisplay = toClockOrPlaceholder(
    flight.actualLandingTime ? formatDxbTime(flight.actualLandingTime) : ''
  );
  const ataOnBlockDisplay = toClockOrPlaceholder(
    flight.actualOnBlockTime ? formatDxbTime(flight.actualOnBlockTime) : ''
  );

  const isDeparture = identity.direction === 'D';
  const aodbDeparturePhase = isDeparture ? extractAodbDeparturePhase(flight) : undefined;
  const stdDisplay = toClockOrPlaceholder(
    flight.scheduledoffblockTime ? formatDxbTime(flight.scheduledoffblockTime) : ''
  );
  const etdDisplay = toClockOrPlaceholder(
    flight.estimatedOffBlockTime ? formatDxbTime(flight.estimatedOffBlockTime) : ''
  );
  const atdOffBlockDisplay = toClockOrPlaceholder(
    flight.actualOffBlockTime ? formatDxbTime(flight.actualOffBlockTime) : ''
  );
  const atotDisplay = toClockOrPlaceholder(
    flight.actualTakeOffTime ? formatDxbTime(flight.actualTakeOffTime) : ''
  );

  const baseResult = (
    outcome: VerificationOutcome,
    outcomeDetail: string,
    extra: Partial<Pick<ArrivalVerificationResult, 'tracker' | 'isDiscrepancy' | 'isNormalLandingProgression' | 'alert'>> = {}
  ): ArrivalVerificationResult => {
    const tracker = extra.tracker ?? null;
    const trackerEtaDisplay = toClockOrPlaceholder(
      tracker?.estimatedArrivalTime ? formatDxbTime(tracker.estimatedArrivalTime) : ''
    );
    const trackerAtaLandingDisplay = toClockOrPlaceholder(
      tracker?.actualLandingTime ? formatDxbTime(tracker.actualLandingTime) : ''
    );
    const trackerAtaOnBlockDisplay = toClockOrPlaceholder(
      tracker?.actualOnBlockTime ? formatDxbTime(tracker.actualOnBlockTime) : ''
    );
    const trackerEtdDisplay = toClockOrPlaceholder(
      tracker?.estimatedDepartureTime ? formatDxbTime(tracker.estimatedDepartureTime) : ''
    );
    const trackerAtdOffBlockDisplay = toClockOrPlaceholder(
      tracker?.actualOffBlockTime ? formatDxbTime(tracker.actualOffBlockTime) : ''
    );
    const trackerAtotDisplay = toClockOrPlaceholder(
      tracker?.actualTakeOffTime ? formatDxbTime(tracker.actualTakeOffTime) : ''
    );
    return {
      identity,
      trackingUrl,
      aodbPhase,
      aodbDeparturePhase,
      aodbStatusLabel,
      aodbLastUpdated,
      aodbLastUpdatedDisplay,
      staDisplay: clock.sta,
      etaDisplay: clock.eta,
      ataDisplay: clock.ata,
      ataLandingDisplay,
      ataOnBlockDisplay,
      stdDisplay,
      etdDisplay,
      atdOffBlockDisplay,
      atotDisplay,
      trackerEtaDisplay,
      trackerAtaLandingDisplay,
      trackerAtaOnBlockDisplay,
      trackerEtdDisplay,
      trackerAtdOffBlockDisplay,
      trackerAtotDisplay,
      countdownLabel: countdown.rawLabel,
      tracker,
      trackerLastUpdatedDisplay: tracker ? formatGstClockAndDate(tracker.lastUpdatedAt) : '—',
      trackerPhaseLabel: tracker ? formatTrackerPhaseLabel(tracker.phase) : 'Unavailable',
      outcome,
      outcomeLabel: formatVerificationOutcomeLabel(outcome),
      outcomeDetail,
      isDiscrepancy: extra.isDiscrepancy ?? false,
      isNormalLandingProgression: extra.isNormalLandingProgression ?? false,
      alert: extra.alert ?? null,
    };
  };

  if (!identity.valid) {
    return baseResult(
      'TRACKING_FLIGHT_NOT_VERIFIED',
      identity.errorReason || 'Flight identity could not be safely verified for AirNav Radar.'
    );
  }

  if (isDeparture) {
    if (!trackerSnapshot) {
      if (options.authorizedApiAvailable) {
        return baseResult(
          'TRACKING_UNAVAILABLE',
          'Authorized AirNav Radar feed returned no live record for this departure.'
        );
      }
      return baseResult(
        'MANUAL_VERIFICATION_REQUIRED',
        'No authorized AirNav Radar API feed is configured. Open AirNav Radar to verify departure movement manually.'
      );
    }

    if (!doesTrackerMatchIdentity(identity, trackerSnapshot)) {
      return baseResult(
        'TRACKING_FLIGHT_NOT_VERIFIED',
        'Tracker record did not match exact airline, flight number, date, direction, and destination airport.'
      );
    }

    const depTrackerUpdatedMs = parseTimestampMs(trackerSnapshot.lastUpdatedAt);
    if (depTrackerUpdatedMs === null || nowMs - depTrackerUpdatedMs > trackerStaleMs) {
      return baseResult(
        'TRACKER_DATA_STALE',
        'AirNav Radar update is stale. No automated discrepancy alert generated.',
        { tracker: trackerSnapshot }
      );
    }

    const depAodbUpdatedMs = parseTimestampMs(aodbLastUpdated);
    const isDepAodbFresh = depAodbUpdatedMs !== null && nowMs - depAodbUpdatedMs <= aodbStaleMs;

    if (trackerSnapshot.phase === 'UNKNOWN') {
      return baseResult(
        'TRACKING_UNAVAILABLE',
        'AirNav Radar could not determine current aircraft movement phase.',
        { tracker: trackerSnapshot }
      );
    }

    if (trackerSnapshot.phase === 'CANCELLED' && aodbDeparturePhase === 'CANCELLED') {
      return baseResult(
        isDepAodbFresh ? 'STATUS_MATCHED' : 'MANUAL_VERIFICATION_REQUIRED',
        'Both sources report departure cancelled.',
        { tracker: trackerSnapshot }
      );
    }

    // Departure Case 1: Tracker confirms airborne/departed while AODB is still pre-departure
    if (
      isDepartureAirborneTrackerPhase(trackerSnapshot.phase) &&
      aodbDeparturePhase !== 'DEPARTED' &&
      aodbDeparturePhase !== 'CANCELLED'
    ) {
      const headline =
        trackerSnapshot.phase === 'LANDED' || trackerSnapshot.phase === 'ARRIVED_AT_STAND'
          ? 'TRACKER REPORTS ARRIVED'
          : 'TRACKER REPORTS DEPARTED';
      const alert: ArrivalDiscrepancyAlert = {
        id: `airnav-diff-${identity.matchKey}`,
        matchKey: identity.matchKey,
        flightNumber: identity.displayFlightNumber,
        headline,
        subtext: 'AODB STATUS PENDING CONFIRMATION',
        dxbStatusLabel: countdown.isCompleted ? aodbStatusLabel : `${aodbStatusLabel} · ${countdown.rawLabel}`,
        trackerStatusLabel: formatTrackerPhaseLabel(trackerSnapshot.phase).toUpperCase(),
        dxbLastUpdated: aodbLastUpdated,
        trackerLastUpdated: trackerSnapshot.lastUpdatedAt,
        trackingUrl,
      };
      return baseResult(
        'STATUS_DIFFERENCE_DETECTED',
        `${headline}. ${alert.subtext}. Authoritative AODB status is preserved unchanged.`,
        {
          tracker: trackerSnapshot,
          isDiscrepancy: true,
          alert,
        }
      );
    }

    // Departure Case 2: AODB confirms DEPARTED
    if (aodbDeparturePhase === 'DEPARTED') {
      if (isDepartureAirborneTrackerPhase(trackerSnapshot.phase)) {
        return baseResult(
          isDepAodbFresh ? 'STATUS_MATCHED' : 'MANUAL_VERIFICATION_REQUIRED',
          isDepAodbFresh
            ? `Both sources confirm departure is ${formatTrackerPhaseLabel(trackerSnapshot.phase).toLowerCase()}.`
            : 'AODB confirms departure, but AODB update timestamp is stale or unavailable.',
          { tracker: trackerSnapshot }
        );
      }
      if (trackerSnapshot.phase === 'PUSHBACK_TAXI') {
        return baseResult(
          isDepAodbFresh ? 'STATUS_MATCHED' : 'MANUAL_VERIFICATION_REQUIRED',
          'AODB confirms off-block departure; tracker shows pushback/taxi progression.',
          {
            tracker: trackerSnapshot,
            isNormalLandingProgression: true,
          }
        );
      }
      return baseResult(
        'STATUS_DIFFERENCE_DETECTED',
        'AODB confirms departed while tracker still reports pre-departure. Verify flight match.',
        {
          tracker: trackerSnapshot,
          isDiscrepancy: true,
          alert: {
            id: `airnav-diff-${identity.matchKey}`,
            matchKey: identity.matchKey,
            flightNumber: identity.displayFlightNumber,
            headline: 'AODB REPORTS DEPARTED',
            subtext: 'TRACKER REPORTS PRE-DEPARTURE',
            dxbStatusLabel: aodbStatusLabel,
            trackerStatusLabel: formatTrackerPhaseLabel(trackerSnapshot.phase).toUpperCase(),
            dxbLastUpdated: aodbLastUpdated,
            trackerLastUpdated: trackerSnapshot.lastUpdatedAt,
            trackingUrl,
          },
        }
      );
    }

    // Departure Case 3: Both pre-departure (boarding / pushback / taxi)
    if (trackerSnapshot.phase === 'BOARDING' || trackerSnapshot.phase === 'PUSHBACK_TAXI') {
      return baseResult(
        isDepAodbFresh ? 'STATUS_MATCHED' : 'MANUAL_VERIFICATION_REQUIRED',
        isDepAodbFresh
          ? `Both sources align: aircraft is ${formatTrackerPhaseLabel(trackerSnapshot.phase).toLowerCase()}.`
          : 'Tracker is fresh, but AODB update timestamp is unavailable or stale.',
        { tracker: trackerSnapshot }
      );
    }

    return baseResult(
      'MANUAL_VERIFICATION_REQUIRED',
      'Unable to establish a comparable departure status match. Verify manually via AirNav Radar.',
      { tracker: trackerSnapshot }
    );
  }

  if (!trackerSnapshot) {
    if (options.authorizedApiAvailable) {
      return baseResult(
        'TRACKING_UNAVAILABLE',
        'Authorized AirNav Radar feed returned no live record for this flight.'
      );
    }
    return baseResult(
      'MANUAL_VERIFICATION_REQUIRED',
      'No authorized AirNav Radar API feed is configured. Open AirNav Radar to verify aircraft position manually.'
    );
  }

  if (!doesTrackerMatchIdentity(identity, trackerSnapshot)) {
    return baseResult(
      'TRACKING_FLIGHT_NOT_VERIFIED',
      'Tracker record did not match exact airline, flight number, date, direction, and DXB arrival airport.'
    );
  }

  const trackerUpdatedMs = parseTimestampMs(trackerSnapshot.lastUpdatedAt);
  if (trackerUpdatedMs === null || nowMs - trackerUpdatedMs > trackerStaleMs) {
    return baseResult(
      'TRACKER_DATA_STALE',
      'AirNav Radar update is stale. No automated discrepancy alert generated.',
      { tracker: trackerSnapshot }
    );
  }

  const aodbUpdatedMs = parseTimestampMs(aodbLastUpdated);
  const isAodbFresh = aodbUpdatedMs !== null && nowMs - aodbUpdatedMs <= aodbStaleMs;

  if (trackerSnapshot.phase === 'UNKNOWN') {
    return baseResult(
      'TRACKING_UNAVAILABLE',
      'AirNav Radar could not determine current aircraft movement phase.',
      { tracker: trackerSnapshot }
    );
  }

  // Case 1: Authoritative AODB already confirms ARRIVED AT STAND — takes precedence, clears warnings
  if (aodbPhase === 'ARRIVED_AT_STAND') {
    const isProgression = trackerSnapshot.phase === 'LANDED' || trackerSnapshot.phase === 'TAXIING';
    if (trackerSnapshot.phase === 'ARRIVED_AT_STAND' || isProgression) {
      return baseResult(
        isAodbFresh ? 'STATUS_MATCHED' : 'MANUAL_VERIFICATION_REQUIRED',
        isProgression
          ? 'Authoritative AODB confirms arrival at stand; tracker shows touchdown/taxi progression.'
          : isAodbFresh
          ? 'Both sources confirm arrival at stand.'
          : 'AODB confirms arrival at stand, but AODB update timestamp is stale or unavailable.',
        {
          tracker: trackerSnapshot,
          isNormalLandingProgression: isProgression,
        }
      );
    }
    return baseResult(
      'MANUAL_VERIFICATION_REQUIRED',
      'Authoritative AODB confirms arrival at stand (countdown stopped and warning cleared), while tracker still shows airborne.',
      { tracker: trackerSnapshot }
    );
  }

  // Case 2: Tracker confirms LANDED / TAXIING / ARRIVED_AT_STAND while AODB has not confirmed landing
  if (isGroundedTrackerPhase(trackerSnapshot.phase) && aodbPhase !== 'LANDED' && aodbPhase !== 'CANCELLED') {
    const trackerLabel =
      trackerSnapshot.phase === 'ARRIVED_AT_STAND'
        ? 'TRACKER REPORTS ARRIVED AT STAND'
        : trackerSnapshot.phase === 'TAXIING'
        ? 'TRACKER REPORTS TAXIING (LANDED)'
        : 'TRACKER REPORTS LANDED';
    const alert: ArrivalDiscrepancyAlert = {
      id: `airnav-diff-${identity.matchKey}`,
      matchKey: identity.matchKey,
      flightNumber: identity.displayFlightNumber,
      headline: trackerLabel,
      subtext: 'AODB STATUS PENDING CONFIRMATION',
      dxbStatusLabel: countdown.isCompleted ? aodbStatusLabel : `${aodbStatusLabel} · ${countdown.rawLabel}`,
      trackerStatusLabel: formatTrackerPhaseLabel(trackerSnapshot.phase).toUpperCase(),
      dxbLastUpdated: aodbLastUpdated,
      trackerLastUpdated: trackerSnapshot.lastUpdatedAt,
      trackingUrl,
    };

    return baseResult(
      'STATUS_DIFFERENCE_DETECTED',
      `${trackerLabel}. ${alert.subtext}. Authoritative AODB status is preserved unchanged.`,
      {
        tracker: trackerSnapshot,
        isDiscrepancy: true,
        alert,
      }
    );
  }

  // Case 3: AODB confirms LANDED (touchdown), tracker shows LANDED / TAXIING / ARRIVED_AT_STAND
  if (aodbPhase === 'LANDED') {
    if (isGroundedTrackerPhase(trackerSnapshot.phase)) {
      const isProgression =
        trackerSnapshot.phase === 'TAXIING' || trackerSnapshot.phase === 'ARRIVED_AT_STAND';
      return baseResult(
        isAodbFresh ? 'STATUS_MATCHED' : 'MANUAL_VERIFICATION_REQUIRED',
        isProgression
          ? 'Touchdown confirmed in AODB; tracker shows taxiing/on-block progression (not treated as an error).'
          : isAodbFresh
          ? 'Both sources confirm aircraft has landed.'
          : 'Touchdown confirmed in AODB, but AODB update timestamp is stale or unavailable.',
        {
          tracker: trackerSnapshot,
          isNormalLandingProgression: isProgression,
        }
      );
    }
    return baseResult(
      'STATUS_DIFFERENCE_DETECTED',
      'AODB confirms landed while tracker reports airborne. Manual verification recommended.',
      {
        tracker: trackerSnapshot,
        isDiscrepancy: true,
        alert: {
          id: `airnav-diff-${identity.matchKey}`,
          matchKey: identity.matchKey,
          flightNumber: identity.displayFlightNumber,
          headline: 'AODB REPORTS LANDED',
          subtext: 'TRACKER REPORTS AIRBORNE — VERIFY FLIGHT MATCH',
          dxbStatusLabel: aodbStatusLabel,
          trackerStatusLabel: formatTrackerPhaseLabel(trackerSnapshot.phase).toUpperCase(),
          dxbLastUpdated: aodbLastUpdated,
          trackerLastUpdated: trackerSnapshot.lastUpdatedAt,
          trackingUrl,
        },
      }
    );
  }

  // Case 4: Both indicate airborne / pre-arrival
  if (isAirborneTrackerPhase(trackerSnapshot.phase)) {
    if (!isAodbFresh) {
      return baseResult(
        'MANUAL_VERIFICATION_REQUIRED',
        'Tracker is fresh and reports airborne, but AODB update timestamp is unavailable or stale.',
        { tracker: trackerSnapshot }
      );
    }
    return baseResult(
      'STATUS_MATCHED',
      `Both sources align: aircraft is ${formatTrackerPhaseLabel(trackerSnapshot.phase).toLowerCase()}.`,
      { tracker: trackerSnapshot }
    );
  }

  if (trackerSnapshot.phase === 'CANCELLED' && aodbPhase === 'CANCELLED') {
    return baseResult(
      isAodbFresh ? 'STATUS_MATCHED' : 'MANUAL_VERIFICATION_REQUIRED',
      'Both sources report flight cancelled.',
      { tracker: trackerSnapshot }
    );
  }

  return baseResult(
    'MANUAL_VERIFICATION_REQUIRED',
    'Unable to establish a comparable status match. Verify manually via AirNav Radar.',
    { tracker: trackerSnapshot }
  );
}

/**
 * Derive a direct, non-destructive ETA/ATA timing link between an AODB flight and its
 * matched AirNav Radar verification snapshot. Never overrides authoritative AODB values.
 */
export function resolveDirectTrackerEtaAtaLink(verification: ArrivalVerificationResult): {
  aodbSta: string;
  aodbEta: string;
  aodbAta: string;
  aodbAtaType: 'ON_BLOCK' | 'LANDED' | 'NONE';
  trackerEta: string | null;
  trackerAta: string | null;
  trackerAtaPendingAodb: boolean;
  trackerEtaDiffersFromAodb: boolean;
} {
  const isFreshMatchedTracker =
    Boolean(verification.tracker) &&
    verification.outcome !== 'TRACKING_FLIGHT_NOT_VERIFIED' &&
    verification.outcome !== 'TRACKER_DATA_STALE';

  const aodbAtaType: 'ON_BLOCK' | 'LANDED' | 'NONE' =
    verification.ataOnBlockDisplay !== '--:--'
      ? 'ON_BLOCK'
      : verification.ataLandingDisplay !== '--:--'
      ? 'LANDED'
      : 'NONE';

  const trackerEta =
    isFreshMatchedTracker && verification.trackerEtaDisplay !== '--:--'
      ? verification.trackerEtaDisplay
      : null;

  const trackerAtaRaw =
    verification.trackerAtaLandingDisplay !== '--:--'
      ? verification.trackerAtaLandingDisplay
      : verification.trackerAtaOnBlockDisplay !== '--:--'
      ? verification.trackerAtaOnBlockDisplay
      : null;
  const trackerAta = isFreshMatchedTracker ? trackerAtaRaw : null;

  const trackerAtaPendingAodb = Boolean(trackerAta && aodbAtaType === 'NONE');
  const trackerEtaDiffersFromAodb = Boolean(
    trackerEta && verification.etaDisplay !== '--:--' && trackerEta !== verification.etaDisplay
  );

  return {
    aodbSta: verification.staDisplay,
    aodbEta: verification.etaDisplay,
    aodbAta: verification.ataDisplay,
    aodbAtaType,
    trackerEta,
    trackerAta,
    trackerAtaPendingAodb,
    trackerEtaDiffersFromAodb,
  };
}

/**
 * Derive a direct, non-destructive STD/ETD/ATD/ATOT timing link for DXB departures.
 * Keeps off-block (ATD) and takeoff (ATOT) strictly separated and never overrides AODB values.
 */
export function resolveDirectTrackerDepartureTimingLink(verification: ArrivalVerificationResult): {
  aodbStd: string;
  aodbEtd: string;
  aodbAtdOffBlock: string;
  aodbAtot: string;
  aodbDepartureType: 'TAKEOFF' | 'OFF_BLOCK' | 'NONE';
  trackerEtd: string | null;
  trackerAtdOffBlock: string | null;
  trackerAtot: string | null;
  trackerDepartedPendingAodb: boolean;
  trackerEtdDiffersFromAodb: boolean;
} {
  const isFreshMatchedTracker =
    Boolean(verification.tracker) &&
    verification.outcome !== 'TRACKING_FLIGHT_NOT_VERIFIED' &&
    verification.outcome !== 'TRACKER_DATA_STALE';

  const aodbStd = verification.stdDisplay ?? '--:--';
  const aodbEtd = verification.etdDisplay ?? '--:--';
  const aodbAtdOffBlock = verification.atdOffBlockDisplay ?? '--:--';
  const aodbAtot = verification.atotDisplay ?? '--:--';

  const aodbDepartureType: 'TAKEOFF' | 'OFF_BLOCK' | 'NONE' =
    aodbAtot !== '--:--' ? 'TAKEOFF' : aodbAtdOffBlock !== '--:--' ? 'OFF_BLOCK' : 'NONE';

  const trackerEtd =
    isFreshMatchedTracker && verification.trackerEtdDisplay && verification.trackerEtdDisplay !== '--:--'
      ? verification.trackerEtdDisplay
      : null;

  const trackerAtdOffBlock =
    isFreshMatchedTracker &&
    verification.trackerAtdOffBlockDisplay &&
    verification.trackerAtdOffBlockDisplay !== '--:--'
      ? verification.trackerAtdOffBlockDisplay
      : null;

  const trackerAtot =
    isFreshMatchedTracker && verification.trackerAtotDisplay && verification.trackerAtotDisplay !== '--:--'
      ? verification.trackerAtotDisplay
      : null;

  const trackerDepartedPendingAodb = Boolean((trackerAtot || trackerAtdOffBlock) && aodbDepartureType === 'NONE');
  const trackerEtdDiffersFromAodb = Boolean(trackerEtd && aodbEtd !== '--:--' && trackerEtd !== aodbEtd);

  return {
    aodbStd,
    aodbEtd,
    aodbAtdOffBlock,
    aodbAtot,
    aodbDepartureType,
    trackerEtd,
    trackerAtdOffBlock,
    trackerAtot,
    trackerDepartedPendingAodb,
    trackerEtdDiffersFromAodb,
  };
}

export interface EligibleArrivalCandidate {
  flight: DxbRawFlight;
  identity: AirNavCanonicalIdentity;
  sortMinutesFromNow: number;
}

export interface EligibleArrivalSelection {
  eligible: EligibleArrivalCandidate[];
  totalEligibleCount: number;
  skippedCompletedCount: number;
  limitExceeded: boolean;
  skippedDueToLimit: number;
}

const POST_LANDING_GRACE_MS = 15 * 60 * 1000; // Stop tracking landed flights 15m after touchdown
const ACTIVE_ARRIVAL_LOOKAHEAD_MS = 6 * 60 * 60 * 1000; // Track inbound arrivals within next 6h

/**
 * Select active, eligible DXB arrival flights for centralized 60-second AirNav Radar polling.
 * Automatically stops tracking cancelled, arrived-at-stand, and settled landed flights,
 * deduplicates by canonical matchKey, prioritizes imminent/overdue arrivals, and enforces
 * maxFlightsPerCycle to respect API rate limits.
 */
export function selectEligibleArrivalFlights(
  flights: DxbRawFlight[],
  nowMs: number = Date.now(),
  options: { maxFlightsPerCycle?: number } = {}
): EligibleArrivalSelection {
  const maxFlightsPerCycle = Math.max(1, options.maxFlightsPerCycle ?? 60);
  const seenKeys = new Set<string>();
  const candidates: EligibleArrivalCandidate[] = [];
  let skippedCompletedCount = 0;

  for (const flight of flights) {
    if (!flight) continue;
    const identity = buildAirNavCanonicalIdentity(flight);
    if (!identity.valid || identity.direction !== 'A') continue;
    if (seenKeys.has(identity.matchKey)) continue;

    const phase = extractAodbArrivalPhase(flight);
    if (phase === 'CANCELLED' || phase === 'ARRIVED_AT_STAND') {
      skippedCompletedCount += 1;
      continue;
    }

    if (phase === 'LANDED') {
      const landedMs = parseTimestampMs(flight.actualLandingTime);
      if (landedMs !== null && nowMs - landedMs > POST_LANDING_GRACE_MS) {
        skippedCompletedCount += 1;
        continue;
      }
    }

    const etaIso = flight.estimatedOnBlockTime || flight.scheduledOnblockTime;
    const etaMs = parseTimestampMs(etaIso);
    if (etaMs === null) continue;

    // Skip far-future arrivals beyond lookahead window and very old stale records (>3h past without AODB completion)
    if (etaMs - nowMs > ACTIVE_ARRIVAL_LOOKAHEAD_MS) continue;
    if (phase !== 'LANDED' && nowMs - etaMs > 3 * 60 * 60 * 1000) continue;

    seenKeys.add(identity.matchKey);
    const sortMinutesFromNow = (etaMs - nowMs) / 60000;
    candidates.push({ flight, identity, sortMinutesFromNow });
  }

  // Prioritize overdue / imminent arrivals first (smallest absolute distance, overdue slightly ahead)
  candidates.sort((a, b) => {
    const aScore = a.sortMinutesFromNow < 0 ? Math.abs(a.sortMinutesFromNow) - 5 : a.sortMinutesFromNow;
    const bScore = b.sortMinutesFromNow < 0 ? Math.abs(b.sortMinutesFromNow) - 5 : b.sortMinutesFromNow;
    return aScore - bScore;
  });

  const totalEligibleCount = candidates.length;
  const eligible = candidates.slice(0, maxFlightsPerCycle);
  const skippedDueToLimit = Math.max(0, totalEligibleCount - eligible.length);

  return {
    eligible,
    totalEligibleCount,
    skippedCompletedCount,
    limitExceeded: skippedDueToLimit > 0,
    skippedDueToLimit,
  };
}

const POST_DEPARTURE_GRACE_MS = 15 * 60 * 1000; // Stop tracking departed flights 15m after takeoff/off-block
const ACTIVE_DEPARTURE_LOOKAHEAD_MS = 4 * 60 * 60 * 1000; // Track upcoming DXB departures within next 4h

/**
 * Select active, eligible DXB departure flights for centralized 60-second AirNav Radar polling.
 * Automatically stops tracking cancelled and settled departed flights (>15m post-ATOT/ATD).
 */
export function selectEligibleDepartureFlights(
  flights: DxbRawFlight[],
  nowMs: number = Date.now(),
  options: { maxFlightsPerCycle?: number } = {}
): EligibleArrivalSelection {
  const maxFlightsPerCycle = Math.max(1, options.maxFlightsPerCycle ?? 60);
  const seenKeys = new Set<string>();
  const candidates: EligibleArrivalCandidate[] = [];
  let skippedCompletedCount = 0;

  for (const flight of flights) {
    if (!flight) continue;
    const identity = buildAirNavCanonicalIdentity(flight);
    if (!identity.valid || identity.direction !== 'D') continue;
    if (seenKeys.has(identity.matchKey)) continue;

    const phase = extractAodbDeparturePhase(flight);
    if (phase === 'CANCELLED') {
      skippedCompletedCount += 1;
      continue;
    }

    if (phase === 'DEPARTED') {
      const depMs = parseTimestampMs(flight.actualTakeOffTime || flight.actualOffBlockTime);
      if (depMs !== null && nowMs - depMs > POST_DEPARTURE_GRACE_MS) {
        skippedCompletedCount += 1;
        continue;
      }
    }

    const etdIso = flight.estimatedOffBlockTime || flight.scheduledoffblockTime;
    const etdMs = parseTimestampMs(etdIso);
    if (etdMs === null) continue;

    if (etdMs - nowMs > ACTIVE_DEPARTURE_LOOKAHEAD_MS) continue;
    if (phase !== 'DEPARTED' && nowMs - etdMs > 3 * 60 * 60 * 1000) continue;

    seenKeys.add(identity.matchKey);
    const sortMinutesFromNow = (etdMs - nowMs) / 60000;
    candidates.push({ flight, identity, sortMinutesFromNow });
  }

  candidates.sort((a, b) => {
    const aScore = a.sortMinutesFromNow < 0 ? Math.abs(a.sortMinutesFromNow) - 5 : a.sortMinutesFromNow;
    const bScore = b.sortMinutesFromNow < 0 ? Math.abs(b.sortMinutesFromNow) - 5 : b.sortMinutesFromNow;
    return aScore - bScore;
  });

  const totalEligibleCount = candidates.length;
  const eligible = candidates.slice(0, maxFlightsPerCycle);
  const skippedDueToLimit = Math.max(0, totalEligibleCount - eligible.length);

  return {
    eligible,
    totalEligibleCount,
    skippedCompletedCount,
    limitExceeded: skippedDueToLimit > 0,
    skippedDueToLimit,
  };
}

export interface CombinedEligibleSelection extends EligibleArrivalSelection {
  eligibleArrivalsCount: number;
  eligibleDeparturesCount: number;
}

/**
 * Combined active arrival + departure selection for centralized 60-second AirNav Radar polling.
 * Enforces maxFlightsPerCycle across both directions with urgency-based prioritization.
 */
export function selectEligibleFlights(
  flights: DxbRawFlight[],
  nowMs: number = Date.now(),
  options: { maxFlightsPerCycle?: number } = {}
): CombinedEligibleSelection {
  const maxFlightsPerCycle = Math.max(1, options.maxFlightsPerCycle ?? 60);
  const arr = selectEligibleArrivalFlights(flights, nowMs, { maxFlightsPerCycle: Number.MAX_SAFE_INTEGER });
  const dep = selectEligibleDepartureFlights(flights, nowMs, { maxFlightsPerCycle: Number.MAX_SAFE_INTEGER });

  const combined = [...arr.eligible, ...dep.eligible];
  combined.sort((a, b) => {
    const aScore = a.sortMinutesFromNow < 0 ? Math.abs(a.sortMinutesFromNow) - 5 : a.sortMinutesFromNow;
    const bScore = b.sortMinutesFromNow < 0 ? Math.abs(b.sortMinutesFromNow) - 5 : b.sortMinutesFromNow;
    return aScore - bScore;
  });

  const totalEligibleCount = combined.length;
  const eligible = combined.slice(0, maxFlightsPerCycle);
  const skippedDueToLimit = Math.max(0, totalEligibleCount - eligible.length);

  return {
    eligible,
    totalEligibleCount,
    eligibleArrivalsCount: arr.totalEligibleCount,
    eligibleDeparturesCount: dep.totalEligibleCount,
    skippedCompletedCount: arr.skippedCompletedCount + dep.skippedCompletedCount,
    limitExceeded: skippedDueToLimit > 0,
    skippedDueToLimit,
  };
}

const GST_HMS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** Format a real UTC ISO timestamp or epoch ms as HH:mm:ss GST (or "—" when unavailable). */
export function formatGstTimeWithSeconds(raw?: string | number | null): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  const ms = typeof raw === 'number' ? raw : Date.parse(raw);
  if (ms === null || Number.isNaN(ms)) return '—';
  return `${GST_HMS_FORMATTER.format(new Date(ms))} GST`;
}

export interface AirNavSyncDisplayState {
  badgeLabel: string;
  lastUpdatedText: string;
  nextSyncSeconds: number;
  tone: 'synced' | 'syncing' | 'stale' | 'unavailable' | 'manual';
  isDegraded: boolean;
  detailText: string | null;
}

/** Derive honest UI indicator labels and countdown from centralized AirNavSyncState. */
export function computeAirNavSyncDisplayState(
  syncState: AirNavSyncState,
  nowMs: number = Date.now()
): AirNavSyncDisplayState {
  const intervalSec = Math.max(30, syncState.refreshIntervalSeconds || 60);
  const nextSyncMs = syncState.nextSyncAt ? Date.parse(syncState.nextSyncAt) : NaN;
  const nextSyncSeconds = Number.isFinite(nextSyncMs)
    ? Math.max(0, Math.min(intervalSec, Math.ceil((nextSyncMs - nowMs) / 1000)))
    : intervalSec;

  const lastSyncedMs = syncState.lastSyncedAt ? Date.parse(syncState.lastSyncedAt) : NaN;
  const staleThresholdMs = Math.max(120, syncState.staleThresholdSeconds || 600) * 1000;
  const isDataAged = Number.isFinite(lastSyncedMs) && nowMs - lastSyncedMs > staleThresholdMs;

  if (!syncState.authorizedApiAvailable) {
    return {
      badgeLabel: 'LIVE TRACK: MANUAL',
      lastUpdatedText: syncState.lastAttemptedAt ? formatGstTimeWithSeconds(syncState.lastAttemptedAt) : '—',
      nextSyncSeconds,
      tone: 'manual',
      isDegraded: false,
      detailText: syncState.limitationMessage || 'Manual verification mode (no authorized API credentials configured).',
    };
  }

  if (syncState.status === 'SYNCING') {
    return {
      badgeLabel: 'LIVE TRACK: SYNCING',
      lastUpdatedText: syncState.lastSyncedAt ? formatGstTimeWithSeconds(syncState.lastSyncedAt) : '—',
      nextSyncSeconds,
      tone: 'syncing',
      isDegraded: false,
      detailText: null,
    };
  }

  if (syncState.status === 'UNAVAILABLE') {
    return {
      badgeLabel: syncState.trackedFlightsCount > 0 ? 'TRACKER DATA STALE' : 'TRACKER UNAVAILABLE',
      lastUpdatedText: syncState.lastSyncedAt ? formatGstTimeWithSeconds(syncState.lastSyncedAt) : '—',
      nextSyncSeconds,
      tone: syncState.trackedFlightsCount > 0 ? 'stale' : 'unavailable',
      isDegraded: true,
      detailText: syncState.errorMessage || syncState.limitationMessage || 'Unable to synchronize with authorized tracking API.',
    };
  }

  if (syncState.status === 'STALE' || isDataAged) {
    return {
      badgeLabel: 'TRACKER DATA STALE',
      lastUpdatedText: syncState.lastSyncedAt ? formatGstTimeWithSeconds(syncState.lastSyncedAt) : '—',
      nextSyncSeconds,
      tone: 'stale',
      isDegraded: true,
      detailText: syncState.errorMessage || syncState.limitationMessage || 'Last verified tracker snapshot is older than freshness threshold.',
    };
  }

  return {
    badgeLabel: 'LIVE TRACK: SYNCED',
    lastUpdatedText: syncState.lastSyncedAt ? formatGstTimeWithSeconds(syncState.lastSyncedAt) : '—',
    nextSyncSeconds,
    tone: 'synced',
    isDegraded: false,
    detailText: syncState.limitationMessage || null,
  };
}


