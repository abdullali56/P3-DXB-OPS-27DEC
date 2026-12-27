/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { DxbRawFlight } from '../types/flight';
import { AirNavApiStatus, AirNavSyncState, AirNavTrackerSnapshot } from '../types/airnavVerification';

let activeTrackerFlight: DxbRawFlight | null = null;
const flightListeners = new Set<(flight: DxbRawFlight | null) => void>();

let trackerSnapshotsByMatchKey: Record<string, AirNavTrackerSnapshot> = {};
const snapshotListeners = new Set<(map: Record<string, AirNavTrackerSnapshot>) => void>();

let airNavSyncState: AirNavSyncState = {
  status: 'MANUAL',
  authorizedApiAvailable: false,
  lastSyncedAt: null,
  lastAttemptedAt: null,
  nextSyncAt: null,
  refreshIntervalSeconds: 60,
  staleThresholdSeconds: 600,
  syncCycle: 0,
  eligibleFlightsCount: 0,
  trackedFlightsCount: 0,
  maxFlightsPerCycle: 60,
  rateLimited: false,
  errorMessage: null,
  limitationMessage: null,
};
const syncStateListeners = new Set<(state: AirNavSyncState) => void>();

let airNavApiStatus: AirNavApiStatus = {
  authorizedApiAvailable: false,
  provider: 'AirNav Radar On-Demand API',
  mode: 'manual',
  embeddingAllowed: false,
  embeddingReason: 'AirNav Radar sets X-Frame-Options: SAMEORIGIN and blocks cross-origin iframe embedding.',
  refreshIntervalSeconds: 60,
  staleThresholdSeconds: 600,
  checkedAt: '',
};
let statusFetchPromise: Promise<AirNavApiStatus> | null = null;
const statusListeners = new Set<(status: AirNavApiStatus) => void>();

export function setAirNavTrackerFlight(flight: DxbRawFlight | null): void {
  activeTrackerFlight = flight;
  flightListeners.forEach((l) => l(flight));
}

export function getAirNavTrackerFlight(): DxbRawFlight | null {
  return activeTrackerFlight;
}

export function useAirNavTrackerFlight(): DxbRawFlight | null {
  const [flight, setFlight] = useState<DxbRawFlight | null>(activeTrackerFlight);
  useEffect(() => {
    flightListeners.add(setFlight);
    setFlight(activeTrackerFlight);
    return () => {
      flightListeners.delete(setFlight);
    };
  }, []);
  return flight;
}

export function upsertAirNavTrackerSnapshot(matchKey: string, snapshot: AirNavTrackerSnapshot): void {
  if (!matchKey || !snapshot) return;
  trackerSnapshotsByMatchKey = {
    ...trackerSnapshotsByMatchKey,
    [matchKey]: snapshot,
  };
  snapshotListeners.forEach((l) => l(trackerSnapshotsByMatchKey));
}

export function applyAirNavBulkSnapshots(entries: Record<string, AirNavTrackerSnapshot>): void {
  if (!entries || typeof entries !== 'object') return;
  // Preserve prior verified snapshots with their original timestamps when a cycle returns partial/empty results
  const merged: Record<string, AirNavTrackerSnapshot> = { ...trackerSnapshotsByMatchKey };
  let changed = false;
  for (const [key, snap] of Object.entries(entries)) {
    if (!key || !snap) continue;
    const prev = merged[key];
    if (!prev || prev.lastUpdatedAt !== snap.lastUpdatedAt || prev.phase !== snap.phase || prev.estimatedArrivalTime !== snap.estimatedArrivalTime || prev.actualLandingTime !== snap.actualLandingTime) {
      merged[key] = snap;
      changed = true;
    }
  }
  if (changed) {
    trackerSnapshotsByMatchKey = merged;
    snapshotListeners.forEach((l) => l(trackerSnapshotsByMatchKey));
  }
}

export function setAirNavSyncState(next: AirNavSyncState): void {
  if (!next || typeof next !== 'object') return;
  airNavSyncState = next;
  syncStateListeners.forEach((l) => l(airNavSyncState));
}

export function getAirNavSyncState(): AirNavSyncState {
  return airNavSyncState;
}

export function useAirNavSyncState(): AirNavSyncState {
  const [state, setState] = useState<AirNavSyncState>(airNavSyncState);
  useEffect(() => {
    syncStateListeners.add(setState);
    setState(airNavSyncState);
    if (!airNavApiStatus.checkedAt) {
      void fetchAirNavApiStatus();
    }
    return () => {
      syncStateListeners.delete(setState);
    };
  }, []);
  return state;
}

