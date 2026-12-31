/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared ITT Bus routes store. The server is the source of truth.
 * The settings panel and the live countdown read the same snapshot, so a
 * saved route reaches every open board through the `itt_bus:routes_update`
 * WebSocket message without a page reload.
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { IttBusRouteConfig } from './ittBusRoutes';

export interface IttBusRoutesSavedBy {
  id: string;
  name: string;
  role: string;
  at: string;
}

export interface IttBusRoutesSnapshot {
  routes: IttBusRouteConfig[];
  lastSavedBy: IttBusRoutesSavedBy | null;
  loaded: boolean;
  error: string;
}

const emptySnapshot: IttBusRoutesSnapshot = {
  routes: [],
  lastSavedBy: null,
  loaded: false,
  error: '',
};

let snapshot: IttBusRoutesSnapshot = emptySnapshot;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function normalizeRoutes(value: unknown): IttBusRouteConfig[] | null {
  if (!Array.isArray(value)) return null;
  const routes = value.filter(
    (r): r is IttBusRouteConfig =>
      Boolean(
        r &&
          typeof r === 'object' &&
          typeof (r as IttBusRouteConfig).id === 'string' &&
          typeof (r as IttBusRouteConfig).name === 'string',
      ),
  );
  return routes;
}

function normalizeSavedBy(value: unknown): IttBusRoutesSavedBy | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.name !== 'string') return null;
  return {
    id: String(raw.id || ''),
    name: raw.name,
    role: String(raw.role || ''),
    at: String(raw.at || ''),
  };
}

export const IttBusRoutesStore = {
  getSnapshot(): IttBusRoutesSnapshot {
    return snapshot;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Replaces the snapshot with routes from the server or a WebSocket message. */
  applySnapshot(payload: unknown): boolean {
    const data = (payload || {}) as Record<string, unknown>;
    const routes = normalizeRoutes(data.routes);
    if (!routes) return false;
    snapshot = {
      routes,
      lastSavedBy: normalizeSavedBy(data.lastSavedBy),
      loaded: true,
      error: '',
    };
    emit();
    return true;
  },

  async refreshFromServer(): Promise<void> {
    try {
      const res = await fetch('/api/itt-bus/routes', { cache: 'no-store' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.success || !Array.isArray(payload.routes)) {
        snapshot = { ...snapshot, loaded: true, error: 'Could not load routes.' };
        emit();
        return;
      }
      snapshot = {
        routes: payload.routes,
        lastSavedBy: normalizeSavedBy(payload.lastSavedBy),
        loaded: true,
        error: '',
      };
      emit();
    } catch {
      snapshot = { ...snapshot, loaded: true, error: 'Could not load routes.' };
      emit();
    }
  },
};

export function useIttBusRoutes(): IttBusRoutesSnapshot {
  const subscribe = useCallback((cb: () => void) => IttBusRoutesStore.subscribe(cb), []);
  const getSnapshot = useCallback(() => IttBusRoutesStore.getSnapshot(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
