/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared ITT Bus trip store. Server is source of truth.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { IttBusTrip } from './ittBusTrips';

let trips: IttBusTrip[] = [];
let collectionVersion = 0;
let connected = false;
type SyncStatus = 'connected' | 'reconciling' | 'disconnected' | 'error';
let syncStatus: SyncStatus = 'disconnected';
const listeners = new Set<() => void>();

function emit() { listeners.forEach((l) => l()); }

function normalize(list: unknown): IttBusTrip[] {
  if (!Array.isArray(list)) return [];
  return list.filter((t): t is IttBusTrip => Boolean(t && typeof t === 'object' && typeof (t as IttBusTrip).tripId === 'string'));
}

function sortTrips(list: IttBusTrip[]): IttBusTrip[] {
  return [...list].sort((a, b) => {
    const ta = Date.parse(a.releaseTimestamp || a.createdAt || '') || 0;
    const tb = Date.parse(b.releaseTimestamp || b.createdAt || '') || 0;
    if (tb !== ta) return tb - ta;
    return (b.recordVersion || 0) - (a.recordVersion || 0);
  });
}

export const IttBusTripStore = {
  getSnapshot(): IttBusTrip[] { return trips; },
  getCollectionVersion(): number { return collectionVersion; },
  isConnected(): boolean { return connected; },
  getSyncStatus(): SyncStatus { return syncStatus; },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setConnected(next: boolean) {
    connected = next;
    syncStatus = next ? 'connected' : 'disconnected';
    emit();
  },
  applySnapshot(list: unknown, version?: number): boolean {
    const nextVersion = Number(version);
    if (Number.isFinite(nextVersion) && nextVersion > 0) {
      if (nextVersion < collectionVersion) return false;
      collectionVersion = nextVersion;
    }
    trips = sortTrips(normalize(list));
    emit();
    return true;
  },
  applyUpdate(list: unknown): void {
    const incoming = normalize(list);
    if (incoming.length === 0) return;
    const byId = new Map(trips.map((t) => [t.tripId, t]));
    let changed = false;
    incoming.forEach((t) => {
      const prev = byId.get(t.tripId);
      if (prev && (prev.recordVersion || 0) >= (t.recordVersion || 0)) return;
      byId.set(t.tripId, t);
      changed = true;
    });
    if (!changed) return;
    trips = sortTrips(Array.from(byId.values()));
    emit();
  },
  async clearCompletedTrips(operatorId: string): Promise<{ success: boolean; cleared: number }> {
    try {
      const res = await fetch('/api/itt-bus/trips/clear-completed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operatorId }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error('[IttBusTrips] clearCompletedTrips failed:', payload?.error);
        return { success: false, cleared: 0 };
      }
      if (Array.isArray(payload?.trips)) {
        IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion);
      }
      return { success: true, cleared: Number(payload?.cleared) || 0 };
    } catch (err) {
      console.error('[IttBusTrips] clearCompletedTrips error:', err);
      return { success: false, cleared: 0 };
    }
  },
  async refreshFromServer(): Promise<void> {
    if (connected) { syncStatus = 'reconciling'; emit(); }
    try {
      const res = await fetch('/api/itt-bus/trips', { headers: { 'Cache-Control': 'no-store' } });
      if (!res.ok) { if (connected) { syncStatus = 'error'; emit(); } return; }
      const payload = await res.json();
      if (Array.isArray(payload?.trips)) {
        IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion ?? payload?.snapshotVersion);
      }
      if (connected) { syncStatus = 'connected'; emit(); }
    } catch (err) {
      console.error('[IttBusTrips] refreshFromServer failed:', err);
      if (connected) { syncStatus = 'error'; emit(); }
    }
  },
};