/** Reconcile centralized server-side sync state and snapshots from WebSocket or HTTP status. */
export function applyAirNavSyncPayload(payload: {
  syncState?: AirNavSyncState;
  snapshots?: Record<string, AirNavTrackerSnapshot>;
} | null | undefined): void {
  if (!payload || typeof payload !== 'object') return;
  if (payload.snapshots && typeof payload.snapshots === 'object') {
    applyAirNavBulkSnapshots(payload.snapshots);
  }
  if (payload.syncState && typeof payload.syncState === 'object') {
    setAirNavSyncState(payload.syncState);
    if (airNavApiStatus.authorizedApiAvailable !== Boolean(payload.syncState.authorizedApiAvailable)) {
      setAirNavApiStatus({
        ...airNavApiStatus,
        authorizedApiAvailable: Boolean(payload.syncState.authorizedApiAvailable),
        mode: payload.syncState.authorizedApiAvailable ? 'authorized_api' : 'manual',
        refreshIntervalSeconds: Number(payload.syncState.refreshIntervalSeconds) || airNavApiStatus.refreshIntervalSeconds,
        staleThresholdSeconds: Number(payload.syncState.staleThresholdSeconds) || airNavApiStatus.staleThresholdSeconds,
      });
    }
  }
}

export function getAirNavTrackerSnapshots(): Record<string, AirNavTrackerSnapshot> {
  return trackerSnapshotsByMatchKey;
}

export function useAirNavTrackerSnapshots(): Record<string, AirNavTrackerSnapshot> {
  const [map, setMap] = useState<Record<string, AirNavTrackerSnapshot>>(trackerSnapshotsByMatchKey);
  useEffect(() => {
    snapshotListeners.add(setMap);
    return () => {
      snapshotListeners.delete(setMap);
    };
  }, []);
  return map;
}

export function setAirNavApiStatus(status: AirNavApiStatus): void {
  airNavApiStatus = status;
  statusListeners.forEach((l) => l(status));
}

export function getAirNavApiStatus(): AirNavApiStatus {
  return airNavApiStatus;
}

export async function fetchAirNavApiStatus(): Promise<AirNavApiStatus> {
  if (statusFetchPromise) return statusFetchPromise;
  statusFetchPromise = (async () => {
    try {
      const res = await fetch('/api/airnav/status');
      if (res.ok) {
        const data = await res.json();
        const next: AirNavApiStatus = {
          authorizedApiAvailable: Boolean(data.authorizedApiAvailable),
          provider: String(data.provider || 'AirNav Radar On-Demand API'),
          mode: data.authorizedApiAvailable ? 'authorized_api' : 'manual',
          embeddingAllowed: false,
          embeddingReason: String(
            data.embeddingReason ||
              'AirNav Radar sets X-Frame-Options: SAMEORIGIN and blocks cross-origin iframe embedding.'
          ),
          refreshIntervalSeconds: Number(data.refreshIntervalSeconds) || 60,
          staleThresholdSeconds: Number(data.staleThresholdSeconds) || 600,
          checkedAt: String(data.checkedAt || new Date().toISOString()),
          syncState: data.syncState,
          snapshots: data.snapshots,
        };
        setAirNavApiStatus(next);
        applyAirNavSyncPayload({ syncState: data.syncState, snapshots: data.snapshots });
        return next;
      }
    } catch {
      // Keep honest manual fallback status
    } finally {
      statusFetchPromise = null;
    }
    return airNavApiStatus;
  })();
  return statusFetchPromise;
}

export function useAirNavApiStatus(): AirNavApiStatus {
  const [status, setStatus] = useState<AirNavApiStatus>(airNavApiStatus);
  useEffect(() => {
    statusListeners.add(setStatus);
    if (!airNavApiStatus.checkedAt) {
      void fetchAirNavApiStatus();
    }
    return () => {
      statusListeners.delete(setStatus);
    };
  }, []);
  return status;
}

const inFlightVerifyByKey = new Map<string, Promise<{ message: string | null; updated: boolean }>>();

export async function verifyAirNavFlight(
  params: {
    canonicalFlightNumber: string;
    operationalDate: string;
    direction: 'A' | 'D';
    arrivalAirport: string;
    matchKey: string;
  },
  options: { forceRefresh?: boolean } = {}
): Promise<{ message: string | null; updated: boolean }> {
  if (!params.matchKey) return { message: null, updated: false };
  const existing = inFlightVerifyByKey.get(params.matchKey);
  if (existing && !options.forceRefresh) return existing;

  const task = (async () => {
    try {
      const search = new URLSearchParams({
        flightNumber: params.canonicalFlightNumber,
        date: params.operationalDate,
        direction: params.direction,
        arrivalAirport: params.arrivalAirport,
      });
      if (options.forceRefresh) {
        search.set('refresh', '1');
      }
      const res = await fetch(`/api/airnav/verify?${search.toString()}`);
      const data = await res.json();
      if (data?.tracker && data?.matchKey) {
        upsertAirNavTrackerSnapshot(data.matchKey, data.tracker);
        return { message: data?.message || null, updated: true };
      }
      return { message: data?.message || null, updated: false };
    } catch {
      return {
        message: 'Unable to reach verification endpoint. Use Open AirNav Radar manually.',
        updated: false,
      };
    } finally {
      inFlightVerifyByKey.delete(params.matchKey);
    }
  })();

  inFlightVerifyByKey.set(params.matchKey, task);
  return task;
}
