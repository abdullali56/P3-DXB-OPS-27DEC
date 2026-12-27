/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { DxbRawFlight } from '../types/flight';
import type { AirNavSyncState } from '../types/airnavVerification';
import {
  computeAirNavSyncDisplayState,
  selectEligibleArrivalFlights,
} from '../utils/airnavRadar';
import { AirNavRadarService } from '../services/airnavRadarService';

// 10:10 GST on 2026-12-27 (Dubai is UTC+4 -> 06:10:00Z)
const NOW_MS = Date.parse('2026-12-27T06:10:00Z');

function makeFlight(overrides: Partial<DxbRawFlight> = {}): DxbRawFlight {
  return {
    aodbUniqueField: `TEST-${Math.random().toString(36).slice(2, 8)}`,
    flightNumber: 'EK 856',
    airlineCode_iata: 'EK',
    airlineCode_icao: 'UAE',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    origin_iata: 'KWI',
    originName: 'Kuwait',
    destination_iata: 'DXB',
    destination_icao: 'OMDB',
    homePort: 'DXB',
    scheduledOnblockTime: '2026-12-27T10:30:00Z',
    estimatedOnBlockTime: '2026-12-27T10:30:00Z',
    flightStatus: 'Estimated',
    flightRemarksCode: 'EST',
    lastUpdated: '2026-12-27T10:08:00Z',
    ...overrides,
  };
}

