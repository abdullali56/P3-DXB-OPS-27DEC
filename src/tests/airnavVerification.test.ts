/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DxbRawFlight } from '../types/flight';
import type { AirNavTrackerSnapshot } from '../types/airnavVerification';
import {
  buildAirNavCanonicalIdentity,
  buildAirNavTrackingUrl,
  doesTrackerMatchIdentity,
  evaluateArrivalVerification,
  extractAodbArrivalPhase,
  parseValidatedAirNavFlightNumber,
  resolveDirectTrackerEtaAtaLink,
} from '../utils/airnavRadar';
import { getFlightCountdown } from '../utils/flightUtils';

function makeArrivalFlight(overrides: Partial<DxbRawFlight> = {}): DxbRawFlight {
  return {
    aodbUniqueField: 'TEST-EK856-20261227-A',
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

function makeTrackerSnapshot(overrides: Partial<AirNavTrackerSnapshot> = {}): AirNavTrackerSnapshot {
  return {
    flightNumber: 'EK856',
    operationalDate: '2026-12-27',
    direction: 'A',
    arrivalAirport: 'DXB',
    phase: 'APPROACHING_DXB',
    lastUpdatedAt: '2026-12-27T10:09:00Z',
    source: 'AirNav Radar On-Demand API',
    ...overrides,
  };
}

// 10:10 GST on 2026-12-27 (Dubai is UTC+4 -> 06:10:00Z)
const NOW_10_10_GST_MS = Date.parse('2026-12-27T06:10:00Z');

describe('AirNav Radar flight normalization and URL validation', () => {
  it('normalizes EK and FZ flight numbers without losing airline identity', () => {
    assert.equal(parseValidatedAirNavFlightNumber('EK 856')?.canonical, 'EK856');
    assert.equal(parseValidatedAirNavFlightNumber('EK 082')?.canonical, 'EK82');
    assert.equal(parseValidatedAirNavFlightNumber('EK 856 Z')?.canonical, 'EK856');
    assert.equal(parseValidatedAirNavFlightNumber('FZ 1856 A')?.canonical, 'FZ1856');
    assert.equal(parseValidatedAirNavFlightNumber('004', 'FZ')?.canonical, 'FZ4');
  });

  it('rejects malformed or conflicting airline/flight identifiers', () => {
    assert.equal(parseValidatedAirNavFlightNumber(''), null);
    assert.equal(parseValidatedAirNavFlightNumber('EK000'), null);
    assert.equal(parseValidatedAirNavFlightNumber('EK856', 'FZ'), null);
    assert.equal(parseValidatedAirNavFlightNumber('NOT_A_FLIGHT'), null);
    assert.equal(parseValidatedAirNavFlightNumber('EK856;DROP'), null);
  });

  it('constructs validated AirNav Radar multi URLs only for valid identifiers', () => {
    assert.equal(buildAirNavTrackingUrl('EK856'), 'https://www.airnavradar.com/multi/EK856');
    assert.equal(buildAirNavTrackingUrl('FZ1856'), 'https://www.airnavradar.com/multi/FZ1856');
    assert.equal(buildAirNavTrackingUrl('https://evil.example/EK856'), null);
    assert.equal(buildAirNavTrackingUrl('EK856/../../etc'), null);
  });

  it('enforces strict matching across airline, flight number, date, direction, and DXB airport', () => {
    const flight = makeArrivalFlight();
    const id = buildAirNavCanonicalIdentity(flight);
    assert.equal(id.valid, true);
    assert.equal(id.matchKey, 'EK856|2026-12-27|A|DXB');

    assert.equal(doesTrackerMatchIdentity(id, makeTrackerSnapshot()), true);
    // Different airline (EK vs FZ)
    assert.equal(doesTrackerMatchIdentity(id, makeTrackerSnapshot({ flightNumber: 'FZ856' })), false);
    // Different operational date (yesterday vs today)
    assert.equal(doesTrackerMatchIdentity(id, makeTrackerSnapshot({ operationalDate: '2026-12-26' })), false);
    // Departure vs arrival
    assert.equal(doesTrackerMatchIdentity(id, makeTrackerSnapshot({ direction: 'D' })), false);
    // Wrong arrival airport
    assert.equal(doesTrackerMatchIdentity(id, makeTrackerSnapshot({ arrivalAirport: 'DWC' })), false);
  });

  it('fails safely for non-DXB arrival or missing date', () => {
    const nonDxb = makeArrivalFlight({ destination_iata: 'DWC', destination_icao: 'OMDW', homePort: 'DWC' });
    const nonDxbRes = evaluateArrivalVerification(nonDxb, null, NOW_10_10_GST_MS);
    assert.equal(nonDxbRes.outcome, 'TRACKING_FLIGHT_NOT_VERIFIED');
    assert.equal(nonDxbRes.trackingUrl, null);

    const noDate = makeArrivalFlight({ scheduledOnblockTime: '' });
    const noDateRes = evaluateArrivalVerification(noDate, null, NOW_10_10_GST_MS);
    assert.equal(noDateRes.outcome, 'TRACKING_FLIGHT_NOT_VERIFIED');
  });
});

describe('Arrival countdown accuracy', () => {
  it('TEST 1: airborne flight with ETA 20 minutes ahead shows countdown', () => {
    const flight = makeArrivalFlight();
    const cd = getFlightCountdown(flight, NOW_10_10_GST_MS);
    assert.equal(cd.isCompleted, false);
    assert.equal(cd.minutes, 20);
    assert.equal(cd.rawLabel, 'Arrives in 20m');
  });

  it('never interprets ETA reaching zero as proof of landing', () => {
    const flight = makeArrivalFlight({ estimatedOnBlockTime: '2026-12-27T10:10:00Z' });
    const cd = getFlightCountdown(flight, NOW_10_10_GST_MS);
    assert.equal(cd.isCompleted, false);
    assert.equal(cd.minutes, 0);
    assert.equal(cd.rawLabel, 'ETA reached');
    assert.notEqual(cd.rawLabel, 'Lands now');
  });

  it('distinguishes confirmed Landed (touchdown) from Arrived (at stand) and stops countdown', () => {
    const landed = makeArrivalFlight({
      flightStatus: 'Landed',
      flightRemarksCode: 'LND',
      actualLandingTime: '2026-12-27T10:07:00Z',
      actualOnBlockTime: undefined,
    });
    assert.equal(extractAodbArrivalPhase(landed), 'LANDED');
    const landedCd = getFlightCountdown(landed, NOW_10_10_GST_MS);
    assert.equal(landedCd.isCompleted, true);
    assert.match(landedCd.rawLabel, /^Landed /);

    const arrived = makeArrivalFlight({
      flightStatus: 'Arrived',
      flightRemarksCode: 'ARR',
      actualLandingTime: '2026-12-27T10:02:00Z',
      actualOnBlockTime: '2026-12-27T10:08:00Z',
    });
    assert.equal(extractAodbArrivalPhase(arrived), 'ARRIVED_AT_STAND');
    const arrivedCd = getFlightCountdown(arrived, NOW_10_10_GST_MS);
    assert.equal(arrivedCd.isCompleted, true);
    assert.match(arrivedCd.rawLabel, /^Arrived /);
  });
});

describe('Arrival verification and discrepancy alerts', () => {
  it('TEST 2: approaching DXB matches fresh AODB Estimated status', () => {
    const flight = makeArrivalFlight();
    const tracker = makeTrackerSnapshot({ phase: 'APPROACHING_DXB' });
    const res = evaluateArrivalVerification(flight, tracker, NOW_10_10_GST_MS, {
      authorizedApiAvailable: true,
    });
    assert.equal(res.outcome, 'STATUS_MATCHED');
    assert.equal(res.isDiscrepancy, false);
    assert.equal(res.alert, null);
  });

  it('TEST 3: tracker LANDED while AODB Estimated triggers discrepancy without overriding AODB', () => {
    const flight = makeArrivalFlight({
      flightStatus: 'Estimated',
      estimatedOnBlockTime: '2026-12-27T10:30:00Z',
      lastUpdated: '2026-12-27T10:05:00Z',
    });
    const tracker = makeTrackerSnapshot({
      phase: 'LANDED',
      actualLandingTime: '2026-12-27T10:08:00Z',
      lastUpdatedAt: '2026-12-27T10:09:30Z',
    });
    const res = evaluateArrivalVerification(flight, tracker, NOW_10_10_GST_MS, {
      authorizedApiAvailable: true,
    });

    assert.equal(res.outcome, 'STATUS_DIFFERENCE_DETECTED');
    assert.equal(res.isDiscrepancy, true);
    assert.ok(res.alert);
    assert.equal(res.alert.headline, 'TRACKER REPORTS LANDED');
    assert.equal(res.alert.subtext, 'AODB STATUS PENDING CONFIRMATION');
    assert.equal(res.alert.dxbLastUpdated, '2026-12-27T10:05:00Z');
    assert.equal(res.alert.trackerLastUpdated, '2026-12-27T10:09:30Z');
    // Authoritative AODB status preserved
    assert.equal(res.aodbPhase, 'ESTIMATED');
    assert.equal(flight.flightStatus, 'Estimated');
  });

  it('TEST 4: AODB confirmed Arrived clears alert and treats landed/taxiing as normal progression', () => {
    const arrivedFlight = makeArrivalFlight({
      flightStatus: 'Arrived',
      flightRemarksCode: 'ARR',
      actualLandingTime: '2026-12-27T10:02:00Z',
      actualOnBlockTime: '2026-12-27T10:08:00Z',
      lastUpdated: '2026-12-27T10:09:00Z',
    });
    const taxiingTracker = makeTrackerSnapshot({
      phase: 'TAXIING',
      lastUpdatedAt: '2026-12-27T10:09:30Z',
    });
    const res = evaluateArrivalVerification(arrivedFlight, taxiingTracker, NOW_10_10_GST_MS, {
      authorizedApiAvailable: true,
    });
    assert.equal(res.outcome, 'STATUS_MATCHED');
    assert.equal(res.isDiscrepancy, false);
    assert.equal(res.isNormalLandingProgression, true);
    assert.equal(res.alert, null);
  });

  it('treats AODB LANDED + tracker TAXIING as normal progression, not an error', () => {
    const landedFlight = makeArrivalFlight({
      flightStatus: 'Landed',
      flightRemarksCode: 'LND',
      actualLandingTime: '2026-12-27T10:06:00Z',
      lastUpdated: '2026-12-27T10:08:00Z',
    });
    const taxiingTracker = makeTrackerSnapshot({
      phase: 'TAXIING',
      lastUpdatedAt: '2026-12-27T10:09:30Z',
    });
    const res = evaluateArrivalVerification(landedFlight, taxiingTracker, NOW_10_10_GST_MS, {
      authorizedApiAvailable: true,
    });
    assert.equal(res.outcome, 'STATUS_MATCHED');
    assert.equal(res.isDiscrepancy, false);
    assert.equal(res.isNormalLandingProgression, true);
  });

  it('does not falsely claim STATUS_MATCHED when AODB arrived but tracker reports airborne', () => {
    const arrivedFlight = makeArrivalFlight({
      flightStatus: 'Arrived',
      flightRemarksCode: 'ARR',
      actualOnBlockTime: '2026-12-27T10:08:00Z',
      lastUpdated: '2026-12-27T10:09:00Z',
    });
    const airborneTracker = makeTrackerSnapshot({ phase: 'AIRBORNE' });
    const res = evaluateArrivalVerification(arrivedFlight, airborneTracker, NOW_10_10_GST_MS, {
      authorizedApiAvailable: true,
    });
    assert.equal(res.outcome, 'MANUAL_VERIFICATION_REQUIRED');
    assert.equal(res.isDiscrepancy, false);
    assert.equal(res.alert, null);
  });

  it('TEST 5: never generates discrepancy alerts for manual, unavailable, or stale tracker data', () => {
    const flight = makeArrivalFlight();

    const manualRes = evaluateArrivalVerification(flight, null, NOW_10_10_GST_MS, {
      authorizedApiAvailable: false,
    });
    assert.equal(manualRes.outcome, 'MANUAL_VERIFICATION_REQUIRED');
    assert.equal(manualRes.isDiscrepancy, false);
    assert.equal(manualRes.alert, null);

    const unavailableRes = evaluateArrivalVerification(flight, null, NOW_10_10_GST_MS, {
      authorizedApiAvailable: true,
    });
    assert.equal(unavailableRes.outcome, 'TRACKING_UNAVAILABLE');
    assert.equal(unavailableRes.isDiscrepancy, false);
    assert.equal(unavailableRes.alert, null);

    const staleTracker = makeTrackerSnapshot({
      phase: 'LANDED',
      lastUpdatedAt: '2026-12-27T09:45:00Z', // 25 min old (>10 min threshold)
    });
    const staleRes = evaluateArrivalVerification(flight, staleTracker, NOW_10_10_GST_MS, {
      authorizedApiAvailable: true,
    });
    assert.equal(staleRes.outcome, 'TRACKER_DATA_STALE');
    assert.equal(staleRes.isDiscrepancy, false);
    assert.equal(staleRes.alert, null);
  });

  it('TEST 6: rejects mismatched tracker flight date or airline safely', () => {
    const flight = makeArrivalFlight();
    const wrongDate = makeTrackerSnapshot({
      phase: 'LANDED',
      operationalDate: '2026-12-26',
    });
    const res = evaluateArrivalVerification(flight, wrongDate, NOW_10_10_GST_MS, {
      authorizedApiAvailable: true,
    });
    assert.equal(res.outcome, 'TRACKING_FLIGHT_NOT_VERIFIED');
    assert.equal(res.isDiscrepancy, false);
    assert.equal(res.alert, null);
  });

  it('links tracker ETA/ATA directly with AODB ETA/ATA without overriding authoritative records', () => {
    const flight = makeArrivalFlight({
      scheduledOnblockTime: '2026-12-27T10:30:00Z',
      estimatedOnBlockTime: '2026-12-27T10:40:00Z',
      actualLandingTime: undefined,
      actualOnBlockTime: undefined,
    });
    const tracker = makeTrackerSnapshot({
      phase: 'LANDED',
      estimatedArrivalTime: '2026-12-27T10:35:00Z',
      actualLandingTime: '2026-12-27T10:08:00Z',
      lastUpdatedAt: '2026-12-27T10:09:30Z',
    });

    const res = evaluateArrivalVerification(flight, tracker, NOW_10_10_GST_MS, {
      authorizedApiAvailable: true,
    });
    const link = resolveDirectTrackerEtaAtaLink(res);

    assert.equal(res.staDisplay, '10:30');
    assert.equal(res.etaDisplay, '10:40');
    assert.equal(res.ataLandingDisplay, '--:--');
    assert.equal(res.ataOnBlockDisplay, '--:--');
    assert.equal(link.aodbAtaType, 'NONE');
    assert.equal(link.trackerEta, '10:35');
    assert.equal(link.trackerAta, '10:08');
    assert.equal(link.trackerAtaPendingAodb, true);
    assert.equal(link.trackerEtaDiffersFromAodb, true);

    // Stale tracker snapshots must NOT surface tracker ETA/ATA badges
    const staleRes = evaluateArrivalVerification(
      flight,
      makeTrackerSnapshot({
        phase: 'LANDED',
        estimatedArrivalTime: '2026-12-27T10:35:00Z',
        actualLandingTime: '2026-12-27T10:08:00Z',
        lastUpdatedAt: '2026-12-27T09:40:00Z',
      }),
      NOW_10_10_GST_MS,
      { authorizedApiAvailable: true }
    );
    const staleLink = resolveDirectTrackerEtaAtaLink(staleRes);
    assert.equal(staleLink.trackerEta, null);
    assert.equal(staleLink.trackerAta, null);
    assert.equal(staleLink.trackerAtaPendingAodb, false);

    // Touchdown vs On-Block separation on AODB record
    const arrivedFlight = makeArrivalFlight({
      flightStatus: 'Arrived',
      flightRemarksCode: 'ARR',
      actualLandingTime: '2026-12-27T10:04:00Z',
      actualOnBlockTime: '2026-12-27T10:09:00Z',
    });
    const arrivedRes = evaluateArrivalVerification(arrivedFlight, null, NOW_10_10_GST_MS);
    const arrivedLink = resolveDirectTrackerEtaAtaLink(arrivedRes);
    assert.equal(arrivedRes.ataLandingDisplay, '10:04');
    assert.equal(arrivedRes.ataOnBlockDisplay, '10:09');
    assert.equal(arrivedLink.aodbAtaType, 'ON_BLOCK');
  });
});
