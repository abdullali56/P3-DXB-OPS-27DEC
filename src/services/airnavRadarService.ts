/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AirNavApiStatus,
  AirNavFlightPhase,
  AirNavSyncState,
  AirNavTrackerSnapshot,
  AirNavVerificationApiResponse,
} from '../types/airnavVerification';
import { DxbRawFlight } from '../types/flight';
import { parseValidatedAirNavFlightNumber, selectEligibleArrivalFlights, selectEligibleFlights } from '../utils/airnavRadar';

const DEFAULT_REFRESH_INTERVAL_SECONDS = 60;
const DEFAULT_STALE_THRESHOLD_SECONDS = 600;
const DEFAULT_MAX_FLIGHTS_PER_CYCLE = 60;
const EMBEDDING_BLOCKED_REASON =
  'AirNav Radar sets X-Frame-Options: SAMEORIGIN and Cloudflare protection, blocking cross-origin iframe embedding.';

interface CacheEntry {
  snapshot: AirNavTrackerSnapshot | null;
  fetchedAt: number;
}

function mapProviderStatusToPhase(
  rawStatus: string,
  payload: Record<string, any>,
  direction: 'A' | 'D' = 'A'
): AirNavFlightPhase {
  const s = (rawStatus || '').trim().toLowerCase();
  if (s.includes('cancel')) return 'CANCELLED';

  if (direction === 'D') {
    if (s.includes('arrived') || s.includes('at gate') || s.includes('on block')) return 'ARRIVED_AT_STAND';
    if (s.includes('landed') || s.includes('touchdown')) return 'LANDED';
    if (s.includes('climb')) return 'CLIMBING';
    if (s.includes('en route') || s.includes('enroute')) return 'EN_ROUTE';
    if (payload.actualTakeOffTime || s.includes('departed') || s.includes('takeoff') || s.includes('took off') || s.includes('airborne') || s.includes('in flight')) {
      return 'DEPARTED';
    }
    if (payload.actualOffBlockTime || s.includes('pushback') || s.includes('push back') || s.includes('taxi')) {
      return 'PUSHBACK_TAXI';
    }
    if (s.includes('board') || s.includes('gate closed') || s.includes('final call')) {
      return 'BOARDING';
    }
    const depAlt = Number(payload.altitude ?? payload.altitudeFt);
    const depVs = Number(payload.verticalSpeed ?? payload.verticalSpeedFpm);
    const depSpeed = Number(payload.groundSpeed ?? payload.groundSpeedKt);
    if (Number.isFinite(depAlt) && depAlt > 500) {
      if (Number.isFinite(depVs) && depVs > 300) return 'CLIMBING';
      return 'EN_ROUTE';
    }
    if (Number.isFinite(depSpeed) && depSpeed > 5 && depSpeed < 60 && Number.isFinite(depAlt) && depAlt <= 200) {
      return 'PUSHBACK_TAXI';
    }
    return 'UNKNOWN';
  }

  if (payload.actualOnBlockTime || s.includes('on block') || s.includes('at gate') || s.includes('arrived')) {
    return 'ARRIVED_AT_STAND';
  }
  if (s.includes('taxi')) return 'TAXIING';
  if (payload.actualLandingTime || s.includes('landed') || s.includes('touchdown')) {
    return 'LANDED';
  }
  if (s.includes('final')) return 'ON_FINAL';
  if (s.includes('descend')) return 'DESCENDING';
  if (s.includes('approach')) return 'APPROACHING_DXB';
  if (s.includes('airborne') || s.includes('en route') || s.includes('enroute') || s.includes('in flight')) {
    return 'AIRBORNE';
  }
  const alt = Number(payload.altitude ?? payload.altitudeFt);
  const speed = Number(payload.groundSpeed ?? payload.groundSpeedKt);
  if (Number.isFinite(alt) && alt > 500) {
    if (alt <= 3000) return 'ON_FINAL';
    if (Number.isFinite(payload.verticalSpeed) && Number(payload.verticalSpeed) < -300) return 'DESCENDING';
    return 'AIRBORNE';
  }
  if (Number.isFinite(speed) && speed > 5 && speed < 60 && Number.isFinite(alt) && alt <= 200) {
    return 'TAXIING';
  }
  return 'UNKNOWN';
}

