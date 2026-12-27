/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AirNavFlightPhase =
  | 'AIRBORNE'
  | 'APPROACHING_DXB'
  | 'DESCENDING'
  | 'ON_FINAL'
  | 'LANDED'
  | 'TAXIING'
  | 'ARRIVED_AT_STAND'
  | 'BOARDING'
  | 'PUSHBACK_TAXI'
  | 'DEPARTED'
  | 'CLIMBING'
  | 'EN_ROUTE'
  | 'CANCELLED'
  | 'UNKNOWN';

export type AodbArrivalPhase =
  | 'SCHEDULED'
  | 'ESTIMATED'
  | 'DELAYED'
  | 'EARLY'
  | 'LANDED'
  | 'ARRIVED_AT_STAND'
  | 'CANCELLED'
  | 'UNKNOWN';

export type AodbDeparturePhase =
  | 'SCHEDULED'
  | 'BOARDING'
  | 'FINAL_CALL'
  | 'GATE_CLOSED'
  | 'DELAYED'
  | 'DEPARTED'
  | 'CANCELLED'
  | 'UNKNOWN';

export type VerificationOutcome =
  | 'STATUS_MATCHED'
  | 'STATUS_DIFFERENCE_DETECTED'
  | 'TRACKER_DATA_STALE'
  | 'TRACKING_UNAVAILABLE'
  | 'MANUAL_VERIFICATION_REQUIRED'
  | 'TRACKING_FLIGHT_NOT_VERIFIED';

export interface AirNavCanonicalIdentity {
  valid: boolean;
  /** Unique match key: `${canonicalFlightNumber}|${operationalDate}|${direction}|${arrivalAirport}` */
  matchKey: string;
  /** Raw flight number from AODB */
  rawFlightNumber: string;
  /** Validated 2-3 character airline IATA code (e.g. EK, FZ) */
  airlineCode: string;
  /** Airline ICAO code when available (e.g. UAE, FDB) */
  airlineIcao?: string;
  /** Normalized numeric part without leading zeros (e.g. 856, 82) */
  flightDigits: string;
  /** Optional single operational suffix letter (excluding DXB trailing Z / standalone A) */
  suffix?: string;
  /** Compact validated AirNav identifier (e.g. EK856, FZ1856, EK82) */
  canonicalFlightNumber: string;
  /** Human-readable display flight number (e.g. EK 856) */
  displayFlightNumber: string;
  /** YYYY-MM-DD in Asia/Dubai (GST) */
  operationalDate: string;
  /** Strict direction flag: A (arrival) or D (departure) */
  direction: 'A' | 'D';
  /** Expected arrival airport IATA (DXB for DXB arrivals) */
  arrivalAirport: string;
  /** Aircraft registration when supplied by an authorized source */
  registration?: string;
  /** Reason verification failed when valid === false */
  errorReason?: string;
}

export interface AirNavTrackerSnapshot {
  /** Authorized provider name (e.g. AirNav Radar On-Demand API) */
  source: string;
  /** Canonical flight number returned by provider */
  flightNumber: string;
  /** Operational date YYYY-MM-DD in Asia/Dubai matching the flight */
  operationalDate: string;
  /** Arrival airport IATA reported by provider (destination airport for departures) */
  arrivalAirport: string;
  /** Origin airport IATA reported by provider (DXB for departures) */
  originAirport?: string;
  /** Direction reported by provider */
  direction: 'A' | 'D';
  /** Aircraft registration (e.g. A6-EUZ) when provided */
  registration?: string;
  /** Current verified flight phase */
  phase: AirNavFlightPhase;
  /** Raw provider status label */
  rawStatus?: string;
  /** Coordinates (only populated from authorized telemetry feed) */
  latitude?: number;
  longitude?: number;
  /** Altitude in feet */
  altitudeFt?: number;
  /** Ground speed in knots */
  groundSpeedKt?: number;
  /** Vertical speed in feet per minute */
  verticalSpeedFpm?: number;
  /** Estimated departure ISO timestamp (if provided) */
  estimatedDepartureTime?: string;
  /** Actual off-block / pushback ISO timestamp (if provided) */
  actualOffBlockTime?: string;
  /** Actual takeoff / wheels-up ISO timestamp (if provided) */
  actualTakeOffTime?: string;
  /** Estimated arrival ISO timestamp (if provided) */
  estimatedArrivalTime?: string;
  /** Actual touchdown/landing ISO timestamp (if provided) */
  actualLandingTime?: string;
  /** Actual on-block/gate arrival ISO timestamp (if provided) */
  actualOnBlockTime?: string;
  /** ISO timestamp or epoch ms of the tracker's last update */
  lastUpdatedAt: string;
}