const originalEnv = {
  AIRNAV_API_KEY: process.env.AIRNAV_API_KEY,
  AIRNAV_API_BASE_URL: process.env.AIRNAV_API_BASE_URL,
  AIRNAV_REFRESH_INTERVAL_SECONDS: process.env.AIRNAV_REFRESH_INTERVAL_SECONDS,
  AIRNAV_MAX_FLIGHTS_PER_CYCLE: process.env.AIRNAV_MAX_FLIGHTS_PER_CYCLE,
};
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [k, v] of Object.entries(originalEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('60-second active arrival eligibility & deduplication', () => {
  it('selects active DXB arrivals and skips completed, cancelled, departures, non-DXB, and duplicates', () => {
    const flights: DxbRawFlight[] = [
      // Active eligible arrival (imminent)
      makeFlight({ flightNumber: 'EK 856', estimatedOnBlockTime: '2026-12-27T10:20:00Z' }),
      // Duplicate EK 856 on same date/direction
      makeFlight({ flightNumber: 'EK 856 Z', estimatedOnBlockTime: '2026-12-27T10:20:00Z' }),
      // Recently landed (< 15m ago) -> still eligible to verify taxi-in
      makeFlight({
        flightNumber: 'FZ 580',
        airlineCode_iata: 'FZ',
        flightStatus: 'Landed',
        flightRemarksCode: 'LND',
        actualLandingTime: '2026-12-27T10:04:00Z',
        estimatedOnBlockTime: '2026-12-27T10:08:00Z',
      }),
      // Settled landed (> 15m ago) -> stop polling
      makeFlight({
        flightNumber: 'EK 202',
        flightStatus: 'Landed',
        flightRemarksCode: 'LND',
        actualLandingTime: '2026-12-27T09:40:00Z',
      }),
      // Arrived at stand -> stop polling
      makeFlight({
        flightNumber: 'EK 303',
        flightStatus: 'Arrived',
        flightRemarksCode: 'ARR',
        actualOnBlockTime: '2026-12-27T10:02:00Z',
      }),
      // Cancelled -> stop polling
      makeFlight({ flightNumber: 'EK 404', flightStatus: 'Cancelled', flightRemarksCode: 'CNL' }),
      // Departure -> excluded
      makeFlight({ flightNumber: 'EK 505', arrivalDepartureFlag: 'D', aviation: 'departure' }),
      // Non-DXB arrival -> excluded
      makeFlight({ flightNumber: 'EK 606', destination_iata: 'DWC', destination_icao: 'OMDW', homePort: 'DWC' }),
    ];

    const result = selectEligibleArrivalFlights(flights, NOW_MS, { maxFlightsPerCycle: 60 });
    const ids = result.eligible.map((c) => c.identity.canonicalFlightNumber);

    assert.deepEqual(ids.sort(), ['EK856', 'FZ580']);
    assert.equal(result.skippedCompletedCount, 3);
    assert.equal(result.limitExceeded, false);
  });

  it('enforces maxFlightsPerCycle and reports limitation honestly', () => {
    const flights = [
      makeFlight({ flightNumber: 'EK 101', estimatedOnBlockTime: '2026-12-27T12:00:00Z' }),
      makeFlight({ flightNumber: 'EK 102', estimatedOnBlockTime: '2026-12-27T10:15:00Z' }),
      makeFlight({ flightNumber: 'EK 103', estimatedOnBlockTime: '2026-12-27T10:40:00Z' }),
    ];

    const result = selectEligibleArrivalFlights(flights, NOW_MS, { maxFlightsPerCycle: 2 });
    assert.equal(result.totalEligibleCount, 3);
    assert.equal(result.eligible.length, 2);
    assert.equal(result.limitExceeded, true);
    assert.equal(result.skippedDueToLimit, 1);
    assert.deepEqual(
      result.eligible.map((c) => c.identity.canonicalFlightNumber),
      ['EK102', 'EK103']
    );
  });
});

describe('computeAirNavSyncDisplayState indicators', () => {
  const baseState: AirNavSyncState = {
    status: 'SYNCED',
    authorizedApiAvailable: true,
    lastSyncedAt: '2026-12-27T06:09:30Z', // 10:09:30 GST
    lastAttemptedAt: '2026-12-27T06:09:30Z',
    nextSyncAt: '2026-12-27T06:10:30Z', // 30s remaining from NOW_MS
    refreshIntervalSeconds: 60,
    staleThresholdSeconds: 600,
    syncCycle: 4,
    eligibleFlightsCount: 12,
    trackedFlightsCount: 12,
    maxFlightsPerCycle: 60,
    rateLimited: false,
    errorMessage: null,
    limitationMessage: null,
  };

  it('shows LIVE TRACK: SYNCED with HH:mm:ss GST and countdown when fresh', () => {
    const view = computeAirNavSyncDisplayState(baseState, NOW_MS);
    assert.equal(view.badgeLabel, 'LIVE TRACK: SYNCED');
    assert.equal(view.lastUpdatedText, '10:09:30 GST');
    assert.equal(view.nextSyncSeconds, 30);
    assert.equal(view.isDegraded, false);
  });

  it('shows TRACKER UNAVAILABLE when authorized API fails with no prior snapshots', () => {
    const view = computeAirNavSyncDisplayState(
      { ...baseState, status: 'UNAVAILABLE', lastSyncedAt: null, trackedFlightsCount: 0, errorMessage: 'HTTP 503' },
      NOW_MS
    );
    assert.equal(view.badgeLabel, 'TRACKER UNAVAILABLE');
    assert.equal(view.lastUpdatedText, '—');
    assert.equal(view.isDegraded, true);
    assert.equal(view.detailText, 'HTTP 503');
  });

  it('shows TRACKER DATA STALE and preserves original lastSyncedAt on aged/failed sync', () => {
    const view = computeAirNavSyncDisplayState(
      { ...baseState, status: 'STALE', lastSyncedAt: '2026-12-27T05:55:00Z', errorMessage: 'Rate limited' },
      NOW_MS
    );
    assert.equal(view.badgeLabel, 'TRACKER DATA STALE');
    assert.equal(view.lastUpdatedText, '09:55:00 GST');
    assert.equal(view.isDegraded, true);
  });

  it('shows honest manual mode when API credentials are unset', () => {
    const view = computeAirNavSyncDisplayState(
      { ...baseState, authorizedApiAvailable: false, status: 'MANUAL' },
      NOW_MS
    );
    assert.equal(view.badgeLabel, 'LIVE TRACK: MANUAL');
    assert.equal(view.isDegraded, false);
  });
});

describe('AirNavRadarService centralized 60s sync cycle', () => {
  it('stays in honest MANUAL mode with zero outbound fetch calls when credentials are missing', async () => {
    delete process.env.AIRNAV_API_KEY;
    delete process.env.AIRNAV_API_BASE_URL;

    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error('Should not be called');
    }) as typeof fetch;

    const service = new AirNavRadarService();
    const res = await service.syncActiveArrivals([makeFlight()], { nowMs: NOW_MS, force: true });
    assert.equal(fetchCalls, 0);
    assert.equal(res.syncState.status, 'MANUAL');
    assert.equal(res.syncState.authorizedApiAvailable, false);
    assert.equal(Object.keys(res.snapshots).length, 0);
  });

  it('batches active arrivals, updates ETA/ATA, preserves AODB record, and retains original timestamp on failure/429', async () => {
    process.env.AIRNAV_API_KEY = 'test-key-server-only';
    process.env.AIRNAV_API_BASE_URL = 'https://api.example.invalid/v1';
    process.env.AIRNAV_REFRESH_INTERVAL_SECONDS = '60';

    const flight = makeFlight({
      flightNumber: 'EK 856',
      estimatedOnBlockTime: '2026-12-27T10:30:00Z',
      actualLandingTime: undefined,
      actualOnBlockTime: undefined,
    });

    const service = new AirNavRadarService();
    const originalUpdatedAt = '2026-12-27T10:09:00Z';

    // Cycle 1: success
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          flights: [
            {
              flightNumber: 'EK856',
              operationalDate: '2026-12-27',
              arrivalAirport: 'DXB',
              status: 'Landed',
              estimatedArrivalTime: '2026-12-27T10:25:00Z',
              actualLandingTime: '2026-12-27T10:08:00Z',
              lastUpdatedAt: originalUpdatedAt,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const cycle1 = await service.syncActiveArrivals([flight], { nowMs: NOW_MS, force: true });
    assert.equal(cycle1.syncState.status, 'SYNCED');
    assert.equal(cycle1.updatedCount, 1);
    const snap1 = cycle1.snapshots['EK856|2026-12-27|A|DXB'];
    assert.ok(snap1);
    assert.equal(snap1.estimatedArrivalTime, '2026-12-27T10:25:00Z');
    assert.equal(snap1.actualLandingTime, '2026-12-27T10:08:00Z');
    // Touchdown time MUST NOT be converted into on-block ATA
    assert.equal(snap1.actualOnBlockTime, undefined);
    // Authoritative AODB flight MUST remain completely untouched
    assert.equal(flight.estimatedOnBlockTime, '2026-12-27T10:30:00Z');
    assert.equal(flight.actualLandingTime, undefined);
    assert.equal(flight.actualOnBlockTime, undefined);

    // Cycle 2 (60s later): HTTP 429 rate limited -> preserves prior snapshot & original timestamp!
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'rate limit' }), { status: 429 })) as typeof fetch;

    const cycle2 = await service.syncActiveArrivals([flight], { nowMs: NOW_MS + 61_000 });
    assert.equal(cycle2.syncState.status, 'STALE');
    assert.equal(cycle2.syncState.rateLimited, true);
    assert.equal(cycle2.syncState.lastSyncedAt, new Date(NOW_MS).toISOString());
    assert.equal(cycle2.snapshots['EK856|2026-12-27|A|DXB'].lastUpdatedAt, originalUpdatedAt);
  });
});