export class AirNavRadarService {
  private cache = new Map<string, CacheEntry>();
  private inFlight = new Map<string, Promise<AirNavVerificationApiResponse>>();
  private syncInFlight = false;
  private apiDisabledUntil = 0;
  private static readonly API_COOLDOWN_MS = 5 * 60 * 1000;
  private syncState: AirNavSyncState = {
    status: 'MANUAL',
    authorizedApiAvailable: false,
    lastSyncedAt: null,
    lastAttemptedAt: null,
    nextSyncAt: null,
    refreshIntervalSeconds: DEFAULT_REFRESH_INTERVAL_SECONDS,
    staleThresholdSeconds: DEFAULT_STALE_THRESHOLD_SECONDS,
    syncCycle: 0,
    eligibleFlightsCount: 0,
    trackedFlightsCount: 0,
    maxFlightsPerCycle: DEFAULT_MAX_FLIGHTS_PER_CYCLE,
    rateLimited: false,
    errorMessage: null,
    limitationMessage: null,
  };

  public getConfig() {
    const apiKey = String(process.env.AIRNAV_API_KEY || process.env.RADARBOX_API_KEY || '').trim();
    const baseUrl = String(process.env.AIRNAV_API_BASE_URL || '').trim().replace(/\/+$/, '');
    const manuallyDisabled = Date.now() < this.apiDisabledUntil;
    const refreshIntervalSeconds = Math.max(
      30,
      Number(process.env.AIRNAV_REFRESH_INTERVAL_SECONDS) || DEFAULT_REFRESH_INTERVAL_SECONDS
    );
    const staleThresholdSeconds = Math.max(
      120,
      Number(process.env.AIRNAV_STALE_SECONDS) || DEFAULT_STALE_THRESHOLD_SECONDS
    );
    const maxFlightsPerCycle = Math.max(
      1,
      Math.min(200, Number(process.env.AIRNAV_MAX_FLIGHTS_PER_CYCLE) || DEFAULT_MAX_FLIGHTS_PER_CYCLE)
    );
    return {
      apiKey,
      baseUrl,
      authorizedApiAvailable: Boolean(apiKey && baseUrl) && !manuallyDisabled,
      refreshIntervalSeconds,
      staleThresholdSeconds,
      maxFlightsPerCycle,
    };
  }

  public getSyncState(): AirNavSyncState {
    const cfg = this.getConfig();
    const trackedFlightsCount = this.countCachedSnapshots();
    return {
      ...this.syncState,
      authorizedApiAvailable: cfg.authorizedApiAvailable,
      refreshIntervalSeconds: cfg.refreshIntervalSeconds,
      staleThresholdSeconds: cfg.staleThresholdSeconds,
      maxFlightsPerCycle: cfg.maxFlightsPerCycle,
      trackedFlightsCount,
      status: cfg.authorizedApiAvailable
        ? this.syncState.status === 'MANUAL'
          ? 'UNAVAILABLE'
          : this.syncState.status
        : 'MANUAL',
    };
  }

  public getSyncPayload(): { syncState: AirNavSyncState; snapshots: Record<string, AirNavTrackerSnapshot> } {
    return {
      syncState: this.getSyncState(),
      snapshots: this.getCachedSnapshots(),
    };
  }

  public getStatus(): AirNavApiStatus {
    const cfg = this.getConfig();
    return {
      authorizedApiAvailable: cfg.authorizedApiAvailable,
      provider: 'AirNav Radar On-Demand API',
      mode: cfg.authorizedApiAvailable ? 'authorized_api' : 'manual',
      embeddingAllowed: false,
      embeddingReason: EMBEDDING_BLOCKED_REASON,
      refreshIntervalSeconds: cfg.refreshIntervalSeconds,
      staleThresholdSeconds: cfg.staleThresholdSeconds,
      checkedAt: new Date().toISOString(),
      syncState: this.getSyncState(),
      snapshots: this.getCachedSnapshots(),
    };
  }

