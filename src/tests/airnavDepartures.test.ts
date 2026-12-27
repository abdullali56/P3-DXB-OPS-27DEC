/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { DxbRawFlight } from '../types/flight';
import type { AirNavTrackerSnapshot } from '../types/airnavVerification';
import {
  buildAirNavCanonicalIdentity,
  buildAirNavTrackingUrl,
  evaluateArrivalVerification,
  extractAodbDeparturePhase,
  resolveDirectTrackerDepartureTimingLink,
  selectEligibleDepartureFlights,
  selectEligibleFlights,
} from '../utils/airnavRadar';
import { AirNavRadarService } from '../services/airnavRadarService';

// 10:10 GST on 2026-12-27 (Dubai is UTC+4 -> 06:10:00Z)
const NOW_MS = Date.parse('2026-12-27T06:10:00Z');

function makeDeparture(overrides: Partial<DxbRawFlight> = {}): DxbRawFlight {
  return {
    aodbUniqueField: `DEP-${Math.random().toString(36).slice(2, 8)}`,
    flightNumber: 'EK 572',
    airlineCode_iata: 'EK',
    airlineCode_icao: 'UAE',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'D',
    aviation: 'departure',
    origin_iata: 'DXB',
    originName: 'Dubai',
    destination_iata: 'CCU',
    destination_icao: 'VECC',
    homePort: 'DXB',
    scheduledoffblockTime: '2026-12-27T10:30:00Z',
    estimatedOffBlockTime: '2026-12-27T10:35:00Z',
    flightStatus: 'Boarding',
    flightRemarksCode: 'BRD',
    lastUpdated: '2026-12-27T10:08:00Z',
    ...overrides,
  };
}