export function useIttBusTrips(): IttBusTrip[] {
  const subscribe = useCallback((cb: () => void) => IttBusTripStore.subscribe(cb), []);
  const getSnapshot = useCallback(() => IttBusTripStore.getSnapshot(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useIttBusTripsConnected(): boolean {
  const subscribe = useCallback((cb: () => void) => IttBusTripStore.subscribe(cb), []);
  const getSnapshot = useCallback(() => IttBusTripStore.isConnected(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useIttBusTripsSyncStatus(): string {
  const subscribe = useCallback((cb: () => void) => IttBusTripStore.subscribe(cb), []);
  const getSnapshot = useCallback(() => IttBusTripStore.getSyncStatus(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export interface ReleaseTripInput {
  busNumber: string;
  fromArea: string;
  toArea: string;
  inboundFlight?: string;
  outboundFlight?: string;
  destination?: string;
  gate?: string;
  passengerCount?: number;
  firstClass?: number;
  businessClass?: number;
  premiumEconomy?: number;
  economyClass?: number;
  /** True only when the operator confirmed the Terminal 2 transfer checks. */
  t2Verified?: boolean;
  operationalDate?: string;
  linkedConnectionIds?: string[];
  force?: boolean;
  idempotencyKey: string;
  /** When set, the server releases this Pending/Assigned trip instead of creating a new one. */
  tripId?: string;
  recordVersion?: number;
}

export interface ReleaseTripResult {
  ok: boolean;
  trip?: IttBusTrip;
  activeTrip?: IttBusTrip;
  existingTrip?: IttBusTrip;
  busActive?: boolean;
  conflict?: boolean;
  alreadyReleased?: boolean;
  notAssigned?: boolean;
  notPending?: boolean;
  sourceExists?: boolean;
  error?: string;
  unconfirmed?: boolean;
}

export interface CreateTripInput {
  source: 'manual' | 'action-plan';
  sourceKey?: string;
  busNumber?: string;
  fromArea: string;
  toArea: string;
  inboundFlight?: string;
  outboundFlight?: string;
  destination?: string;
  gate?: string;
  inboundGate?: string;
  firstClass?: number;
  businessClass?: number;
  premiumEconomy?: number;
  economyClass?: number;
  dueAt?: string;
  force?: boolean;
  idempotencyKey: string;
}

export interface ArriveTripResult {
  ok: boolean;
  trip?: IttBusTrip;
  alreadyArrived?: boolean;
  conflict?: boolean;
  error?: string;
  unconfirmed?: boolean;
}

function requireOperator(operatorId: string): { ok: false; error: string } | null {
  const id = (operatorId || '').trim();
  if (!id || id === 'guest' || /^guest[-_]/i.test(id)) {
    return { ok: false, error: 'Not signed in as an operator.' };
  }
  return null;
}

export async function releaseTrip(operatorId: string, input: ReleaseTripInput): Promise<ReleaseTripResult> {
  const guard = requireOperator(operatorId);
  if (guard) return guard;
  try {
    const body: Record<string, unknown> = { ...input };
    if (input.tripId === undefined) delete body.tripId;
    if (input.recordVersion === undefined) delete body.recordVersion;
    const res = await fetch('/api/itt-bus/trips/release', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify(body),
    });
    const payload = await res.json().catch(() => ({}));
    if (res.status === 409 && payload?.code === 'BUS_ACTIVE') {
      return { ok: false, busActive: true, activeTrip: payload?.activeTrip, error: payload?.error };
    }
    if (res.status === 409 && payload?.code === 'ALREADY_RELEASED') {
      return { ok: false, alreadyReleased: true, trip: payload?.trip, error: payload?.error || 'Trip is already released.' };
    }
    if (res.status === 409 && payload?.code === 'NOT_ASSIGNED') {
      return { ok: false, notAssigned: true, error: payload?.error || 'Assign a bus before release.' };
    }
    if (res.status === 409) {
      await IttBusTripStore.refreshFromServer();
      return { ok: false, conflict: true, error: payload?.error || 'Trip changed. Reload and try again.' };
    }
    if (res.status === 202) {
      if (payload?.trip) IttBusTripStore.applyUpdate([payload.trip]);
      return { ok: true, unconfirmed: true, trip: payload?.trip };
    }
    if (!res.ok) {
      return { ok: false, error: payload?.error || 'Could not release bus.' };
    }
    if (Array.isArray(payload?.trips)) {
      IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion ?? payload?.snapshotVersion);
    } else if (payload?.trip) {
      IttBusTripStore.applyUpdate([payload.trip]);
    }
    return { ok: true, trip: payload?.trip };
  } catch (err) {
    console.error('[IttBusTrips] releaseTrip fetch failed:', err);
    return { ok: false, error: 'Could not release bus. Check the connection and try again.' };
  }
}

function applyTripResponse(payload: any): void {
  if (Array.isArray(payload?.trips)) {
    IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion ?? payload?.snapshotVersion);
  } else if (payload?.trip) {
    IttBusTripStore.applyUpdate([payload.trip]);
  }
}

/** Adds a manual Pending transfer or saves an Action Plan connection with a bus. */
export async function createTrip(operatorId: string, input: CreateTripInput): Promise<ReleaseTripResult> {
  const guard = requireOperator(operatorId);
  if (guard) return guard;
  try {
    const res = await fetch('/api/itt-bus/trips', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify(input),
    });
    const payload = await res.json().catch(() => ({}));
    if (res.status === 409 && payload?.code === 'BUS_ACTIVE') {
      return { ok: false, busActive: true, activeTrip: payload?.activeTrip, error: payload?.error };
    }
    if (res.status === 409 && payload?.code === 'SOURCE_EXISTS') {
      return { ok: false, sourceExists: true, existingTrip: payload?.existingTrip || payload?.trip, error: payload?.error };
    }
    if (res.status === 409) {
      return { ok: false, conflict: true, error: payload?.error || 'Transfer already exists. Refresh and try again.' };
    }
    if (res.status === 202) {
      if (payload?.trip) IttBusTripStore.applyUpdate([payload.trip]);
      return { ok: true, unconfirmed: true, trip: payload?.trip };
    }
    if (!res.ok) {
      return { ok: false, error: payload?.error || 'Could not add the transfer.' };
    }
    applyTripResponse(payload);
    return { ok: true, trip: payload?.trip };
  } catch (err) {
    console.error('[IttBusTrips] createTrip fetch failed:', err);
    return { ok: false, error: 'Could not add the transfer. Check the connection and try again.' };
  }
}

/** Assigns a bus to a Pending trip. */
export async function assignTrip(
  operatorId: string,
  tripId: string,
  busNumber: string,
  recordVersion?: number,
  force?: boolean
): Promise<ReleaseTripResult> {
  const guard = requireOperator(operatorId);
  if (guard) return guard;
  try {
    const res = await fetch(`/api/itt-bus/trips/${encodeURIComponent(tripId)}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify({ busNumber, recordVersion, force: Boolean(force) }),
    });
    const payload = await res.json().catch(() => ({}));
    if (res.status === 409 && payload?.code === 'BUS_ACTIVE') {
      return { ok: false, busActive: true, activeTrip: payload?.activeTrip, error: payload?.error };
    }
    if (res.status === 409 && payload?.code === 'NOT_PENDING') {
      return { ok: false, notPending: true, trip: payload?.trip, error: payload?.error || 'Trip is not Pending.' };
    }
    if (res.status === 409) {
      await IttBusTripStore.refreshFromServer();
      return { ok: false, conflict: true, error: payload?.error || 'Trip changed. Reload and try again.' };
    }
    if (!res.ok) {
      return { ok: false, error: payload?.error || 'Could not assign the bus.' };
    }
    applyTripResponse(payload);
    return { ok: true, trip: payload?.trip };
  } catch (err) {
    console.error('[IttBusTrips] assignTrip fetch failed:', err);
    return { ok: false, error: 'Could not assign the bus. Check the connection and try again.' };
  }
}

export interface ArriveTripDetails {
  escortedBy?: string;
  arrivalNote?: string;
}

/** Confirms the passenger handover on an arrived trip. */
export async function confirmHandover(
  operatorId: string,
  tripId: string,
  recordVersion?: number
): Promise<ArriveTripResult> {
  const guard = requireOperator(operatorId);
  if (guard) return guard;
  try {
    const res = await fetch(`/api/itt-bus/trips/${encodeURIComponent(tripId)}/handover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify({ recordVersion }),
    });
    const payload = await res.json().catch(() => ({}));
    if (res.status === 409) {
      await IttBusTripStore.refreshFromServer();
      return {
        ok: false,
        conflict: true,
        alreadyArrived: payload?.code === 'ALREADY_HANDED_OVER',
        error: payload?.error || 'Trip changed. Reload and try again.',
      };
    }
    if (!res.ok) return { ok: false, error: payload?.error || 'Could not confirm the handover.' };
    if (Array.isArray(payload?.trips)) {
      IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion ?? payload?.snapshotVersion);
    } else if (payload?.trip) {
      IttBusTripStore.applyUpdate([payload.trip]);
    }
    return { ok: true, trip: payload?.trip };
  } catch (err) {
    console.error('[IttBusTrips] confirmHandover fetch failed:', err);
    return { ok: false, error: 'Could not confirm the handover. Check the connection and try again.' };
  }
}

/** Records an exception (delay, changed bus, missed connection, cancel, ...) on a trip. */
export async function addTripException(
  operatorId: string,
  tripId: string,
  code: string,
  note: string,
  recordVersion?: number
): Promise<ArriveTripResult> {
  const guard = requireOperator(operatorId);
  if (guard) return guard;
  try {
    const res = await fetch(`/api/itt-bus/trips/${encodeURIComponent(tripId)}/exception`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify({ code, note, recordVersion }),
    });
    const payload = await res.json().catch(() => ({}));
    if (res.status === 409) {
      await IttBusTripStore.refreshFromServer();
      return { ok: false, conflict: true, error: payload?.error || 'Trip changed. Reload and try again.' };
    }
    if (!res.ok) return { ok: false, error: payload?.error || 'Could not record the exception.' };
    if (Array.isArray(payload?.trips)) {
      IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion ?? payload?.snapshotVersion);
    } else if (payload?.trip) {
      IttBusTripStore.applyUpdate([payload.trip]);
    }
    return { ok: true, trip: payload?.trip };
  } catch (err) {
    console.error('[IttBusTrips] addTripException fetch failed:', err);
    return { ok: false, error: 'Could not record the exception. Check the connection and try again.' };
  }
}

export async function arriveTrip(
  operatorId: string,
  tripId: string,
  idempotencyKey?: string,
  recordVersion?: number,
  details?: ArriveTripDetails
): Promise<ArriveTripResult> {
  const guard = requireOperator(operatorId);
  if (guard) return guard;
  try {
    const res = await fetch(`/api/itt-bus/trips/${encodeURIComponent(tripId)}/arrive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify({
        idempotencyKey,
        recordVersion,
        escortedBy: details?.escortedBy ?? '',
        arrivalNote: details?.arrivalNote ?? '',
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (payload?.code === 'ALREADY_ARRIVED') {
      return { ok: false, alreadyArrived: true, trip: payload?.trip, error: payload?.error };
    }
    if (res.status === 409) {
      await IttBusTripStore.refreshFromServer();
      return { ok: false, conflict: true, error: payload?.error || 'Trip changed. Reload and try again.' };
    }
    if (res.status === 202) {
      if (payload?.trip) IttBusTripStore.applyUpdate([payload.trip]);
      return { ok: true, unconfirmed: true, trip: payload?.trip };
    }
    if (!res.ok) {
      return { ok: false, error: payload?.error || 'Could not mark arrived.' };
    }
    if (Array.isArray(payload?.trips)) {
      IttBusTripStore.applySnapshot(payload.trips, payload?.collectionVersion ?? payload?.snapshotVersion);
    } else if (payload?.trip) {
      IttBusTripStore.applyUpdate([payload.trip]);
    }
    return { ok: true, trip: payload?.trip };
  } catch (err) {
    console.error('[IttBusTrips] arriveTrip fetch failed:', err);
    return { ok: false, error: 'Could not mark arrived. Check the connection and try again.' };
  }
}