  private countCachedSnapshots(): number {
    let count = 0;
    for (const entry of this.cache.values()) {
      if (entry.snapshot) count += 1;
    }
    return count;
  }

  public getCachedSnapshots(): Record<string, AirNavTrackerSnapshot> {
    const result: Record<string, AirNavTrackerSnapshot> = {};
    for (const [key, entry] of this.cache.entries()) {
      if (entry.snapshot) {
        result[key] = entry.snapshot;
      }
    }
    return result;
  }

  /**
   * Centralized 60-second synchronization across all active eligible DXB arrivals AND departures.
   * Deduplicates calls, prevents overlaps, batches by direction & operational date,
   * respects rate limits, and preserves prior verified snapshots with original timestamps on failure.
   */
  public async syncActiveFlights(
    flights: DxbRawFlight[],
    options: { nowMs?: number; force?: boolean; includeDepartures?: boolean } = {}
  ): Promise<{ syncState: AirNavSyncState; snapshots: Record<string, AirNavTrackerSnapshot>; updatedCount: number }> {
    const includeDepartures = options.includeDepartures !== false;
    return this.runSyncCycle(flights, { ...options, includeDepartures });
  }

  /**
   * Backward-compatible arrival-only 60-second synchronization entrypoint.
   */
  public async syncActiveArrivals(
    flights: DxbRawFlight[],
    options: { nowMs?: number; force?: boolean } = {}
  ): Promise<{ syncState: AirNavSyncState; snapshots: Record<string, AirNavTrackerSnapshot>; updatedCount: number }> {
    return this.runSyncCycle(flights, { ...options, includeDepartures: false });
  }