function makeArrival(overrides: Partial<DxbRawFlight> = {}): DxbRawFlight {
  return {
    aodbUniqueField: `ARR-${Math.random().toString(36).slice(2, 8)}`,
    flightNumber: 'EK 856',
    airlineCode_iata: 'EK',
    airlineCode_icao: 'UAE',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'A',
    aviation: 'arrival',
    origin_iata: 'KWI',
    destination_iata: 'DXB',
    destination_icao: 'OMDB',
    homePort: 'DXB',
    scheduledOnblockTime: '2026-12-27T10:25:00Z',
    estimatedOnBlockTime: '2026-12-27T10:25:00Z',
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
};
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [k, v] of Object.entries(originalEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('AirNav Radar departure identity & URL validation', () => {
  it('builds canonical departure match key and valid tracking URL without mixing with arrivals', () => {
    const dep = makeDeparture({ flightNumber: 'EK 572', destination_iata: 'CCU' });
    const id = buildAirNavCanonicalIdentity(dep);
    assert.equal(id.valid, true);
    assert.equal(id.canonicalFlightNumber, 'EK572');
    assert.equal(id.direction, 'D');
    assert.equal(id.arrivalAirport, 'CCU');
    assert.equal(id.matchKey, 'EK572|2026-12-27|D|CCU');
    assert.equal(buildAirNavTrackingUrl(id), 'https://www.airnavradar.com/multi/EK572');
  });

  it('extracts departure phases accurately from AODB status and timestamps', () => {
    assert.equal(extractAodbDeparturePhase(makeDeparture({ flightStatus: 'Boarding', flightRemarksCode: 'BRD' })), 'BOARDING');
    assert.equal(extractAodbDeparturePhase(makeDeparture({ flightStatus: 'Gate Closed', flightRemarksCode: 'GCL' })), 'GATE_CLOSED');
    assert.equal(extractAodbDeparturePhase(makeDeparture({ flightStatus: 'Cancelled', flightRemarksCode: 'CNL' })), 'CANCELLED');
    assert.equal(
      extractAodbDeparturePhase(makeDeparture({ flightStatus: 'Boarding', actualOffBlockTime: '2026-12-27T10:09:00Z' })),
      'DEPARTED'
    );
    assert.equal(
      extractAodbDeparturePhase(makeDeparture({ flightStatus: 'Departed', actualTakeOffTime: '2026-12-27T10:05:00Z' })),
      'DEPARTED'
    );
  });
});

describe('Departure verification & direct STD/ETD/ATD/ATOT timing link', () => {
  it('returns honest MANUAL_VERIFICATION_REQUIRED in manual mode without fabricating times', () => {
    const dep = makeDeparture({
      scheduledoffblockTime: '2026-12-27T10:30:00Z',
      estimatedOffBlockTime: '2026-12-27T10:35:00Z',
      actualOffBlockTime: '2026-12-27T10:32:00Z',
      actualTakeOffTime: undefined,
    });
    const res = evaluateArrivalVerification(dep, null, NOW_MS, { authorizedApiAvailable: false });
    assert.equal(res.outcome, 'MANUAL_VERIFICATION_REQUIRED');
    assert.equal(res.stdDisplay, '10:30');
    assert.equal(res.etdDisplay, '10:35');
    assert.equal(res.atdOffBlockDisplay, '10:32');
    assert.equal(res.atotDisplay, '--:--');
    assert.equal(res.tracker, null);
    assert.equal(res.isDiscrepancy, false);
  });

  it('detects discrepancy when fresh tracker reports departed while AODB is still pre-departure, keeping AODB untouched', () => {
    const dep = makeDeparture({
      flightNumber: 'FZ 727',
      airlineCode_iata: 'FZ',
      destination_iata: 'IST',
      flightStatus: 'Gate Closed',
      flightRemarksCode: 'GCL',
      actualOffBlockTime: undefined,
      actualTakeOffTime: undefined,
    });
    const tracker: AirNavTrackerSnapshot = {
      source: 'AirNav Radar On-Demand API',
      flightNumber: 'FZ727',
      operationalDate: '2026-12-27',
      originAirport: 'DXB',
      arrivalAirport: 'IST',
      direction: 'D',
      phase: 'CLIMBING',
      estimatedDepartureTime: '2026-12-27T10:32:00Z',
      actualTakeOffTime: '2026-12-27T10:08:00Z',
      lastUpdatedAt: '2026-12-27T10:09:00Z',
    };
    const res = evaluateArrivalVerification(dep, tracker, NOW_MS, { authorizedApiAvailable: true });
    assert.equal(res.outcome, 'STATUS_DIFFERENCE_DETECTED');
    assert.equal(res.isDiscrepancy, true);
    assert.equal(res.alert?.headline, 'TRACKER REPORTS DEPARTED');
    assert.equal(res.trackerAtotDisplay, '10:08');

    const link = resolveDirectTrackerDepartureTimingLink(res);
    assert.equal(link.aodbDepartureType, 'NONE');
    assert.equal(link.trackerAtot, '10:08');
    assert.equal(link.trackerDepartedPendingAodb, true);
    // Authoritative AODB flight remains unmodified
    assert.equal(dep.actualOffBlockTime, undefined);
    assert.equal(dep.actualTakeOffTime, undefined);
    assert.equal(dep.flightStatus, 'Gate Closed');
  });

  it('matches normal pushback/taxi progression when AODB confirms off-block departure', () => {
    const dep = makeDeparture({
      flightStatus: 'Departed',
      flightRemarksCode: 'DEP',
      actualOffBlockTime: '2026-12-27T10:04:00Z',
    });
    const tracker: AirNavTrackerSnapshot = {
      source: 'AirNav Radar On-Demand API',
      flightNumber: 'EK572',
      operationalDate: '2026-12-27',
      originAirport: 'DXB',
      arrivalAirport: 'CCU',
      direction: 'D',
      phase: 'PUSHBACK_TAXI',
      lastUpdatedAt: '2026-12-27T10:09:00Z',
    };
    const res = evaluateArrivalVerification(dep, tracker, NOW_MS, { authorizedApiAvailable: true });
    assert.equal(res.outcome, 'STATUS_MATCHED');
    assert.equal(res.isDiscrepancy, false);
    assert.equal(res.isNormalLandingProgression, true);
  });
});

describe('Active departure eligibility & unified arrival+departure sync', () => {
  it('excludes cancelled and settled departed flights (>15m post-ATOT) and includes active departures', () => {
    const flights: DxbRawFlight[] = [
      makeDeparture({ flightNumber: 'EK 572', estimatedOffBlockTime: '2026-12-27T10:35:00Z' }),
      makeDeparture({
        flightNumber: 'FZ 727',
        airlineCode_iata: 'FZ',
        destination_iata: 'IST',
        flightStatus: 'Departed',
        actualTakeOffTime: '2026-12-27T10:03:00Z', // 7m ago -> still active
      }),
      makeDeparture({
        flightNumber: 'EK 101',
        flightStatus: 'Departed',
        actualTakeOffTime: '2026-12-27T09:40:00Z', // 30m ago -> settled, stop polling
      }),
      makeDeparture({
        flightNumber: 'EK 102',
        flightStatus: 'Cancelled',
        flightRemarksCode: 'CNL',
      }),
      makeArrival({ flightNumber: 'EK 856' }),
    ];

    const depOnly = selectEligibleDepartureFlights(flights, NOW_MS, { maxFlightsPerCycle: 60 });
    assert.deepEqual(
      depOnly.eligible.map((c) => c.identity.canonicalFlightNumber).sort(),
      ['EK572', 'FZ727']
    );
    assert.equal(depOnly.skippedCompletedCount, 2);

    const combined = selectEligibleFlights(flights, NOW_MS, { maxFlightsPerCycle: 60 });
    assert.equal(combined.eligibleArrivalsCount, 1);
    assert.equal(combined.eligibleDeparturesCount, 2);
    assert.equal(combined.totalEligibleCount, 3);
  });

  it('batches arrivals and departures separately in syncActiveFlights and stays manual when unconfigured', async () => {
    delete process.env.AIRNAV_API_KEY;
    delete process.env.AIRNAV_API_BASE_URL;
    const serviceManual = new AirNavRadarService();
    const manualRes = await serviceManual.syncActiveFlights([makeArrival(), makeDeparture()], {
      nowMs: NOW_MS,
      force: true,
    });
    assert.equal(manualRes.syncState.status, 'MANUAL');
    assert.equal(manualRes.syncState.eligibleArrivalsCount, 1);
    assert.equal(manualRes.syncState.eligibleDeparturesCount, 1);

    process.env.AIRNAV_API_KEY = 'server-only-key';
    process.env.AIRNAV_API_BASE_URL = 'https://api.example.invalid/v1';
    process.env.AIRNAV_REFRESH_INTERVAL_SECONDS = '60';

    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: any) => {
      const urlStr = String(input);
      requestedUrls.push(urlStr);
      if (urlStr.includes('direction=D')) {
        return new Response(
          JSON.stringify({
            flights: [
              {
                flightNumber: 'EK572',
                operationalDate: '2026-12-27',
                originAirport: 'DXB',
                arrivalAirport: 'CCU',
                status: 'Departed',
                estimatedDepartureTime: '2026-12-27T10:32:00Z',
                actualOffBlockTime: '2026-12-27T10:06:00Z',
                actualTakeOffTime: '2026-12-27T10:09:00Z',
                lastUpdatedAt: '2026-12-27T10:09:30Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          flights: [
            {
              flightNumber: 'EK856',
              operationalDate: '2026-12-27',
              arrivalAirport: 'DXB',
              status: 'Approaching DXB',
              estimatedArrivalTime: '2026-12-27T10:24:00Z',
              lastUpdatedAt: '2026-12-27T10:09:30Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const service = new AirNavRadarService();
    const res = await service.syncActiveFlights([makeArrival(), makeDeparture()], { nowMs: NOW_MS, force: true });
    assert.equal(res.syncState.status, 'SYNCED');
    assert.equal(res.updatedCount, 2);
    assert.equal(requestedUrls.length, 2);
    assert.ok(requestedUrls.some((u) => u.includes('arrivalAirport=DXB')));
    assert.ok(requestedUrls.some((u) => u.includes('originAirport=DXB') && u.includes('direction=D')));
    assert.ok(res.snapshots['EK856|2026-12-27|A|DXB']);
    assert.equal(res.snapshots['EK572|2026-12-27|D|CCU'].phase, 'DEPARTED');
    assert.equal(res.snapshots['EK572|2026-12-27|D|CCU'].actualTakeOffTime, '2026-12-27T10:09:00Z');
  });
});