export type AirNavSyncStatus = 'SYNCED' | 'SYNCING' | 'UNAVAILABLE' | 'STALE' | 'MANUAL';

export interface AirNavSyncState {
  status: AirNavSyncStatus;
  authorizedApiAvailable: boolean;
  lastSyncedAt: string | null;
  lastAttemptedAt: string | null;
  nextSyncAt: string | null;
  refreshIntervalSeconds: number;
  staleThresholdSeconds: number;
  syncCycle: number;
  eligibleFlightsCount: number;
  eligibleArrivalsCount?: number;
  eligibleDeparturesCount?: number;
  trackedFlightsCount: number;
  maxFlightsPerCycle: number;
  rateLimited: boolean;
  errorMessage: string | null;
  limitationMessage: string | null;
}

export interface AirNavApiStatus {
  authorizedApiAvailable: boolean;
  provider: string;
  mode: 'authorized_api' | 'manual';
  embeddingAllowed: false;
  embeddingReason: string;
  refreshIntervalSeconds: number;
  staleThresholdSeconds: number;
  checkedAt: string;
  syncState?: AirNavSyncState;
  snapshots?: Record<string, AirNavTrackerSnapshot>;
}

export interface AirNavVerificationApiResponse {
  success: boolean;
  mode: 'authorized_api' | 'manual';
  authorizedApiAvailable: boolean;
  matchKey: string;
  canonicalFlightNumber?: string;
  tracker: AirNavTrackerSnapshot | null;
  outcome: VerificationOutcome;
  message: string;
  checkedAt: string;
}

export interface ArrivalDiscrepancyAlert {
  id: string;
  matchKey: string;
  flightNumber: string;
  headline: string;
  subtext: string;
  dxbStatusLabel: string;
  trackerStatusLabel: string;
  dxbLastUpdated?: string;
  trackerLastUpdated?: string;
  trackingUrl: string | null;
}

export interface ArrivalVerificationResult {
  identity: AirNavCanonicalIdentity;
  trackingUrl: string | null;
  aodbPhase: AodbArrivalPhase;
  aodbDeparturePhase?: AodbDeparturePhase;
  aodbStatusLabel: string;
  aodbLastUpdated?: string;
  aodbLastUpdatedDisplay: string;
  staDisplay: string;
  etaDisplay: string;
  ataDisplay: string;
  ataLandingDisplay: string;
  ataOnBlockDisplay: string;
  stdDisplay?: string;
  etdDisplay?: string;
  atdOffBlockDisplay?: string;
  atotDisplay?: string;
  trackerEtaDisplay: string;
  trackerAtaLandingDisplay: string;
  trackerAtaOnBlockDisplay: string;
  trackerEtdDisplay?: string;
  trackerAtdOffBlockDisplay?: string;
  trackerAtotDisplay?: string;
  countdownLabel: string;
  tracker: AirNavTrackerSnapshot | null;
  trackerLastUpdatedDisplay: string;
  trackerPhaseLabel: string;
  outcome: VerificationOutcome;
  outcomeLabel: string;
  outcomeDetail: string;
  isDiscrepancy: boolean;
  /** True when touchdown vs on-block progression accounts for minor difference */
  isNormalLandingProgression: boolean;
  alert: ArrivalDiscrepancyAlert | null;
}