  private async runSyncCycle(
    flights: DxbRawFlight[],
    options: { nowMs?: number; force?: boolean; includeDepartures: boolean }
  ): Promise<{ syncState: AirNavSyncState; snapshots: Record<string, AirNavTrackerSnapshot>; updatedCount: number }> {
    const cfg = this.getConfig();
    const nowMs = options.nowMs ?? Date.now();
    const attemptedIso = new Date(nowMs).toISOString();
    const nextSyncIso = new Date(nowMs + cfg.refreshIntervalSeconds * 1000).toISOString();

    if (this.syncInFlight) {
      return { ...this.getSyncPayload(), updatedCount: 0 };
    }

    const lastAttemptMs = this.syncState.lastAttemptedAt ? Date.parse(this.syncState.lastAttemptedAt) : 0;
    if (!options.force && lastAttemptMs > 0 && nowMs - lastAttemptMs < cfg.refreshIntervalSeconds * 1000 - 2000) {
      return { ...this.getSyncPayload(), updatedCount: 0 };
    }

    this.syncInFlight = true;
    const selection = options.includeDepartures
      ? selectEligibleFlights(flights, nowMs, { maxFlightsPerCycle: cfg.maxFlightsPerCycle })
      : {
          ...selectEligibleArrivalFlights(flights, nowMs, { maxFlightsPerCycle: cfg.maxFlightsPerCycle }),
          eligibleArrivalsCount: undefined as number | undefined,
          eligibleDeparturesCount: 0,
        };
    const eligibleArrivalsCount =
      selection.eligibleArrivalsCount !== undefined ? selection.eligibleArrivalsCount : selection.totalEligibleCount;
    const eligibleDeparturesCount = selection.eligibleDeparturesCount ?? 0;

    const cycle = this.syncState.syncCycle + 1;
    const limitationMessage = selection.limitExceeded
      ? `Provider cycle limit active: tracking ${selection.eligible.length} most urgent of ${selection.totalEligibleCount} eligible active ${options.includeDepartures ? 'flights' : 'arrivals'} per ${cfg.refreshIntervalSeconds}s cycle.`
      : null;

    // Manual mode (no API credentials): zero outbound calls, zero fabricated telemetry
    if (!cfg.authorizedApiAvailable) {
      this.syncState = {
        status: 'MANUAL',
        authorizedApiAvailable: false,
        lastSyncedAt: null,
        lastAttemptedAt: attemptedIso,
        nextSyncAt: nextSyncIso,
        refreshIntervalSeconds: cfg.refreshIntervalSeconds,
        staleThresholdSeconds: cfg.staleThresholdSeconds,
        syncCycle: cycle,
        eligibleFlightsCount: selection.totalEligibleCount,
        eligibleArrivalsCount,
        eligibleDeparturesCount,
        trackedFlightsCount: 0,
        maxFlightsPerCycle: cfg.maxFlightsPerCycle,
        rateLimited: false,
        errorMessage: null,
        limitationMessage:
          'Authorized AirNav Radar API credentials (AIRNAV_API_KEY, AIRNAV_API_BASE_URL) are not configured. Automated sync is in manual verification mode.',
      };
      this.syncInFlight = false;
      return { ...this.getSyncPayload(), updatedCount: 0 };
    }

    this.syncState = {
      ...this.syncState,
      status: 'SYNCING',
      authorizedApiAvailable: true,
      lastAttemptedAt: attemptedIso,
      nextSyncAt: nextSyncIso,
      syncCycle: cycle,
      eligibleFlightsCount: selection.totalEligibleCount,
      eligibleArrivalsCount,
      eligibleDeparturesCount,
      maxFlightsPerCycle: cfg.maxFlightsPerCycle,
      limitationMessage,
    };

    let updatedCount = 0;
    let rateLimited = false;
    let errorMessage: string | null = null;
    let anySuccess = false;

    try {
      if (selection.eligible.length === 0) {
        this.apiDisabledUntil = 0;
        this.syncState = {
          ...this.syncState,
          status: 'SYNCED',
          lastSyncedAt: attemptedIso,
          trackedFlightsCount: this.countCachedSnapshots(),
          rateLimited: false,
          errorMessage: null,
        };
        return { ...this.getSyncPayload(), updatedCount: 0 };
      }

      // Group eligible flights by direction + operationalDate for batched provider requests
      const batches = new Map<string, { direction: 'A' | 'D'; operationalDate: string; flightNumbers: string[] }>();
      const validKeysByFlightDirDate = new Map<string, { matchKey: string; arrivalAirport: string }>();
      for (const candidate of selection.eligible) {
        const { operationalDate, canonicalFlightNumber, matchKey, direction, arrivalAirport } = candidate.identity;
        const batchKey = `${direction}|${operationalDate}`;
        const existing = batches.get(batchKey) || { direction, operationalDate, flightNumbers: [] };
        existing.flightNumbers.push(canonicalFlightNumber);
        batches.set(batchKey, existing);
        validKeysByFlightDirDate.set(`${canonicalFlightNumber}|${direction}|${operationalDate}`, {
          matchKey,
          arrivalAirport,
        });
      }

      for (const { direction, operationalDate, flightNumbers } of batches.values()) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
          const url = new URL(`${cfg.baseUrl}/flights`);
          url.searchParams.set('flights', flightNumbers.join(','));
          url.searchParams.set('date', operationalDate);
          if (direction === 'A') {
            url.searchParams.set('arrivalAirport', 'DXB');
          } else {
            url.searchParams.set('originAirport', 'DXB');
            url.searchParams.set('direction', 'D');
          }

          const response = await fetch(url.toString(), {
            signal: controller.signal,
            headers: {
              Authorization: `Bearer ${cfg.apiKey}`,
              Accept: 'application/json',
            },
          });

          if (response.status === 429) {
            rateLimited = true;
            errorMessage = `AirNav Radar API rate limit reached (HTTP 429). Next attempt in ${cfg.refreshIntervalSeconds}s.`;
            break;
          }

          if (!response.ok) {
            errorMessage = `Authorized AirNav Radar API returned HTTP ${response.status}.`;
            continue;
          }

          const data: any = await response.json();
          const records: any[] = Array.isArray(data?.flights)
            ? data.flights
            : Array.isArray(data?.data)
            ? data.data
            : data && typeof data === 'object'
            ? [data]
            : [];

          anySuccess = true;

          for (const item of records) {
            if (!item || typeof item !== 'object') continue;
            const parsed = parseValidatedAirNavFlightNumber(
              String(item.flightNumber || item.flightIata || item.callsign || '')
            );
            if (!parsed) continue;
            const itemDest = String(item.arrivalAirport || item.arrivalAirportIata || item.destination || '')
              .trim()
              .toUpperCase();
            const itemOrigin = String(item.originAirport || item.originAirportIata || item.origin || '')
              .trim()
              .toUpperCase();
            if (direction === 'A' && itemDest && itemDest !== 'DXB' && itemDest !== 'OMDB') continue;
            if (direction === 'D' && itemOrigin && itemOrigin !== 'DXB' && itemOrigin !== 'OMDB') continue;
            const itemDate = String(item.operationalDate || item.date || operationalDate).trim();
            if (itemDate !== operationalDate) continue;

            const lookup = validKeysByFlightDirDate.get(`${parsed.canonical}|${direction}|${operationalDate}`);
            if (!lookup) continue;
            if (direction === 'D' && itemDest && lookup.arrivalAirport && lookup.arrivalAirport !== 'UNKNOWN' && itemDest !== lookup.arrivalAirport) {
              continue;
            }

            const rawStatus = String(item.status || item.flightStatus || '');
            const snapshot: AirNavTrackerSnapshot = {
              source: 'AirNav Radar On-Demand API',
              flightNumber: parsed.canonical,
              operationalDate,
              arrivalAirport: direction === 'A' ? 'DXB' : lookup.arrivalAirport,
              originAirport: direction === 'D' ? 'DXB' : itemOrigin || undefined,
              direction,
              registration: item.registration || item.aircraftRegistration || undefined,
              phase: mapProviderStatusToPhase(rawStatus, item, direction),
              rawStatus: rawStatus || undefined,
              latitude: Number.isFinite(Number(item.latitude)) ? Number(item.latitude) : undefined,
              longitude: Number.isFinite(Number(item.longitude)) ? Number(item.longitude) : undefined,
              altitudeFt: Number.isFinite(Number(item.altitude ?? item.altitudeFt))
                ? Number(item.altitude ?? item.altitudeFt)
                : undefined,
              groundSpeedKt: Number.isFinite(Number(item.groundSpeed ?? item.groundSpeedKt))
                ? Number(item.groundSpeed ?? item.groundSpeedKt)
                : undefined,
              verticalSpeedFpm: Number.isFinite(Number(item.verticalSpeed ?? item.verticalSpeedFpm))
                ? Number(item.verticalSpeed ?? item.verticalSpeedFpm)
                : undefined,
              estimatedDepartureTime: item.estimatedDepartureTime || item.etd || undefined,
              actualOffBlockTime: item.actualOffBlockTime || item.atd || undefined,
              actualTakeOffTime: item.actualTakeOffTime || item.atot || undefined,
              estimatedArrivalTime: item.estimatedArrivalTime || item.eta || undefined,
              actualLandingTime: item.actualLandingTime || item.ata || undefined,
              actualOnBlockTime: item.actualOnBlockTime || undefined,
              lastUpdatedAt: String(item.lastUpdatedAt || item.updatedAt || attemptedIso),
            };
            this.cache.set(lookup.matchKey, { snapshot, fetchedAt: nowMs });
            updatedCount += 1;
          }
        } catch (err: any) {
          errorMessage =
            err?.name === 'AbortError'
              ? 'Authorized AirNav Radar API batch sync timed out.'
              : 'Unable to reach authorized AirNav Radar API.';
        } finally {
          clearTimeout(timeout);
        }
      }

      const trackedFlightsCount = this.countCachedSnapshots();
      if (anySuccess) {
        this.apiDisabledUntil = 0;
        this.syncState = {
          ...this.syncState,
          status: rateLimited ? 'STALE' : 'SYNCED',
          // Only advance lastSyncedAt on actual successful provider response
          lastSyncedAt: attemptedIso,
          trackedFlightsCount,
          rateLimited,
          errorMessage,
          limitationMessage: rateLimited
            ? errorMessage
            : limitationMessage,
        };
      } else {
        console.error('[AirNavSync] Authorized API sync failed:', errorMessage || 'no data returned');
        if (trackedFlightsCount === 0) {
          // Fall back to manual mode when there are no cached snapshots.
          this.apiDisabledUntil = Date.now() + AirNavRadarService.API_COOLDOWN_MS;
          this.syncState = {
            ...this.syncState,
            status: 'MANUAL',
            authorizedApiAvailable: false,
            trackedFlightsCount,
            rateLimited,
            errorMessage: errorMessage || 'Authorized AirNav Radar API did not return data.',
            limitationMessage: 'Authorized AirNav Radar API failed; falling back to manual verification mode.',
          };
        } else {
          // Preserve previous lastSyncedAt and previously verified snapshots intact!
          this.syncState = {
            ...this.syncState,
            status: 'STALE',
            trackedFlightsCount,
            rateLimited,
            errorMessage: errorMessage || 'Authorized AirNav Radar API did not return data.',
            limitationMessage: rateLimited ? errorMessage : limitationMessage,
          };
        }
      }
    } finally {
      this.syncInFlight = false;
    }

    return { ...this.getSyncPayload(), updatedCount };
  }

  /**
   * Verify a flight against the configured authorized AirNav Radar API.
   * Never scrapes airnavradar.com and never fabricates telemetry when unconfigured.
   */
  public async verifyFlight(params: {
    flightNumber: string;
    operationalDate: string;
    direction?: 'A' | 'D';
    arrivalAirport?: string;
    forceRefresh?: boolean;
  }): Promise<AirNavVerificationApiResponse> {
    const checkedAt = new Date().toISOString();
    const parsed = parseValidatedAirNavFlightNumber(params.flightNumber);
    const direction: 'A' | 'D' = params.direction === 'D' ? 'D' : 'A';
    const arrivalAirport = String(params.arrivalAirport || (direction === 'A' ? 'DXB' : '')).trim().toUpperCase();
    const operationalDate = String(params.operationalDate || '').trim();

    if (!parsed || !/^\d{4}-\d{2}-\d{2}$/.test(operationalDate) || (direction === 'A' && arrivalAirport !== 'DXB')) {
      return {
        success: false,
        mode: this.getConfig().authorizedApiAvailable ? 'authorized_api' : 'manual',
        authorizedApiAvailable: this.getConfig().authorizedApiAvailable,
        matchKey: '',
        tracker: null,
        outcome: 'TRACKING_FLIGHT_NOT_VERIFIED',
        message: 'Invalid flight number, operational date, direction, or arrival airport for exact tracking match.',
        checkedAt,
      };
    }

    const matchKey = `${parsed.canonical}|${operationalDate}|${direction}|${arrivalAirport}`;
    const cfg = this.getConfig();

    // No authorized API configured: remain honestly in manual verification mode
    if (!cfg.authorizedApiAvailable) {
      return {
        success: true,
        mode: 'manual',
        authorizedApiAvailable: false,
        matchKey,
        canonicalFlightNumber: parsed.canonical,
        tracker: null,
        outcome: 'MANUAL_VERIFICATION_REQUIRED',
        message:
          'Authorized AirNav Radar API credentials (AIRNAV_API_KEY, AIRNAV_API_BASE_URL) are not configured. Use Open AirNav Radar for manual verification.',
        checkedAt,
      };
    }

    // Serve fresh cache within refreshIntervalSeconds to respect rate limits
    const cached = this.cache.get(matchKey);
    const ttlMs = cfg.refreshIntervalSeconds * 1000;
    if (!params.forceRefresh && cached && Date.now() - cached.fetchedAt < ttlMs) {
      return {
        success: true,
        mode: 'authorized_api',
        authorizedApiAvailable: true,
        matchKey,
        canonicalFlightNumber: parsed.canonical,
        tracker: cached.snapshot,
        outcome: cached.snapshot ? 'STATUS_MATCHED' : 'TRACKING_UNAVAILABLE',
        message: cached.snapshot
          ? 'Served from authorized AirNav Radar verification cache.'
          : 'No live tracking record available from authorized API cache.',
        checkedAt,
      };
    }

    // Prevent overlapping duplicate requests for the same flight+date
    const existingRequest = this.inFlight.get(matchKey);
    if (existingRequest) {
      return existingRequest;
    }

    const requestPromise = this.fetchAuthorizedApi(matchKey, parsed.canonical, operationalDate, direction, arrivalAirport, cfg);
    this.inFlight.set(matchKey, requestPromise);
    try {
      return await requestPromise;
    } finally {
      this.inFlight.delete(matchKey);
    }
  }

  private async fetchAuthorizedApi(
    matchKey: string,
    canonicalFlightNumber: string,
    operationalDate: string,
    direction: 'A' | 'D',
    arrivalAirport: string,
    cfg: ReturnType<AirNavRadarService['getConfig']>
  ): Promise<AirNavVerificationApiResponse> {
    const checkedAt = new Date().toISOString();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const url = new URL(`${cfg.baseUrl}/flights`);
      url.searchParams.set('flight', canonicalFlightNumber);
      url.searchParams.set('date', operationalDate);
      if (direction === 'D') {
        url.searchParams.set('originAirport', 'DXB');
        url.searchParams.set('direction', 'D');
        if (arrivalAirport && arrivalAirport !== 'UNKNOWN') {
          url.searchParams.set('arrivalAirport', arrivalAirport);
        }
      } else if (arrivalAirport) {
        url.searchParams.set('arrivalAirport', arrivalAirport);
      }

      const response = await fetch(url.toString(), {
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          Accept: 'application/json',
        },
      });

      if (!response.ok) {
        this.cache.set(matchKey, { snapshot: null, fetchedAt: Date.now() });
        return {
          success: false,
          mode: 'authorized_api',
          authorizedApiAvailable: true,
          matchKey,
          canonicalFlightNumber,
          tracker: null,
          outcome: 'TRACKING_UNAVAILABLE',
          message: `Authorized AirNav Radar API returned HTTP ${response.status}.`,
          checkedAt,
        };
      }

      const data: any = await response.json();
      const candidates: any[] = Array.isArray(data?.flights)
        ? data.flights
        : Array.isArray(data?.data)
        ? data.data
        : data && typeof data === 'object'
        ? [data]
        : [];

      // Strict exact matching against airline + flightNumber + operationalDate + direction + airport
      const matched = candidates.find((item) => {
        if (!item || typeof item !== 'object') return false;
        const itemParsed = parseValidatedAirNavFlightNumber(
          String(item.flightNumber || item.flightIata || item.callsign || '')
        );
        if (!itemParsed || itemParsed.canonical !== canonicalFlightNumber) return false;
        const itemDest = String(item.arrivalAirport || item.arrivalAirportIata || item.destination || '')
          .trim()
          .toUpperCase();
        const itemOrigin = String(item.originAirport || item.originAirportIata || item.origin || '')
          .trim()
          .toUpperCase();
        if (direction === 'A' && itemDest && itemDest !== 'DXB' && itemDest !== 'OMDB') return false;
        if (direction === 'D' && itemOrigin && itemOrigin !== 'DXB' && itemOrigin !== 'OMDB') return false;
        if (direction === 'D' && itemDest && arrivalAirport && arrivalAirport !== 'UNKNOWN' && itemDest !== arrivalAirport) {
          return false;
        }
        const itemDate = String(item.operationalDate || item.date || '').trim();
        if (itemDate && itemDate !== operationalDate) return false;
        return true;
      });

      if (!matched) {
        this.cache.set(matchKey, { snapshot: null, fetchedAt: Date.now() });
        return {
          success: true,
          mode: 'authorized_api',
          authorizedApiAvailable: true,
          matchKey,
          canonicalFlightNumber,
          tracker: null,
          outcome: 'TRACKING_UNAVAILABLE',
          message: 'No exact matching flight record returned by authorized AirNav Radar API.',
          checkedAt,
        };
      }

      const rawStatus = String(matched.status || matched.flightStatus || '');
      const snapshot: AirNavTrackerSnapshot = {
        source: 'AirNav Radar On-Demand API',
        flightNumber: canonicalFlightNumber,
        operationalDate,
        arrivalAirport: direction === 'A' ? 'DXB' : arrivalAirport,
        originAirport: direction === 'D' ? 'DXB' : matched.originAirport || matched.originAirportIata || undefined,
        direction,
        registration: matched.registration || matched.aircraftRegistration || undefined,
        phase: mapProviderStatusToPhase(rawStatus, matched, direction),
        rawStatus: rawStatus || undefined,
        latitude: Number.isFinite(Number(matched.latitude)) ? Number(matched.latitude) : undefined,
        longitude: Number.isFinite(Number(matched.longitude)) ? Number(matched.longitude) : undefined,
        altitudeFt: Number.isFinite(Number(matched.altitude ?? matched.altitudeFt))
          ? Number(matched.altitude ?? matched.altitudeFt)
          : undefined,
        groundSpeedKt: Number.isFinite(Number(matched.groundSpeed ?? matched.groundSpeedKt))
          ? Number(matched.groundSpeed ?? matched.groundSpeedKt)
          : undefined,
        verticalSpeedFpm: Number.isFinite(Number(matched.verticalSpeed ?? matched.verticalSpeedFpm))
          ? Number(matched.verticalSpeed ?? matched.verticalSpeedFpm)
          : undefined,
        estimatedDepartureTime: matched.estimatedDepartureTime || matched.etd || undefined,
        actualOffBlockTime: matched.actualOffBlockTime || matched.atd || undefined,
        actualTakeOffTime: matched.actualTakeOffTime || matched.atot || undefined,
        estimatedArrivalTime: matched.estimatedArrivalTime || matched.eta || undefined,
        actualLandingTime: matched.actualLandingTime || matched.ata || undefined,
        actualOnBlockTime: matched.actualOnBlockTime || undefined,
        lastUpdatedAt: String(matched.lastUpdatedAt || matched.updatedAt || checkedAt),
      };

      this.cache.set(matchKey, { snapshot, fetchedAt: Date.now() });

      return {
        success: true,
        mode: 'authorized_api',
        authorizedApiAvailable: true,
        matchKey,
        canonicalFlightNumber,
        tracker: snapshot,
        outcome: 'STATUS_MATCHED',
        message: 'Verified from authorized AirNav Radar API.',
        checkedAt,
      };
    } catch (err: any) {
      this.cache.set(matchKey, { snapshot: null, fetchedAt: Date.now() });
      return {
        success: false,
        mode: 'authorized_api',
        authorizedApiAvailable: true,
        matchKey,
        canonicalFlightNumber,
        tracker: null,
        outcome: 'TRACKING_UNAVAILABLE',
        message: err?.name === 'AbortError'
          ? 'Authorized AirNav Radar API request timed out.'
          : 'Unable to reach authorized AirNav Radar API.',
        checkedAt,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

export const airNavRadarService = new AirNavRadarService();
